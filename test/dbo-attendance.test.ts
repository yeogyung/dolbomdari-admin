// 출결 목록 행에서 기록을 꺼내는 규칙 테스트 — 응답의 attendance 는 배열이 아니라 객체다
import { describe, expect, it } from 'vitest'
import { attendanceEditErrors, attendanceOf, canEditAttendance, formChanged, shiftWorkedDuration } from '../app/utils/dbo'

/* 2026-09-17 운영 DB 실측 응답. dbo-admin 이 도는 것과 같은 쿼리로 받았다. */
const CHECKED_IN = {
  id: 'ec91d75b-f062-427f-ba7c-2e086c6a6c07',
  work_date: '2026-09-17',
  attendance: {
    id: 'a554e00f-aea9-44e6-a537-473d2aa2fc3d',
    status: 'present',
    started_at: '2026-09-17T02:58:01.983+00:00',
    ended_at: null,
    method: 'qr',
    memo: null,
    updated_by: '2e0a967d-92f5-474a-b1ef-d6db9657613f',
    updated_at: '2026-09-17T02:58:02.022168+00:00',
  },
} as any

const NO_RECORD = { id: 'e0f35967-6240-4953-b40c-8e6fa7a9011b', attendance: null } as any

describe('attendanceOf', () => {
  it('QR 출근 기록을 꺼낸다', () => {
    expect(attendanceOf(CHECKED_IN)?.started_at).toBe('2026-09-17T02:58:01.983+00:00')
    expect(attendanceOf(CHECKED_IN)?.method).toBe('qr')
  })

  it('기록이 없는 근무는 null 이다', () => {
    expect(attendanceOf(NO_RECORD)).toBeNull()
  })
})

// QA 2026-10-14 6·7·14번 — 「기록 수정」 저장 전 검사
describe('attendanceEditErrors', () => {
  const ok = { startedAt: '2026-10-14T09:00', endedAt: '2026-10-14T13:00' }

  it('통과하면 빈 객체', () => {
    expect(attendanceEditErrors(ok)).toEqual({})
  })

  // HR QA 2026-12-14 16행 — 운영 요청으로 사유는 선택이라 검사하지 않는다(받지도 않는다). 비우면 HR 출결 확인에 「사유 없는 수정」으로 뜬다
  it('시각만 검사한다 — 사유 칸 오류는 없다', () => {
    expect(Object.keys(attendanceEditErrors({ startedAt: '', endedAt: '' }))).toEqual([])
  })

  it('퇴근이 출근보다 빠르거나 같으면 막는다', () => {
    const msg = '퇴근 시각은 출근 시각보다 늦어야 합니다.'
    expect(attendanceEditErrors({ ...ok, endedAt: '2026-10-14T08:59' }).endedAt).toBe(msg)
    expect(attendanceEditErrors({ ...ok, endedAt: '2026-10-14T09:00' }).endedAt).toBe(msg)
  })

  it('자정을 넘긴 퇴근은 통과한다', () => {
    expect(
      attendanceEditErrors({ ...ok, startedAt: '2026-10-14T22:00', endedAt: '2026-10-15T02:00' }),
    ).toEqual({})
  })

  it('한쪽 시각만 있으면 순서를 보지 않는다', () => {
    expect(attendanceEditErrors({ ...ok, endedAt: null })).toEqual({})
    expect(attendanceEditErrors({ ...ok, startedAt: null })).toEqual({})
  })
})

// QA 2026-11-02 ADM-01 — 사유를 적고 X 로 닫으면 말없이 사라졌다
describe('formChanged', () => {
  const initial = { status: 'present', startedAt: '2026-10-24T09:00', endedAt: '', memo: '' }
  it('그대로면 고친 것이 없다', () => {
    expect(formChanged(initial, { ...initial })).toBe(false)
  })
  it('한 칸이라도 바뀌면 고친 것이다', () => {
    expect(formChanged(initial, { ...initial, memo: '지각 정정' })).toBe(true)
    expect(formChanged(initial, { ...initial, startedAt: '2026-10-24T09:10' })).toBe(true)
  })
})

describe('canEditAttendance', () => {
  it('오늘과 지난 날짜는 고칠 수 있다', () => {
    for (const role of ['master', 'manager', undefined]) {
      expect(canEditAttendance(role, '2026-10-14', '2026-10-14')).toBe(true)
      expect(canEditAttendance(role, '2026-10-01', '2026-10-14')).toBe(true)
    }
  })

  it('미래 날짜는 고칠 수 없다', () => {
    expect(canEditAttendance('master', '2026-10-15', '2026-10-14')).toBe(false)
  })

  // QA 2026-11-02 PARTNER-01 — 수요처에게 「기록 수정」이 보이고 저장 버튼까지 열렸다. 시안 W10.
  it('수요처 담당자는 어떤 날짜도 고칠 수 없다', () => {
    expect(canEditAttendance('worksite', '2026-10-14', '2026-10-14')).toBe(false)
    expect(canEditAttendance('worksite', '2026-10-01', '2026-10-14')).toBe(false)
  })
})

// QA 412 · 결정 D48 — 마침 QR 없이 자동 퇴근한 날은 배정 시간을 인정한다(서버 리포트와 같은 규칙)
describe('shiftWorkedDuration', () => {
  const shift = { planned_start: '09:00:00', planned_end: '18:00:00' }
  const late = { started_at: '2026-11-24T00:20:00Z', ended_at: '2026-11-24T09:00:00Z' }

  it('자동 퇴근은 늦게 와도 배정 시간 그대로', () => {
    expect(shiftWorkedDuration(shift, { ...late, auto_ended: true })).toBe('9시간 00분')
  })

  it('사람이 찍은 마침은 찍은 시각 사이', () => {
    expect(shiftWorkedDuration(shift, { ...late, auto_ended: false })).toBe('8시간 40분')
    expect(shiftWorkedDuration(shift, late)).toBe('8시간 40분')
  })

  it('밤을 넘기는 배정은 다음 날 끝으로 센다', () => {
    expect(shiftWorkedDuration({ planned_start: '22:00:00', planned_end: '06:00:00' }, { ...late, auto_ended: true }))
      .toBe('8시간 00분')
  })

  it('결석·인정 결석은 자동 마침이어도 배정 시간을 주지 않는다', () => {
    expect(shiftWorkedDuration(shift, { ...late, auto_ended: true, status: 'absent' })).toBe('8시간 40분')
    expect(shiftWorkedDuration(shift, { ...late, auto_ended: true, status: 'excused' })).toBe('8시간 40분')
    expect(shiftWorkedDuration(shift, { ...late, auto_ended: true, status: 'late' })).toBe('9시간 00분')
  })

  it('마침이 없으면 빈 값', () => {
    expect(shiftWorkedDuration(shift, { started_at: late.started_at, ended_at: null, auto_ended: true })).toBe('—')
    expect(shiftWorkedDuration(shift, null)).toBe('—')
  })
})
