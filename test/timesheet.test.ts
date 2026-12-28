import { describe, expect, it } from 'vitest'
import {
  adjustError,
  buildPersonSheet,
  fitHeadPt,
  canAdjustLine,
  dayLine,
  defaultPayDate,
  docLines,
  docPages,
  docTimeText,
  fitPt,
  isBulkable,
  isEarly,
  isLate,
  plannedLine,
  problemsOf,
  weekdayOf,
  withTeamNames,
  type DayLine,
} from '../app/features/timesheet/calc'
import { draftChanged, draftError, draftOf, savedText, type TimesheetSettings } from '../app/features/timesheet/settings'
import type { HrDay, HrShiftState } from '../app/types/hr'

const now = { today: '2026-12-28', nowMinutes: 12 * 60 }

/** 서버 응답 한 건 — 근무 10:00–14:00, 무급 휴게 0분 */
const day = (state: HrShiftState, extra: Partial<HrDay> = {}): HrDay =>
  ({
    id: 's1',
    directoryId: 'd1',
    workDate: '2026-12-18',
    plannedStart: '10:00:00',
    plannedEnd: '14:00:00',
    status: 'present',
    startedAt: '2026-12-18T10:01:00+09:00',
    endedAt: '2026-12-18T14:03:00+09:00',
    method: 'qr',
    memo: null,
    hrState: state,
    minutes: null,
    plannedMinutes: 240,
    latestReview: null,
    ...extra,
  }) as HrDay
const review = (extra: object) =>
  ({ outcome: 'worked', workedMinutes: 210, adjustedFromMinutes: 240, actualStart: null, actualEnd: null, reason: '병원', reviewedAt: '2026-12-18T15:00:00+09:00', ...extra }) as unknown as HrDay['latestReview']
const line = (state: HrShiftState, extra: Partial<HrDay> = {}) => dayLine(day(state, extra), now)
const sheet = (lines: DayLine[], wage = 10500, extra = {}) => buildPersonSheet({ directoryId: 'd1', name: '가', lines, ...extra }, wage)

describe('서버 인정시간을 그대로 쓴다', () => {
  it('출근한 날은 서버 분, 서류 시각은 예정 시각', () => {
    const l = line('auto', { minutes: 240 })
    expect([l.kind, l.minutes, l.adjusted, docTimeText(l)]).toEqual(['worked', 240, 0, '10:00~14:00'])
  })
  it('지각은 표시만 하고 시간을 줄이지 않는다', () => {
    const l = line('auto', { minutes: 240, startedAt: '2026-12-18T10:25:00+09:00' })
    expect([isLate(l), l.lateBy, l.minutes, problemsOf(l)]).toEqual([true, 25, 240, []])
  })
  it('조퇴 표시는 30분부터', () => {
    expect(isEarly(line('auto', { minutes: 240, endedAt: '2026-12-18T13:31:00+09:00' }))).toBe(false)
    expect(isEarly(line('early_leave', { endedAt: '2026-12-18T13:30:00+09:00' }))).toBe(true)
  })
  it('조정한 날은 조정한 분을 예정 시간과 견줘 보인다', () => {
    const l = line('reviewed', { minutes: 210, latestReview: review({}) })
    expect([l.kind, l.minutes, l.adjusted, docTimeText(l)]).toEqual(['worked', 210, -30, '10:00~14:00'])
    // 두 번 조정해도 예정 시간과의 차이다(서버는 직전 값도 주지만 화면은 하루 합계를 말한다)
    expect(line('reviewed', { minutes: 270, latestReview: review({ workedMinutes: 270, adjustedFromMinutes: 210 }) }).adjusted).toBe(30)
  })
  it('실제 시각으로 보완한 날은 그 시각을 적고 조정 표시는 없다', () => {
    const l = line('reviewed', { minutes: 180, latestReview: review({ workedMinutes: 180, adjustedFromMinutes: null, actualStart: '10:00:00', actualEnd: '13:00:00' }) })
    expect([l.adjusted, docTimeText(l)]).toEqual([0, '10:00~13:00'])
  })
  it('새 기준 전(2026-11 까지)은 찍힌 시각을 적는다', () => {
    expect(docTimeText(line('auto', { minutes: 242, plannedMinutes: null }))).toBe('10:01~14:03')
  })
  it('결석·인정 결석·옮김·중단은 정리할 기록이 아니고 시간도 없다', () => {
    const kinds = [
      line('marked_absent', { status: 'absent' }),
      line('marked_absent', { status: 'excused' }),
      line('rescheduled'),
      line('suspended'),
      line('reviewed', { latestReview: review({ outcome: 'absent', workedMinutes: 0 }) }),
    ]
    expect(kinds.map((l) => l.kind)).toEqual(['absent', 'excused', 'moved', 'suspended', 'absent'])
    expect(kinds.every((l) => !problemsOf(l).length && l.minutes === 0)).toBe(true)
    expect(docLines(sheet(kinds)).some((l) => l.kind === 'moved')).toBe(false)
  })
})

