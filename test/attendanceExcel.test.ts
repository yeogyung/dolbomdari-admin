import { describe, expect, it } from 'vitest'
import { attendanceExportRange, loadPlannedAttendance, withPlannedAttendance } from '../app/utils/attendanceExcel'
import type { AttendanceShift } from '../app/types/dbo'

const today = '2026-12-24'
const from = '2026-12-25'
const to = '2026-12-31'
const query = { today, from, to, q: '' }
const site = { id: 's1', name: '청춘식당', program_id: 'p1' }
const other = { id: 's2', name: '복지관', program_id: 'p2' }
const plan = {
  assignmentId: 'a1', shiftId: null, directoryId: 'd1', name: '김예정', phone: '01000000001',
  workDate: from, plannedStart: '09:00:00', plannedEnd: '12:00:00',
}
const planned = { ...plan, worksite: site.name }
const roster = { today, worksite: site, plannedRows: [plan] }

describe('엑셀 다운로드 기간', () => {
  it('기본값은 기존 조회 기간을 그대로 사용하고 근무표를 조회하지 않는다', () => {
    expect(attendanceExportRange('2026-12-01', today, today, false))
      .toEqual({ from: '2026-12-01', to: today, plannedFrom: null })
  })

  it('긴 조회도 근무표는 내일~월말만, 미래 시작일이면 그날부터 조회한다', () => {
    expect(attendanceExportRange('2026-10-01', today, today, true))
      .toEqual({ from: '2026-10-01', to, plannedFrom: from })
    expect(attendanceExportRange(to, '2027-01-10', today, true)).toEqual({ from: to, to, plannedFrom: to })
  })

  it('윤년과 월말에는 다음 달 근무를 포함하지 않는다', () => {
    expect(attendanceExportRange('', '', '2028-02-28', true).to).toBe('2028-02-29')
    expect(attendanceExportRange(from, from, to, true)).toEqual({ from, to, plannedFrom: null })
  })
})

describe('예정 근무 조회', () => {
  it('전체 300곳도 한 번에 최대 5곳씩 조회한다', async () => {
    const sites = Array.from({ length: 300 }, (_, i) => ({ ...site, id: String(i) }))
    let active = 0
    let max = 0
    const seen = new Set<string>()
    const plans = await loadPlannedAttendance(sites, query, async (id, start, end, options) => {
      expect([start, end, options]).toEqual([from, to, { includePlanned: '1' }])
      seen.add(id)
      max = Math.max(max, ++active)
      await Promise.resolve()
      active--
      return { ...roster, worksite: { ...site, id } }
    })
    expect(max).toBe(5)
    expect(seen.size).toBe(300)
    expect(plans).toHaveLength(300)
  })

  it('사업·근무지·이름·전화번호를 적용하고 출결 상태로 예정 근무를 거르지 않는다', async () => {
    const read = async (id: string) => {
      expect(id).toBe(site.id)
      return { ...roster, plannedRows: [plan, { ...plan, name: '이기록', phone: null }] }
    }
    const filtered = { ...query, programId: 'p1', display: 'absent', q: ' 김(예정) ' }
    expect(await loadPlannedAttendance([site, other], filtered, read)).toEqual([planned])
    expect(await loadPlannedAttendance([site, other], { ...query, worksiteId: site.id, q: '00001' }, read))
      .toEqual([planned])
    expect(await loadPlannedAttendance([site], { ...query, q: '최' }, read)).toEqual([])
    await expect(loadPlannedAttendance([site], { ...query, worksiteId: other.id }, read)).rejects.toThrow('근무지')
  })

  it('일정이 없는 응답은 허용하고 구버전 서버·날짜 변경·근무지 불일치는 중단한다', async () => {
    expect(await loadPlannedAttendance([site], query, async () => ({ ...roster, plannedRows: [] }))).toEqual([])
    for (const response of [{ today, worksite: site }, { ...roster, today: from }, { ...roster, worksite: other }]) {
      await expect(loadPlannedAttendance([site], query, async () => response)).rejects.toThrow(site.name)
    }
  })

  it.each([['schedule_changed', '승인·취소'], ['planned_overlap', '겹치는'], ['internal', '조회 실패']])(
    '한 곳이라도 %s 오류가 발생하면 부분 결과를 반환하지 않는다',
    async (error, message) => {
      await expect(loadPlannedAttendance([site, other], query, async (id) => {
        if (id === site.id) return roster
        throw Object.assign(new Error('조회 실패'), { data: { error } })
      })).rejects.toThrow(message)
    },
  )
})

describe('기존 출퇴근 기록과 예정 근무 병합', () => {
  const shift: AttendanceShift = {
    id: 's', directory_id: 'd1', worksite_id: 's1', work_date: from, planned_start: plan.plannedStart,
    planned_end: plan.plannedEnd, state: 'scheduled', metadata: {}, directory: null, worksite: null, attendance: null,
  }
  const format = (r: AttendanceShift) => ({ work_date: r.work_date, planned_start: '09:00', status: r.attendance?.status ?? '미기록' })

  it('기존 기록이 0건이어도 예정만 출력하며 실제 시각·시간·방법·이력은 공란이다', () => {
    expect(withPlannedAttendance([], [planned], today, format)).toEqual([{
      work_date: from, name: plan.name, phone: plan.phone, worksite: site.name,
      planned_start: '09:00', planned_end: '12:00', status: '예정 근무', memo: '예정 근무',
      started_at: '', ended_at: '', worked: '', method: '', edited: '',
    }])
  })

  it('오늘 미기록은 보존하고 내일 미기록은 근무표로 대체한다. 같은 날 오전·오후 근무는 유지한다', () => {
    const current = { ...shift, id: 'now', work_date: today }
    const pm = { ...planned, assignmentId: null, shiftId: 'pm', plannedStart: '14:00:00', plannedEnd: '17:00:00' }
    const rows = withPlannedAttendance([current, shift], [{ ...planned, shiftId: shift.id }, pm], today, format)
    expect(rows.map((r) => r.planned_start)).toEqual(['09:00', '14:00', '09:00'])
    expect(rows[2]).toEqual(format(current))
    expect(withPlannedAttendance([shift], [], today, format)).toEqual([])
  })

  it('미래에 이미 등록된 결석은 원본만 남긴다', () => {
    const absent = { ...shift, attendance: {
      id: 'att', status: 'absent', started_at: null, ended_at: null, method: 'manual', memo: null,
      updated_by: null, updated_at: today,
    } }
    expect(withPlannedAttendance([absent], [{ ...planned, shiftId: shift.id }], today, format)).toEqual([format(absent)])
  })
})
