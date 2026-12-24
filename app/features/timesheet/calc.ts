// 출근부·임금명세서 MVP(2026-12-20) — 출결 기록을 기관 양식에 채울 「인정 시간」과 금액으로 바꾸는 순수 계산.
// 설계: 서대문시니어클럽/출근부·명세서_MVP_설계_v0.1.md
//  - 인정 시간 = 예정 근무시간 안으로 자르기. 일찍 온 출근·늦게 찍은 퇴근은 예정 시각으로, 지각·조퇴는 실제 시각 그대로.
//    실제 일한 시간을 올림·내림으로 깎지 않는다(임금 전액 지급 원칙, 운영안내 「지각·조퇴 시 근무시간 명시」).
//  - 휴게는 「N분 이상 근무 시 M분」 규칙으로 뺀다(계약서: 4시간 이상 → 30분).
//  - 마감일 이후의 날은 사람별 근무 요일로 「예정」을 채운다(DB 에 쓰지 않는다).
// 화면·서버를 부르지 않는다 — 테스트(test/timesheet.test.ts)가 이 파일만 불러 검증한다.
// utils/ 가 아니라 features/ 에 둔다 — Nuxt 전역 자동 불러오기에 올라가지 않아 다른 화면의 같은 이름과 섞이지 않는다.

/** 오전반·오후반 */
export type Team = 'am' | 'pm'

/** 날짜 범위별 근무시간. to 가 없으면 끝까지 */
export interface ScheduleWindow {
  team: Team
  from: string
  to?: string
  start: string // 'HH:MM'
  end: string
}

export interface BreakRule {
  /** 이 분 이상 일했으면 */
  minWorkMinutes: number
  /** 이만큼 뺀다 */
  breakMinutes: number
}

export interface TimesheetRules {
  /** 설정 저장 형식 번호 — 2부터 windows 는 「근무표와 다르게 계산할 시간」만 담는다. 3부터 시급 기본값이 근무지마다 다르다(전에는 모두 10,500원) */
  v?: number
  /**
   * 근무표와 다르게 계산할 시간(반·기간별). 비어 있으면 근무표에 배정된 시간 그대로 계산한다.
   * 근무표가 실제와 다를 때만 쓴다(예: 청춘식당 오후반 — 근무표 10:00–14:00, 실제 12/7부터 10:30–14:30).
   */
  windows: ScheduleWindow[]
  breaks: BreakRule[]
  hourlyWage: number
  /** 이 날까지는 실제 기록, 다음 날부터는 예정 */
  cutoffDate: string
  /** 오늘(서울). 마감일이 아직 안 왔으면 오늘 다음 날부터 예정 — 오지 않은 날을 「기록 없음」으로 잡지 않게 */
  today?: string
  /** 지금 시각(서울, 자정부터 분). 넣으면 오늘 근무가 끝나기 전의 빈 기록을 「정리할 기록」으로 세지 않는다 */
  nowMinutes?: number
  /**
   * 시간 맞춤. 'none' = 분 단위(실제 그대로). 'favor30' = 30분 단위, 출근은 내림·퇴근은 올림(예정 안에서). 시각만 보면 어르신께 유리하지만, 휴게 규칙과 겹치면
   * (예: 10:24 퇴근 → 10:30 → 4시간 → 휴게 30분) 분 단위보다 적게 나올 수 있다(2026-12-20 청춘식당 실데이터에서 확인).
   * 출근부(기관 서식 30분 단위)와 명세서가 같은 시간을 쓰도록 계산 규칙으로 둔다 — 보기만 바꾸면 두 문서가 어긋난다.
   * 실제보다 적게 주는 방향(출근 올림·퇴근 내림)은 두지 않는다(임금 전액 지급 원칙)
   */
  rounding?: 'none' | 'favor30'
  /** 주말 외 쉬는 날(공휴일) */
  holidays: string[]
}

/** 출결 기록 한 건(화면이 서버 응답에서 옮겨 담는다) */
export interface DayRecord {
  shiftId: string
  date: string
  plannedStart: string
  plannedEnd: string
  /** ISO. 없으면 null */
  startedAt: string | null
  endedAt: string | null
  /** 기록 상태(present/late/absent/excused …), 기록이 없으면 null */
  status: string | null
  method: string | null
  memo: string | null
  /** 담당자가 고친 기록 */
  edited: boolean
}