describe('정리할 기록', () => {
  it('서버 상태를 문제 이름으로 옮긴다', () => {
    const map: [HrShiftState, string][] = [
      ['no_record', 'no_record'],
      ['start_missing', 'missing_checkin'],
      ['end_missing', 'missing_checkout'],
      ['auto_ended', 'missing_checkout'],
      ['early_leave', 'early_leave'],
      ['off_schedule', 'odd_time'],
      ['overnight', 'odd_time'],
      ['no_memo', 'no_memo'],
      ['stale', 'recheck'],
      ['multiple', 'multiple'],
    ]
    for (const [state, issue] of map) {
      const l = line(state)
      expect([state, l.kind, problemsOf(l)]).toEqual([state, 'unknown', [issue]])
      expect(docTimeText(l)).toBe('') // 확인 표시는 어드민 화면에만
    }
  })
  it('모르는 새 상태도 조용히 넘기지 않는다', () => {
    expect(problemsOf(line('brand_new' as HrShiftState))).toEqual(['odd_time'])
  })
  it('여러 건 한꺼번에 처리는 기록이 빠진 날만', () => {
    expect(isBulkable(line('no_record'))).toBe(true)
    expect(isBulkable(line('end_missing'))).toBe(true)
    expect(isBulkable(line('early_leave'))).toBe(false)
  })
  it('오늘 근무가 끝나기 전이면 문제로 세지 않고 예정 시간으로 합계와 서류에 넣는다', () => {
    const today = { workDate: now.today, minutes: null, plannedMinutes: 240, endedAt: null }
    const none = line('no_record', { ...today, startedAt: null })
    const working = line('end_missing', { ...today, startedAt: `${now.today}T10:00:00+09:00` })
    for (const l of [none, working]) {
      const p = sheet([l])
      expect([l.kind, p.issueCount, p.workedDays, p.plannedDays, p.plannedMinutes]).toEqual(['pending', 0, 0, 1, 240])
      expect(docTimeText(l)).toBe('10:00~14:00')
    }
  })
  it('오늘 근무 시간이 끝났는데 기록이 빠져 있으면 예정으로 채우지 않는다', () => {
    const d = day('no_record', { workDate: now.today, startedAt: null, endedAt: null, minutes: null, plannedMinutes: 240 })
    const l = dayLine(d, { ...now, nowMinutes: 14 * 60 })
    const p = sheet([l])
    expect([l.kind, p.plannedDays, p.plannedMinutes, docTimeText(l)]).toEqual(['pending', 0, 0, ''])
  })
  it('오늘도 예정 퇴근 1시간이 지나면 퇴근 누락이다', () => {
    const d = day('end_missing', { workDate: now.today, startedAt: `${now.today}T10:00:00+09:00`, endedAt: null })
    expect(dayLine(d, { ...now, nowMinutes: 14 * 60 + 59 }).kind).toBe('pending')
    expect(problemsOf(dayLine(d, { ...now, nowMinutes: 15 * 60 }))).toEqual(['missing_checkout'])
  })
})

describe('인정시간 조정', () => {
  const ok = line('auto', { minutes: 240 })
  const early = line('early_leave', { endedAt: '2026-12-18T13:28:00+09:00' })
  it('출퇴근이 다 찍힌 날만 조정할 수 있다', () => {
    expect([ok, early, line('stale')].map(canAdjustLine)).toEqual([true, true, true])
    expect(canAdjustLine(line('end_missing', { endedAt: null }))).toBe(false)
    expect(canAdjustLine(line('no_memo'))).toBe(false)
    expect(canAdjustLine(plannedLine({ workDate: '2026-12-29', plannedStart: '10:00', plannedEnd: '14:00' }, 0))).toBe(false)
  })
  it('0분은 조퇴·다시 확인만, 이유는 언제나 있어야 한다', () => {
    expect(adjustError(ok, 0, '확인')).toBeTruthy()
    expect(adjustError(early, 0, '확인')).toBeNull()
    expect(adjustError(early, -30, '  ')).toBeTruthy()
    expect(adjustError(ok, -30, '병원')).toBeNull()
  })
  it('0분 이하나 24시간 초과는 막는다', () => {
    expect(adjustError(ok, -240, '이유')).toBeTruthy()
    expect(adjustError(ok, 1230, '이유')).toBeTruthy()
  })
})

