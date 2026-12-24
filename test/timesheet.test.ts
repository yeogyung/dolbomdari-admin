import { describe, expect, it } from 'vitest'
import {
  buildPersonSheet,
  defaultRules,
  assignedWeekdays,
  recognizeDay,
  weekdayOf,
  wonOf,
  type DayRecord,
} from '../app/features/timesheet/calc'

const rules = defaultRules('2026-12', '2026-12-23', '청춘식당 근무지')
const rec = (date: string, inT: string | null, outT: string | null, planned = '06:30', extra: Partial<DayRecord> = {}): DayRecord => ({
  shiftId: date,
  date,
  plannedStart: planned,
  plannedEnd: planned === '06:30' ? '10:30' : '14:00',
  startedAt: inT ? `${date}T${inT}:00+09:00` : null,
  endedAt: outT ? `${date}T${outT}:00+09:00` : null,
  status: inT ? 'present' : null,
  method: 'qr',
  memo: null,
  edited: false,
  ...extra,
})

describe('인정 시간 — 예정 안으로 자르기', () => {
  it('일찍 온 출근·늦게 찍은 퇴근은 예정 시각으로, 휴게 30분', () => {
    const l = recognizeDay(rec('2026-12-18', '06:19', '10:38'), rules)
    expect([l.inTime, l.outTime, l.spanMinutes, l.breakMinutes, l.minutes]).toEqual(['06:30', '10:30', 240, 30, 210])
    expect(l.late).toBe(false)
  })
  it('지각은 실제 시각 그대로(깎지 않음), 4시간 미만이면 휴게 없음', () => {
    const l = recognizeDay(rec('2026-12-18', '06:42', '10:30'), rules)
    expect([l.inTime, l.minutes, l.late]).toEqual(['06:42', 228, true])
  })
  it('오후반은 12/7부터 10:30–14:30', () => {
    const before = recognizeDay(rec('2026-12-03', '09:52', '14:05', '10:00'), rules)
    const after = recognizeDay(rec('2026-12-18', '10:36', '14:40', '10:00'), rules)
    expect([before.inTime, before.outTime]).toEqual(['10:00', '14:00'])
    expect([after.inTime, after.outTime, after.late]).toEqual(['10:36', '14:30', true])
  })
  it('기록 없음·퇴근 누락·시각 이상은 확인 필요', () => {
    expect(recognizeDay(rec('2026-12-17', null, null), rules).issues).toContain('no_record')
    expect(recognizeDay(rec('2026-12-18', '10:30', null, '10:00'), rules).issues).toContain('missing_checkout')
    expect(recognizeDay(rec('2026-12-11', '03:00', '06:00', '10:00'), rules).issues).toContain('odd_time')
  })
  it('결석·인정 결석은 시간 0', () => {
    expect(recognizeDay(rec('2026-12-02', null, null, '06:30', { status: 'excused' }), rules).kind).toBe('excused')
  })
})

describe('30분 맞춤(어르신께 유리하게)', () => {
  const r30 = { ...rules, rounding: 'favor30' as const }
  it('퇴근은 올림, 예정 종료를 넘지 않음', () => {
    const l = recognizeDay(rec('2026-12-18', '06:19', '10:24'), r30)
    expect([l.inTime, l.outTime, l.minutes]).toEqual(['06:30', '10:30', 210])
    expect(l.earlyBy).toBe(6) // 표시용 원래 차이는 남는다
  })
  it('지각 출근은 내림, 예정 시작보다 앞서지 않음', () => {
    const l = recognizeDay(rec('2026-12-18', '06:42', '10:30'), r30)
    expect([l.inTime, l.outTime, l.minutes]).toEqual(['06:30', '10:30', 210])
  })
  it('크게 늦으면 그 30분 칸부터', () => {
    const l = recognizeDay(rec('2026-12-18', '07:12', '09:05'), r30)
    expect([l.inTime, l.outTime, l.minutes]).toEqual(['07:00', '09:30', 150])
  })
  it('분 단위(기본)는 그대로', () => {
    expect(recognizeDay(rec('2026-12-18', '06:19', '10:24'), rules).outTime).toBe('10:24')
  })
})