export type Issue =
  | 'no_record' // 출근 기록 없음(결근인지 미입력인지 확인)
  | 'missing_checkout'
  | 'missing_checkin'
  | 'odd_time' // 예정과 2시간 넘게 떨어짐, 퇴근이 출근보다 빠름 등
  | 'edited' // 담당자가 고친 기록
  | 'beyond_schedule' // 예정보다 30분 넘게 더 일함(인정 안 함)

export interface DayLine {
  /** 출결 근무 id. 예정(마감 뒤) 줄은 null — 고칠 기록이 아직 없다 */
  shiftId: string | null
  date: string
  kind: 'worked' | 'absent' | 'excused' | 'planned' | 'unknown'
  team: Team | null
  /** 원본 시각 'HH:MM' */
  rawIn: string | null
  rawOut: string | null
  /** 그날의 예정 시각 'HH:MM' — 기본은 근무표(배정) 시간, 설정에 「근무표와 다른 시간」이 있으면 그것 */
  planStart: string | null
  planEnd: string | null
  /** 인정 시각 'HH:MM' */
  inTime: string | null
  outTime: string | null
  /** 휴게 빼기 전 / 뺀 뒤 */
  spanMinutes: number
  breakMinutes: number
  minutes: number
  late: boolean
  leftEarly: boolean
  /** 예정보다 늦게 온·일찍 간 분(표시용. 계산은 이미 실제 시각대로) */
  lateBy: number
  earlyBy: number
  issues: Issue[]
  memo: string | null
}