describe('예정과 합계', () => {
  const planned = (d: string, s = '10:00', e = '14:00') => plannedLine({ workDate: d, plannedStart: s, plannedEnd: e }, 30)
  it('예정은 근무표 시간에서 무급 휴게를 뺀다', () => {
    const l = planned('2026-12-29')
    expect([l.kind, l.shiftId, l.minutes, docTimeText(l)]).toEqual(['planned', null, 210, '10:00~14:00'])
  })
  it('금액은 달 전체 분(예정 포함)을 한 번에 곱해 반올림한다 — 급여 화면과 같은 식', () => {
    const p = sheet([line('auto', { minutes: 215 }), planned('2026-12-29')], 10320)
    expect([p.workedDays, p.plannedDays, p.minutes, p.plannedMinutes]).toEqual([1, 1, 215, 210])
    expect(p.pay.gross).toBe(Math.round((425 * 10320) / 60))
  })
  it('하루에 근무가 둘이어도 일수는 하루', () => {
    const p = sheet([line('auto', { minutes: 120 }), line('auto', { id: 's2', minutes: 120, plannedStart: '15:00:00', plannedEnd: '17:00:00' })])
    expect([p.lines.length, p.workedDays, p.minutes]).toEqual([2, 1, 240])
  })
  it('「그날 근무 아님」은 기록 없는 날만 뺀다', () => {
    const opts = { offDates: ['2026-12-18'] }
    expect(sheet([line('no_record')], 0, opts).lines).toHaveLength(0)
    expect(sheet([line('end_missing')], 0, opts).lines).toHaveLength(1)
  })
  it('반 이름은 반이 둘일 때만 붙고, 요일은 근무 날짜에서 나온다', () => {
    const am = sheet([planned('2026-12-29', '06:30', '10:30')])
    const pm = sheet([planned('2026-12-29')])
    expect(withTeamNames([am]).map((p) => p.teamName)).toEqual([''])
    expect(withTeamNames([am, pm]).map((p) => p.teamName)).toEqual(['오전반', '오후반'])
    expect(am.weekdays).toEqual([weekdayOf('2026-12-29')])
  })
  it('지급일 기본값은 다음 달 5일', () => {
    expect(defaultPayDate('2026-12')).toBe('2027-01-05')
  })
})

describe('출근부 설정', () => {
  const saved: TimesheetSettings = { month: '2026-12', workContentAm: '조리', workContentPm: '배식', unpaidBreakMinutes: 0, version: 2, updatedAt: '2026-12-27T17:00:00+09:00', updatedByName: '담당자' }
  it('바뀐 것이 있을 때만 저장할 수 있다', () => {
    expect(draftChanged(draftOf(saved), saved)).toBe(false)
    expect(draftChanged({ ...draftOf(saved), breakMinutes: 30 }, saved)).toBe(true)
  })
  it('휴게는 0~240분, 빈칸은 막는다', () => {
    expect(draftError({ am: '', pm: '', breakMinutes: '' })).toBeTruthy()
    expect(draftError({ am: '', pm: '', breakMinutes: 241 })).toBeTruthy()
    expect(draftError({ am: '', pm: '', breakMinutes: 240 })).toBeNull()
    expect(draftError({ am: '가'.repeat(201), pm: '', breakMinutes: 0 })).toBeTruthy()
  })
  it('앞 달 값을 이어 쓰는 중이면 그렇게 알린다', () => {
    expect(savedText(saved, '2026-12')).toContain('담당자')
    expect(savedText(saved, '2027-01')).toContain('2026년 12월에 저장한 값')
    expect(savedText(null, '2027-01')).toBe('아직 저장한 적이 없습니다.')
  })
})

describe('출근부 화면을 여는 역할', () => {
  it('운영관리자·담당자는 열고 수요처는 막힌다', async () => {
    const { roleAllows } = await import('../shared/nav')
    expect(roleAllows('master', '/senior/timesheet/book')).toBe(true)
    expect(roleAllows('manager', '/senior/timesheet/book')).toBe(true)
    expect(roleAllows('manager', '/senior/timesheet')).toBe(true)
    expect(roleAllows('worksite', '/senior/timesheet/book')).toBe(false)
  })
})

describe('출근부 서식', () => {
  it('칸보다 긴 근무내용은 줄 높이 안에 들어갈 때까지 글자를 줄인다', () => {
    expect(fitPt('', 114.6, 21)).toBe(15)
    expect(fitPt('조리 보조', 114.6, 21)).toBe(15)
    const long = fitPt('반찬 조리 보조와 배식 준비 및 주방 정리', 114.6, 21)
    expect(long).toBeLessThan(15)
    expect(long).toBeGreaterThan(5)
  })
  it('한 달이 25줄을 넘을 때만 두 장이 된다', () => {
    const lines = (n: number) => ({ lines: Array.from({ length: n }, () => ({ kind: 'worked' })) }) as unknown as Parameters<typeof docPages>[0]
    expect([0, 12, 22, 25, 26].map((n) => [docPages(lines(n)).rows, docPages(lines(n)).chunks.length])).toEqual([[20, 1], [20, 1], [22, 1], [25, 1], [25, 2]])
  })
})

describe('출근부 머리줄 글자 크기', () => {
  const width = 170.7 // 성명 칸
  it('보통 이름은 서식 크기 그대로, 긴 이름만 줄인다', () => {
    expect(fitHeadPt('참여자 성명: 김하나', width)).toBe(15)
    expect(fitHeadPt('참여자 성명: 남궁하나', width)).toBe(15)
    expect(fitHeadPt('참여자 성명: 가상B참여자', width)).toBeLessThan(15)
    expect(fitHeadPt('참여자 성명: 알렉산드라 김가나다라마바사', width)).toBeLessThan(10)
  })
})