describe('예정과 금액', () => {
  it('요일 계산', () => {
    expect(weekdayOf('2026-12-21')).toBe(1) // 월
    expect(weekdayOf('2026-12-25')).toBe(5) // 금
  })
  it('근무 요일은 배정을 따른다 — 출근 기록으로 줄여 잡지 않는다', () => {
    // 배정은 월~금, 실제 출근은 화·목뿐이어도 근무 요일은 월~금이고 빠진 날은 「기록 없음」으로 남는다
    const week = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18']
    const recs = week.map((d, i) => (i === 1 || i === 3 ? rec(d, '06:25', '10:30') : rec(d, null, null)))
    expect(assignedWeekdays(recs)).toEqual([1, 2, 3, 4, 5])
    const s = buildPersonSheet({ directoryId: 'x', name: '가', records: recs }, '2026-12', { ...rules, today: '2026-12-18' })
    expect(s.weekdays).toEqual([1, 2, 3, 4, 5])
    expect(s.issueCount).toBe(3)
    // 근무표에서 읽은 배정 요일이 있으면 그것을 쓴다
    const t = buildPersonSheet({ directoryId: 'x', name: '가', records: recs, assignedWeekdays: [2, 4] }, '2026-12', { ...rules, today: '2026-12-18' })
    expect([t.weekdays, t.issueCount]).toEqual([[2, 4], 0])
  })
  it('마감 뒤 예정은 근무 요일만, 성탄절·주말 제외', () => {
    const s = buildPersonSheet(
      { directoryId: 'x', name: '가', records: [rec('2026-12-21', '06:25', '10:30')], weekdays: [1, 3, 5] },
      '2026-12',
      rules,
    )
    const planned = s.lines.filter((l) => l.kind === 'planned').map((l) => l.date)
    expect(planned).toEqual(['2026-12-28', '2026-12-30']) // 24(목)·25(금 성탄절) 제외, 월수금
    expect(s.plannedMinutes).toBe(420)
  })
  it('근무 요일이 아닌 날의 「기록 없음」은 빼고, 근무 요일이면 확인 필요로 남긴다', () => {
    const s = buildPersonSheet(
      {
        directoryId: 'x',
        name: '가',
        records: [rec('2026-12-01', '06:25', '10:30'), rec('2026-12-02', null, null), rec('2026-12-08', null, null)],
        weekdays: [2, 4],
      },
      '2026-12',
      rules,
    )
    expect(s.lines.filter((l) => l.date <= '2026-12-23').map((l) => [l.date, l.kind])).toEqual([
      ['2026-12-01', 'worked'],
      ['2026-12-08', 'unknown'],
    ])
    expect(s.issueCount).toBe(1)
  })
  it('마감일이 아직 안 왔으면 오늘 다음 날부터 예정', () => {
    const s = buildPersonSheet(
      { directoryId: 'x', name: '가', records: [rec('2026-12-18', '06:25', '10:30'), rec('2026-12-21', null, null)], weekdays: [1, 5] },
      '2026-12',
      { ...rules, today: '2026-12-20' },
    )
    expect(s.lines.filter((l) => l.kind === 'planned').map((l) => l.date)).toEqual(['2026-12-21', '2026-12-28'])
    expect(s.issueCount).toBe(0)
  })
  it('「그날 근무 아님」은 기록 없는 날과 예정에서만 빠진다', () => {
    const s = buildPersonSheet(
      {
        directoryId: 'x',
        name: '가',
        records: [rec('2026-12-01', '06:25', '10:30'), rec('2026-12-08', null, null), rec('2026-12-15', null, null)],
        weekdays: [2],
        offDates: ['2026-12-01', '2026-12-08', '2026-12-29'],
      },
      '2026-12',
      { ...rules, today: '2026-12-20' },
    )
    // 12/1 은 기록이 있어 남고, 12/8 은 빠지고, 12/15 는 확인 필요로 남는다. 예정 12/22 는 남고 12/29 는 빠진다
    expect(s.lines.map((l) => [l.date, l.kind])).toEqual([
      ['2026-12-01', 'worked'],
      ['2026-12-15', 'unknown'],
      ['2026-12-22', 'planned'],
    ])
  })
  it('예정 날 시간을 따로 정하면 그 시간으로 계산', () => {
    const s = buildPersonSheet(
      { directoryId: 'x', name: '가', records: [rec('2026-12-18', '06:25', '10:30')], weekdays: [2], plannedTimes: { '2026-12-22': { start: '06:30', end: '09:00' } } },
      '2026-12',
      { ...rules, today: '2026-12-20' },
    )
    const d22 = s.lines.find((l) => l.date === '2026-12-22')!
    expect([d22.inTime, d22.outTime, d22.minutes]).toEqual(['06:30', '09:00', 150])
  })
  it('금액은 원 미만 절사', () => {
    expect(wonOf(210, 10500)).toBe(36750)
    expect(wonOf(7, 10500)).toBe(1225)
    expect(wonOf(1, 10500)).toBe(175)
    expect(wonOf(1, 10333)).toBe(172)
  })
  it('사람별 합계', () => {
    const s = buildPersonSheet(
      {
        directoryId: 'x',
        name: '가',
        records: [rec('2026-12-01', '06:20', '10:31'), rec('2026-12-03', '06:20', '10:31')],
        weekdays: [],
        educationMinutes: 120,
        deductions: { employment: 2000 },
      },
      '2026-12',
      rules,
    )
    expect([s.workedDays, s.minutes]).toEqual([2, 420])
    expect(s.pay.base).toBe(73500)
    expect(s.pay.education).toBe(21000)
    expect(s.pay.net).toBe(92500)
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

describe('오늘 근무가 끝나기 전', () => {
  const recs = [rec('2026-12-18', '06:25', '10:31'), rec('2026-12-21', null, null), rec('2026-12-22', null, null)]
  const sheetAt = (nowMinutes: number | undefined) =>
    buildPersonSheet({ directoryId: 'x', name: '가', records: recs, weekdays: [1, 2, 3, 4, 5] }, '2026-12', { ...rules, today: '2026-12-22', nowMinutes })
  it('오늘 빈 기록은 「정리할 기록」이 아니라 근무 예정으로 둔다(어제 것은 그대로 문제)', () => {
    const s = sheetAt(60) // 새벽 1시
    expect(s.lines.find((l) => l.date === '2026-12-22')?.kind).toBe('planned')
    expect(s.lines.find((l) => l.date === '2026-12-21')?.issues).toContain('no_record')
    expect(s.issueCount).toBe(1)
  })
  it('예정 퇴근 1시간이 지나면 문제로 센다', () => {
    const s = sheetAt(11 * 60 + 31) // 오전반 10:30 + 1시간 뒤
    expect(s.lines.find((l) => l.date === '2026-12-22')?.issues).toContain('no_record')
    expect(s.issueCount).toBe(2)
  })
  it('출근만 찍힌 오늘 기록은 근무 예정으로 두고 찍힌 시각은 남긴다', () => {
    const s = buildPersonSheet(
      { directoryId: 'x', name: '가', records: [rec('2026-12-22', '06:28', null)], weekdays: [2] },
      '2026-12',
      { ...rules, today: '2026-12-22', nowMinutes: 8 * 60 },
    )
    const l = s.lines.find((x) => x.date === '2026-12-22')!
    expect([l.kind, l.rawIn, s.issueCount]).toEqual(['planned', '06:28', 0])
  })
})

describe('달마다 기본값', () => {
  it('마감일·지급일·공휴일은 그 달 기준', async () => {
    const { monthDefaults } = await import('../app/features/timesheet/calc')
    expect(monthDefaults('2027-01')).toEqual({ cutoffDate: '2027-01-23', payDate: '2027-02-05' })
    expect(monthDefaults('2026-12')).toEqual({ cutoffDate: '2026-12-23', payDate: '2027-01-05' })
    expect(defaultRules('2027-01', '2027-01-23', '청춘식당 근무지').holidays).toEqual(['2027-01-01'])
    expect(defaultRules('2026-12', '2026-12-23', '청춘식당 근무지').holidays).toEqual(['2026-12-25'])
    // 12월 뒤로는 오후반 10:30–14:30 하나
    expect(defaultRules('2027-01', '2027-01-23', '청춘식당 근무지').windows.filter((w) => w.team === 'pm')).toEqual([{ team: 'pm', from: '2027-01-01', start: '10:30', end: '14:30' }])
  })
})

describe('근무시간은 근무표(배정)를 따른다', () => {
  const other = { ...defaultRules('2026-12', '2026-12-23', '다른 근무지'), today: '2026-12-18' }
  const r = (date: string, inT: string | null, outT: string | null): DayRecord => ({
    ...rec(date, inT, outT),
    plannedStart: '09:00',
    plannedEnd: '13:00',
  })
  it('설정에 다른 시간이 없으면 근무표 시간으로 자르고, 지각도 근무표 기준', () => {
    expect(other.windows).toEqual([])
    const l = recognizeDay(r('2026-12-18', '08:50', '13:10'), other)
    expect([l.planStart, l.planEnd, l.inTime, l.outTime, l.minutes, l.late]).toEqual(['09:00', '13:00', '09:00', '13:00', 210, false])
    expect(recognizeDay(r('2026-12-18', '09:20', '13:00'), other).lateBy).toBe(20)
  })
  it('아직 오지 않은 날도 근무표 시간으로 채운다', () => {
    const s = buildPersonSheet({ directoryId: 'x', name: '가', records: [r('2026-12-17', '09:00', '13:00'), r('2026-12-18', '09:00', '13:00')] }, '2026-12', other)
    const planned = s.lines.filter((l) => l.kind === 'planned')
    expect(planned.length).toBeGreaterThan(0)
    expect(planned.every((l) => l.inTime === '09:00' && l.outTime === '13:00' && l.minutes === 210)).toBe(true)
  })
  it('청춘식당 오후반만 예외 — 근무표 10:00–14:00, 12/7부터 실제 10:30–14:30', () => {
    expect(rules.windows).toEqual([{ team: 'pm', from: '2026-12-07', start: '10:30', end: '14:30' }])
    expect(recognizeDay(rec('2026-12-03', '09:55', '14:05', '10:00'), rules).planStart).toBe('10:00')
    expect(recognizeDay(rec('2026-12-08', '10:25', '14:35', '10:00'), rules).planStart).toBe('10:30')
  })
})

describe('근무지마다 다른 기본값', () => {
  it('시급은 청춘식당만 10,500원, 다른 근무지는 정하지 않음(0)', () => {
    expect(defaultRules('2026-12', '2026-12-23', '청춘식당 근무지').hourlyWage).toBe(10500)
    expect(defaultRules('2026-12', '2026-12-23', '연희노인복지관').hourlyWage).toBe(0)
  })
  it('반 이름은 반이 둘일 때만 붙는다', async () => {
    const { withTeamNames } = await import('../app/features/timesheet/calc')
    const mk = (id: string, planned: string) => buildPersonSheet({ directoryId: id, name: id, records: [rec('2026-12-18', '06:25', '10:30', planned)] }, '2026-12', rules)
    expect(withTeamNames([mk('a', '06:30'), mk('b', '10:00')]).map((p) => p.teamName)).toEqual(['오전반', '오후반'])
    expect(withTeamNames([mk('a', '10:00'), mk('b', '10:00')]).map((p) => p.teamName)).toEqual(['', ''])
  })
})

describe('점검에서 나온 것(12/22)', () => {
  const base = { ...rules, today: '2026-12-18' }
  const recs = [rec('2026-12-17', '06:25', '10:30'), rec('2026-12-18', '06:25', '10:30')]
  it('배정이 끝난 뒤의 날은 근무 예정으로 잡지 않는다', () => {
    const open = buildPersonSheet({ directoryId: 'x', name: '가', records: recs, assignments: [{ weekdays: [1, 2, 3, 4, 5], from: null, to: null }] }, '2026-12', base)
    const ended = buildPersonSheet({ directoryId: 'x', name: '가', records: recs, assignments: [{ weekdays: [1, 2, 3, 4, 5], from: '2026-12-01', to: '2026-12-22' }] }, '2026-12', base)
    expect(open.plannedDays).toBe(8) // 12/21~24, 28~31 (25 성탄절 제외)
    expect(ended.lines.filter((l) => l.kind === 'planned').map((l) => l.date)).toEqual(['2026-12-21', '2026-12-22'])
  })
  it('달 중간에 바뀐 배정은 합치지 않고 기간마다 따로 본다', () => {
    const s = buildPersonSheet(
      { directoryId: 'x', name: '가', records: recs, assignments: [{ weekdays: [1, 3, 5], from: '2026-12-01', to: '2026-12-24' }, { weekdays: [2, 4], from: '2026-12-25', to: null }] },
      '2026-12',
      base,
    )
    expect(s.lines.filter((l) => l.kind === 'planned').map((l) => l.date)).toEqual(['2026-12-21', '2026-12-23', '2026-12-29', '2026-12-31'])
  })
  it('토·일 배정이 있으면 마감 뒤 주말도 근무 예정', () => {
    const s = buildPersonSheet({ directoryId: 'x', name: '가', records: recs, assignments: [{ weekdays: [6], from: null, to: null }] }, '2026-12', base)
    expect(s.lines.filter((l) => l.kind === 'planned').map((l) => l.date)).toEqual(['2026-12-19', '2026-12-26'])
  })
  it('설정에서 입력하다 만 「다른 시간」(빈 시각)은 무시한다', () => {
    const half = { ...base, windows: [{ team: 'am' as const, from: '2026-12-01', start: '', end: '' }] }
    expect(recognizeDay(rec('2026-12-18', '06:25', '10:31'), half).minutes).toBe(210)
  })
  it('공휴일의 빈 기록은 정리할 기록으로 세지 않는다', () => {
    const s = buildPersonSheet({ directoryId: 'x', name: '가', records: [rec('2026-12-24', '06:25', '10:30'), rec('2026-12-25', null, null)] }, '2026-12', { ...rules, cutoffDate: '2026-12-31', today: '2026-12-28' })
    expect(s.issueCount).toBe(0)
  })
})

describe('오늘 근무(끝나기 전)는 눌러서 출결을 넣을 수 있다', () => {
  it('근무 예정으로 보이지만 기록 id 를 갖는다', () => {
    const s = buildPersonSheet({ directoryId: 'x', name: '가', records: [rec('2026-12-22', null, null)], weekdays: [2] }, '2026-12', { ...rules, today: '2026-12-22', nowMinutes: 8 * 60 })
    const l = s.lines.find((x) => x.date === '2026-12-22')!
    expect([l.kind, l.shiftId]).toEqual(['planned', '2026-12-22'])
    // 아직 오지 않은 날은 id 가 없다
    expect(s.lines.find((x) => x.date === '2026-12-29')!.shiftId).toBeNull() // 다음 화요일
  })
})

describe('전체 점검(12/24)', () => {
  const base = { ...rules, cutoffDate: '2026-12-18', today: '2026-12-21', holidays: ['2026-12-25'] }
  it('달 중간에 배정 시간이 바뀌면, 아직 오지 않은 날은 그날 배정의 시간으로 잡는다', () => {
    const s = buildPersonSheet(
      {
        directoryId: 'x',
        name: '가',
        records: [rec('2026-12-17', '06:25', '10:30'), rec('2026-12-18', '06:25', '10:30')],
        assignments: [
          { weekdays: [1, 2, 3, 4, 5], from: '2026-12-01', to: '2026-12-20', start: '06:30', end: '10:30' },
          { weekdays: [1, 2, 3, 4, 5], from: '2026-12-21', to: null, start: '13:00', end: '15:00' },
        ],
      },
      '2026-12',
      base,
    )
    const l = s.lines.find((x) => x.date === '2026-12-21')!
    expect([l.kind, l.inTime, l.outTime, l.minutes]).toEqual(['planned', '13:00', '15:00', 120])
  })
  it('배정이 마감 뒤에 시작하는 사람은 근무 기록이 없어도 근무 예정이 잡힌다', () => {
    const s = buildPersonSheet(
      { directoryId: 'x', name: '가', records: [], assignedWeekdays: [1, 2, 3, 4, 5], assignments: [{ weekdays: [1, 2, 3, 4, 5], from: '2026-12-28', to: null, start: '09:30', end: '10:30' }] },
      '2026-12',
      { ...base, windows: [] }, // 「근무표와 다른 시간」이 없는 근무지
    )
    expect(s.lines.map((l) => l.date)).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'])
    expect(s.plannedMinutes).toBe(240)
  })
  it('오늘이 공휴일이면 빈 기록을 근무 예정으로 잡지 않는다', () => {
    const r = { ...rules, cutoffDate: '2026-12-31', today: '2026-12-25', nowMinutes: 7 * 60, holidays: ['2026-12-25'] }
    const s = buildPersonSheet({ directoryId: 'x', name: '가', records: [rec('2026-12-24', '06:25', '10:30'), rec('2026-12-25', null, null)], weekdays: [1, 2, 3, 4, 5] }, '2026-12', r)
    expect(s.lines.some((l) => l.date === '2026-12-25')).toBe(false)
  })
})