const pad = (n: number) => String(n).padStart(2, '0')
export const hm = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`
export const toMin = (t: string) => {
  const [h = 0, m = 0] = t.slice(0, 5).split(':').map(Number)
  return h * 60 + m
}

/** ISO → 서울 기준 그날 0시부터의 분 */
export function seoulMinutes(iso: string): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(iso))
      .map((x) => [x.type, x.value]),
  )
  return Number(p.hour) * 60 + Number(p.minute)
}

/** 예정 출근이 9시 전이면 오전반 */
export const teamOf = (plannedStart: string): Team => (toMin(plannedStart) < 9 * 60 ? 'am' : 'pm')

export function windowFor(rules: Pick<TimesheetRules, 'windows'>, team: Team, date: string): ScheduleWindow | null {
  // 출근·퇴근을 다 넣지 않은 줄(설정에서 입력하다 만 것)은 없는 것으로 본다 — 빈 시간이 0분으로 계산되지 않게
  return rules.windows.find((w) => w.start && w.end && w.end > w.start && w.team === team && w.from <= date && (!w.to || date <= w.to)) ?? null
}

export function breakFor(rules: Pick<TimesheetRules, 'breaks'>, span: number): number {
  let b = 0
  for (const r of rules.breaks) if (span >= r.minWorkMinutes) b = Math.max(b, r.breakMinutes)
  return Math.min(b, span)
}

/** 요일 0=일 … 6=토 */
export const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay()

export const WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토']

export function isOffDay(date: string, holidays: string[]): boolean {
  const w = weekdayOf(date)
  return w === 0 || w === 6 || holidays.includes(date)
}

/** 한 날의 기록을 인정 시간으로 */
export function recognizeDay(rec: DayRecord, rules: TimesheetRules): DayLine {
  const team = teamOf(rec.plannedStart)
  const win = windowFor(rules, team, rec.date)
  const winStart = win ? toMin(win.start) : toMin(rec.plannedStart)
  const winEnd = win ? toMin(win.end) : toMin(rec.plannedEnd)
  const base: DayLine = {
    shiftId: rec.shiftId,
    date: rec.date,
    kind: 'unknown',
    team,
    rawIn: rec.startedAt ? hm(seoulMinutes(rec.startedAt)) : null,
    rawOut: rec.endedAt ? hm(seoulMinutes(rec.endedAt)) : null,
    planStart: hm(winStart),
    planEnd: hm(winEnd),
    inTime: null,
    outTime: null,
    spanMinutes: 0,
    breakMinutes: 0,
    minutes: 0,
    late: false,
    leftEarly: false,
    lateBy: 0,
    earlyBy: 0,
    issues: rec.edited ? ['edited'] : [],
    memo: rec.memo,
  }
  if (rec.status === 'absent') return { ...base, kind: 'absent' }
  if (rec.status === 'excused') return { ...base, kind: 'excused' }
  if (!rec.startedAt && !rec.endedAt) return { ...base, kind: 'unknown', issues: [...base.issues, 'no_record'] }
  if (!rec.startedAt) return { ...base, kind: 'unknown', issues: [...base.issues, 'missing_checkin'] }
  if (!rec.endedAt) return { ...base, kind: 'unknown', issues: [...base.issues, 'missing_checkout'] }

  const aIn = seoulMinutes(rec.startedAt)
  const aOut = seoulMinutes(rec.endedAt)
  const issues = [...base.issues]
  if (aOut <= aIn || Math.abs(aIn - winStart) > 120 || Math.abs(aOut - winEnd) > 120) issues.push('odd_time')
  if (aOut > winEnd + 30) issues.push('beyond_schedule')
  let s = Math.max(aIn, winStart)
  let e = Math.min(aOut, winEnd)
  if (rules.rounding === 'favor30') {
    s = Math.max(winStart, Math.floor(s / 30) * 30)
    e = Math.min(winEnd, Math.ceil(e / 30) * 30)
  }
  const span = Math.max(0, e - s)
  const brk = breakFor(rules, span)
  return {
    ...base,
    kind: 'worked',
    inTime: hm(s),
    outTime: hm(Math.max(s, e)),
    spanMinutes: span,
    breakMinutes: brk,
    minutes: span - brk,
    late: aIn > winStart,
    leftEarly: aOut < winEnd,
    lateBy: Math.max(0, aIn - winStart),
    earlyBy: Math.max(0, winEnd - aOut),
    issues,
  }
}

/**
 * 근무 요일 추정 — 실제로 일한 날의 요일 중 2번 이상 나온 것. 격일(월수금/화목)이 배정에 없어서(부록 A) 기록에서 찾는다.
 * 담당자가 화면에서 고칠 수 있다
 */
/**
 * 배정된 요일 — 근무표가 날마다 근무(shift)를 만들어 두므로, 근무가 잡힌 날의 요일이 곧 배정 요일이다.
 * 출근 기록으로 요일을 줄여 잡지 않는다(2026-12-22 결정: 배정을 따른다. 기관 안내도 월~금 5일 출근).
 */
export function assignedWeekdays(records: Pick<DayRecord, 'date'>[]): number[] {
  return [...new Set(records.map((r) => weekdayOf(r.date)))].sort()
}

export function datesOfMonth(month: string): string[] {
  const [y = 0, m = 1] = month.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return Array.from({ length: last }, (_, i) => `${month}-${pad(i + 1)}`)
}

/** 마감일 다음 날부터 달 끝까지, 근무 요일이고 쉬는 날이 아니면 예정 */
/** 실제 기록을 쓰는 마지막 날 = min(마감일, 오늘) */
export const recordsUntil = (rules: Pick<TimesheetRules, 'cutoffDate' | 'today'>) =>
  rules.today && rules.today < rules.cutoffDate ? rules.today : rules.cutoffDate

export function plannedDays(
  month: string,
  team: Team,
  weekdays: number[],
  rules: TimesheetRules,
  /** 근무표 시간. 날짜마다 다를 수 있으면 함수로 준다(달 중간에 배정 시간이 바뀐 사람) */
  roster?: { start: string; end: string } | null | ((date: string) => { start: string; end: string } | null),
  /** 그 날이 근무일인가(배정 기간까지 본다). 없으면 요일만 본다 */
  isWorkday: (date: string) => boolean = (d) => weekdays.includes(weekdayOf(d)),
): DayLine[] {
  // 공휴일은 뺀다. 토·일은 그 요일에 배정이 있을 때만 근무일이다(주말 근무 근무지)
  return datesOfMonth(month)
    .filter((d) => d > recordsUntil(rules) && isWorkday(d) && !rules.holidays.includes(d))
    .map((date) => plannedLine(date, team, rules, typeof roster === 'function' ? roster(date) : roster))
}

/** 오늘 근무가 아직 안 끝났는가 — 예정 퇴근 1시간 뒤까지는 기록이 비어도 문제로 보지 않는다 */
const TODAY_GRACE = 60
export function stillToday(l: DayLine, rules: TimesheetRules): boolean {
  if (rules.nowMinutes == null || !rules.today || l.date !== rules.today || l.kind !== 'unknown' || !l.planEnd) return false
  return rules.nowMinutes < toMin(l.planEnd) + TODAY_GRACE
}

/** 근무 예정 줄. 시간은 설정의 「근무표와 다른 시간」이 있으면 그것, 없으면 근무표 시간(roster) */
export function plannedLine(date: string, team: Team, rules: TimesheetRules, roster?: { start: string; end: string } | null): DayLine {
  {
    {
      const win = windowFor(rules, team, date) ?? roster ?? null
      const span = win ? toMin(win.end) - toMin(win.start) : 0
      const brk = breakFor(rules, span)
      return {
        shiftId: null,
        date,
        kind: 'planned' as const,
        team,
        rawIn: null,
        rawOut: null,
        planStart: win?.start ?? null,
        planEnd: win?.end ?? null,
        inTime: win?.start ?? null,
        outTime: win?.end ?? null,
        spanMinutes: span,
        breakMinutes: brk,
        minutes: span - brk,
        late: false,
        leftEarly: false,
        lateBy: 0,
        earlyBy: 0,
        issues: [],
        memo: null,
      }
    }
  }
}

export interface PersonInput {
  directoryId: string
  name: string
  records: DayRecord[]
  /** 화면에서 고친 근무 요일(없으면 배정 요일) */
  weekdays?: number[]
  /** 근무표 배정의 요일(0=일 … 6=토). 없으면 근무가 잡힌 날에서 구한다 */
  assignedWeekdays?: number[]
  /**
   * 근무표 배정(기간·요일). 있으면 아직 오지 않은 날의 근무 예정을 **배정 기간 안에서만** 잡는다 —
   * 배정이 달 중간에 끝났거나 바뀐 사람에게 끝난 뒤의 날까지 임금을 잡지 않게.
   */
  /** 배정(근무표) — 기간·요일과 그 배정의 근무시간(start·end, HH:MM). 아직 오지 않은 날의 시간은 그날에 해당하는 배정의 시간을 쓴다 */
  assignments?: { weekdays: number[]; from: string | null; to: string | null; start?: string; end?: string }[]
  /**
   * 「그날 근무 아님」으로 뺀 날(Deputy 의 Discard). DB 에 결석을 쓰지 않는다 — 근무 요일 추정이 넉넉해 생긴
   * 「기록 없음」이 원래 쉬는 날일 때 쓴다. 기록이 있는 날은 빼지 않는다(그건 출결을 고쳐야 한다)
   */
  offDates?: string[]
  /** 예정 날의 시간을 따로 정한 것(예: 12/24 만 10:30–13:00). DB 에 쓰지 않는다 */
  plannedTimes?: Record<string, { start: string; end: string }>
  /** 교육·간담회 시간(분), 기타 지급·공제(원) */
  educationMinutes?: number
  holidayPay?: number
  nightPay?: number
  deductions?: { health?: number; employment?: number; other?: number }
}

export interface PersonSheet {
  directoryId: string
  name: string
  team: Team | null
  /** 화면·서류에 쓰는 반 이름. 근무지에 반이 둘(9시 전 시작 / 그 뒤 시작)일 때만 '오전반'·'오후반', 하나뿐이면 '' */
  teamName: string
  weekdays: number[]
  lines: DayLine[]
  workedDays: number
  plannedDays: number
  absentDays: number
  minutes: number
  plannedMinutes: number
  educationMinutes: number
  pay: {
    base: number
    education: number
    holiday: number
    night: number
    gross: number
    health: number
    employment: number
    other: number
    deduction: number
    net: number
  }
  issueCount: number
}

/** 원 미만 절사(정할 것 2-1, 기본값) */
export const wonOf = (minutes: number, wage: number) => Math.floor((minutes * wage) / 60)

export function buildPersonSheet(p: PersonInput, month: string, rules: TimesheetRules): PersonSheet {
  const actual = p.records
    .filter((r) => r.date.startsWith(month) && r.date <= recordsUntil(rules))
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((r) => recognizeDay(r, rules))
  // 근무 기록이 아직 없는 사람(배정이 마감 뒤에 시작)은 배정 시간으로 반을 정한다
  const firstTime = p.assignments?.find((a) => a.start)?.start
  const team = p.records.length ? teamOf(p.records[0]!.plannedStart) : firstTime ? teamOf(firstTime) : null
  const weekdays = p.weekdays ?? p.assignedWeekdays ?? assignedWeekdays(p.records)
  // 화면에서 요일을 직접 정했으면 그 요일, 아니면 배정 기간 안의 배정 요일
  const isWorkday = (d: string) =>
    p.weekdays || !p.assignments?.length
      ? weekdays.includes(weekdayOf(d))
      : p.assignments.some((a) => (!a.from || a.from <= d) && (!a.to || d <= a.to) && a.weekdays.includes(weekdayOf(d)))
  // 오늘 근무가 끝나기 전이면 빈 기록·퇴근 전 기록을 「근무 예정」으로 둔다(찍힌 출근 시각은 그대로 보여 준다)
  // 공휴일은 근무 예정으로 잡지 않는다(아직 오지 않은 날과 같은 기준)
  const pending = actual.filter((l) => stillToday(l, rules) && isWorkday(l.date) && !rules.holidays.includes(l.date))
  const pendingLines = pending.map((l) => ({
    ...plannedLine(l.date, l.team!, rules, l.planStart && l.planEnd ? { start: l.planStart, end: l.planEnd } : null),
    // 오늘 근무는 기록(shift)이 이미 있다 — 근무 예정으로 보이더라도 눌러서 출결을 넣을 수 있게 id 를 남긴다
    shiftId: l.shiftId,
    rawIn: l.rawIn,
    memo: l.memo,
  }))
  // 아직 오지 않은 날의 시간은 근무표 시간 — 이 사람의 가장 최근 근무에 배정된 시간을 쓴다
  const latest = [...p.records].sort((a, b) => a.date.localeCompare(b.date)).at(-1)
  const lastRoster = latest ? { start: latest.plannedStart.slice(0, 5), end: latest.plannedEnd.slice(0, 5) } : null
  // 그날에 해당하는 배정에 시간이 있으면 그 시간(달 중간에 시간이 바뀐 배정), 없으면 가장 최근 근무의 시간
  const roster = (d: string) => {
    const a = p.assignments?.find((x) => x.start && x.end && (!x.from || x.from <= d) && (!x.to || d <= x.to) && x.weekdays.includes(weekdayOf(d)))
    return a ? { start: a.start!, end: a.end! } : lastRoster
  }
  const planned = [...pendingLines, ...(team ? plannedDays(month, team, weekdays, rules, roster, isWorkday) : [])]
    .filter((l) => !(p.offDates ?? []).includes(l.date))
    .map((l) => {
      const t = p.plannedTimes?.[l.date]
      if (!t) return l
      const span = Math.max(0, toMin(t.end) - toMin(t.start))
      const brk = breakFor(rules, span)
      return { ...l, inTime: t.start, outTime: t.end, spanMinutes: span, breakMinutes: brk, minutes: span - brk }
    })
  // 배정이 매일 전원으로 잡혀 있어(부록 A) 근무 요일이 아닌 날의 「기록 없음」은 그 사람의 근무일이 아니다 → 뺀다.
  // 근무 요일인데 기록이 없으면 결근인지 미입력인지 모르므로 남겨 「확인 필요」로 보인다
  const off = new Set(p.offDates ?? [])
  const pendingDates = new Set(pending.map((l) => l.date))
  const kept = actual.filter(
    (l) =>
      !pendingDates.has(l.date) &&
      // 근무일이 아닌 날·쉬는 날로 뺀 날·공휴일의 빈 기록은 문제로 세지 않는다
      !(l.kind === 'unknown' && l.issues.includes('no_record') && (!isWorkday(l.date) || off.has(l.date) || rules.holidays.includes(l.date))),
  )
  const lines = [...kept, ...planned].sort((a, b) => a.date.localeCompare(b.date))
  const worked = lines.filter((l) => l.kind === 'worked')
  const minutes = worked.reduce((s, l) => s + l.minutes, 0)
  const plannedMinutes = planned.reduce((s, l) => s + l.minutes, 0)
  const educationMinutes = p.educationMinutes ?? 0
  const base = wonOf(minutes + plannedMinutes, rules.hourlyWage)
  const education = wonOf(educationMinutes, rules.hourlyWage)
  const holiday = p.holidayPay ?? 0
  const night = p.nightPay ?? 0
  const gross = base + education + holiday + night
  const health = p.deductions?.health ?? 0
  const employment = p.deductions?.employment ?? 0
  const other = p.deductions?.other ?? 0
  const deduction = health + employment + other
  return {
    directoryId: p.directoryId,
    name: p.name,
    team,
    teamName: '',
    weekdays,
    lines,
    workedDays: worked.length,
    plannedDays: planned.length,
    absentDays: lines.filter((l) => l.kind === 'absent').length,
    minutes,
    plannedMinutes,
    educationMinutes,
    pay: { base, education, holiday, night, gross, health, employment, other, deduction, net: gross - deduction },
    issueCount: lines.filter((l) => l.issues.some((i) => i !== 'edited')).length,
  }
}

/** '3시간 30분' */
export function hoursText(min: number): string {
  const h = Math.floor(min / 60)
  const m = min % 60
  return m ? `${h}시간 ${m}분` : `${h}시간`
}

/** '3.5' 처럼 소수 시간(명세서 산식용) */
export const hoursNum = (min: number) => Math.round((min / 60) * 100) / 100

export const ISSUE_LABELS: Record<Issue, string> = {
  no_record: '기록 없음',
  missing_checkout: '퇴근 누락',
  missing_checkin: '출근 누락',
  odd_time: '시간 확인',
  edited: '수정됨',
  beyond_schedule: '예정 초과',
}

/** 청춘식당 기본 규칙(부록 A 실제 기록 기준, 기관 확인 전) */
/** 날짜가 고정된 공휴일(월-일). 설·추석·대체공휴일처럼 해마다 바뀌는 날은 설정에서 직접 넣는다 */
const FIXED_HOLIDAYS = ['01-01', '03-01', '05-05', '06-06', '08-15', '10-03', '10-09', '12-25']

/** 그 달의 기본 마감일(23일)·지급일(다음 달 5일) */
export function monthDefaults(month: string): { cutoffDate: string; payDate: string } {
  const [y = 0, m = 1] = month.split('-').map(Number)
  const next = new Date(Date.UTC(y, m, 5))
  return { cutoffDate: `${month}-23`, payDate: `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-05` }
}

/**
 * 기본 계산 기준. 근무시간은 근무표(배정)를 따르므로 windows 는 비어 있다.
 * 예외 하나 — 청춘식당 오후반은 근무표가 10:00–14:00 인데 실제로는 2026-12-07 부터 10:30–14:30 이다
 * (12/20 기관 안내, 근무표 미반영). 근무표를 고치면 이 예외는 지운다.
 */
export function defaultRules(month: string, cutoffDate: string, site = ''): TimesheetRules {
  const windows: ScheduleWindow[] = []
  if (site.includes('청춘식당') && month >= '2026-12')
    windows.push({ team: 'pm', from: month === '2026-12' ? '2026-12-07' : `${month}-01`, start: '10:30', end: '14:30' })
  return {
    v: 3,
    windows,
    // 휴게: 근로기준법 54조(4시간 일하면 30분 이상). 근무지마다 다르면 설정에서 바꾼다
    breaks: [{ minWorkMinutes: 240, breakMinutes: 30 }],
    // 시급: 청춘식당만 기관 양식의 값(10,500원)을 안다. 다른 근무지는 0(정하지 않음) — 급여 화면의 월 시급을 읽거나 설정에서 넣는다
    hourlyWage: site.includes('청춘식당') ? 10500 : 0,
    cutoffDate,
    holidays: FIXED_HOLIDAYS.filter((d) => d.startsWith(month.slice(5))).map((d) => `${month.slice(0, 4)}-${d}`),
  }
}

/** 반 이름 붙이기 — 근무지에 반이 둘일 때만 오전반·오후반으로 부른다(하나뿐이면 이름 없이) */
export function withTeamNames(sheets: PersonSheet[]): PersonSheet[] {
  const two = new Set(sheets.map((p) => p.team).filter(Boolean)).size > 1
  return sheets.map((p) => ({ ...p, teamName: two ? (p.team === 'am' ? '오전반' : p.team === 'pm' ? '오후반' : '') : '' }))
}

/** '3:30' — 표 칸처럼 좁은 곳에 쓰는 시:분 */
export function hmText(min: number): string {
  return `${Math.floor(min / 60)}:${pad(min % 60)}`
}

/** 근무 요일 표시 '월·수·금' */
export const weekdaysText = (ws: number[]) => (ws.length ? ws.map((w) => WEEKDAY_KO[w]).join('·') : '요일 미정')

/** 바로 고치기 창의 입력 */
export interface EditForm {
  status: 'present' | 'late' | 'absent' | 'excused'
  start: string
  end: string
  memo: string
}
