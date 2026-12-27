// 출퇴근 기록 다운로드 전용. 화면의 목록·집계와 근무표 칸은 바꾸지 않는다.
import type { AttendanceShift, Worksite } from '../types/dbo'
import { attendanceOf, hhmm } from './dbo'
import { nextDate } from './holidays'
import { monthRange, type PlannedRosterRow, type Roster } from './roster'
import { inProgram } from './worksiteFilter'

export function attendanceExportRange(from: string, to: string, today: string, includePlanned: boolean) {
  if (!includePlanned) return { from, to, plannedFrom: null }
  const end = monthRange(today).to
  // 출퇴근 목록은 과거까지, 근무표(최대 42일)는 이달 남은 날만 조회한다.
  const start = from > today ? from : nextDate(today)
  return { from, to: end, plannedFrom: start <= end ? start : null }
}

type Site = Pick<Worksite, 'id' | 'name' | 'program_id'>
type Plan = PlannedRosterRow & { worksite: string }
type PlanQuery = { from: string; to: string; today: string; q: string; worksiteId?: string; programId?: string }
type ReadRoster = (
  id: string,
  from: string,
  to: string,
  options: { includePlanned: '1' },
) => Promise<Pick<Roster, 'worksite' | 'today' | 'plannedRows'>>

export async function loadPlannedAttendance(sites: Site[], query: PlanQuery, roster: ReadRoster): Promise<Plan[]> {
  const { from, to, today, worksiteId, programId } = query
  const targets = inProgram(sites, programId ?? '').filter((site) => !worksiteId || worksiteId === site.id)
  if (worksiteId && !targets.length) throw new Error('선택한 근무지를 확인한 후 다시 조회해 주세요.')

  // 출결 목록의 이름·전화번호 부분 검색과 같은 구분자 처리. 출결 상태는 실제 기록에만 적용한다.
  const term = query.q.trim().slice(0, 100).replace(/[,.()"]/g, '').toLowerCase()
  async function read(site: Site) {
    const result = await roster(site.id, from, to, { includePlanned: '1' }).catch((error) => {
      if (error?.data?.error === 'planned_overlap') {
        throw new Error(`${site.name}에 시간이 겹치는 근무가 있습니다. 근무표를 확인해 주세요.`)
      }
      if (error?.data?.error === 'schedule_changed') {
        throw new Error(`${site.name}의 일정이 변경되었습니다. 다시 시도한 뒤에도 같으면 승인·취소 내역을 확인해 주세요.`)
      }
      throw error
    })
    // 구버전 서버의 응답(항목 없음)을 일정이 없는 경우([])로 해석하지 않는다.
    if (!Array.isArray(result.plannedRows) || result.worksite.id !== site.id || result.today !== today) {
      throw new Error(`${site.name}의 예정 근무를 확인하지 못했습니다. 다시 조회해 주세요.`)
    }
    return result.plannedRows
      .filter((r) => !term || r.name.toLowerCase().includes(term) || r.phone?.toLowerCase().includes(term))
      .map((r) => ({ ...r, worksite: result.worksite.name }))
  }

  // 한 곳이라도 실패하면 일부 근무지만 담긴 파일을 만들지 않는다.
  const plans: Plan[] = []
  const batchSize = 5
  for (let i = 0; i < targets.length; i += batchSize) {
    const batch = await Promise.all(targets.slice(i, i + batchSize).map(read))
    for (const rows of batch) plans.push(...rows)
  }
  return plans
}

/** 미리 만들어진 내일 근무도 출결이 없으면 근무표 결과로 교체한다. 오늘 미기록·미래 실제 기록은 보존한다. */
export function withPlannedAttendance<T extends { work_date: string; planned_start: string }>(
  records: AttendanceShift[],
  plans: Plan[],
  today: string,
  toExcelRow: (record: AttendanceShift) => T,
  sort = 'work_date',
) {
  const kept = records.filter((r) => r.work_date <= today || attendanceOf(r))
  const recorded = new Set(kept.map((r) => r.id))
  const planned = plans.filter((r) => !r.shiftId || !recorded.has(r.shiftId)).map((r) => ({
    work_date: r.workDate,
    name: r.name,
    phone: r.phone ?? '',
    worksite: r.worksite,
    planned_start: hhmm(r.plannedStart),
    planned_end: hhmm(r.plannedEnd),
    status: '예정 근무',
    started_at: '',
    ended_at: '',
    worked: '',
    method: '',
    edited: '',
    memo: '예정 근무',
  }))
  return [...kept.map(toExcelRow), ...planned].sort((a, b) =>
    sort === 'planned_start' ? a.planned_start.localeCompare(b.planned_start) : b.work_date.localeCompare(a.work_date),
  )
}
