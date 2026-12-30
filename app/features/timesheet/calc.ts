// 출근부·임금명세서 — 서버가 준 근무별 인정시간을 표·서류에 쓸 한 사람 한 달로 모으는 순수 계산.
//  - 오늘까지의 인정시간은 서버(`GET /timesheet`)가 계산한다. 급여와 같은 값이라 여기서 다시 계산하지 않는다(IA WB-34-10, 2026-12-27).
//    출근한 날 = 예정 근무시간 − 무급 휴게. 지각은 표시만 하고, 조퇴·추가 근무는 담당자가 확인한 뒤 30분 단위로 조정한다.
//  - 내일부터 이달 말까지는 근무표의 예정 근무(`GET /roster?includePlanned=1`)로 채운다.
// 화면·서버를 부르지 않는다 — 테스트(test/timesheet.test.ts)가 이 파일만 불러 검증한다.
// utils/ 가 아니라 features/ 에 둔다 — Nuxt 전역 자동 불러오기에 올라가지 않아 다른 화면의 같은 이름과 섞이지 않는다.
import type { HrDay, HrShiftState } from '~/types/hr'
import type { PlannedRosterRow } from '~/utils/roster'
import { basePay } from '../../utils/hrPay'

/** 오전반·오후반 */
export type Team = 'am' | 'pm'

export type Issue =
  | 'no_record' // 출근 기록 없음(결근인지 미입력인지 확인)
  | 'missing_checkout'
  | 'missing_checkin'
  | 'early_leave' // 예정보다 30분 이상 일찍 퇴근 — 인정시간을 확인해야 한다
  | 'odd_time' // 자정을 넘기거나 배정 시간과 겹치지 않는 기록
  | 'no_memo' // 이유 없이 고친 기록
  | 'recheck' // 인정시간을 확인한 뒤 출퇴근 기록이 바뀜
  | 'multiple' // 같은 날 근무가 둘 이상
  | 'edited' // 담당자가 고친 기록(문제가 아니라 표시용)

export interface DayLine {
  /** 출결 근무 id. 예정(내일부터) 줄은 null — 고칠 기록이 아직 없다 */
  shiftId: string | null
  date: string
  /** pending = 오늘 아직 기록이 없거나 근무 중. 정리할 기록이 아니다. 근무가 끝나기 전이면 예정 시간(minutes)을 합계에 넣고, 끝난 뒤에는 0 */
  kind: 'worked' | 'absent' | 'excused' | 'planned' | 'unknown' | 'pending' | 'moved' | 'suspended'
  team: Team
  /** 원본 시각 'HH:MM' */
  rawIn: string | null
  rawOut: string | null
  /** 근무표의 예정 시각 'HH:MM' */
  planStart: string
  planEnd: string
  /** 예정 근무시간 − 무급 휴게. 새 기준 전(2026-11 까지)은 null */
  plannedMinutes: number | null
  /** 서류의 시간 칸 'HH:MM' — 보통 예정 시각, 실제 시각으로 보완한 날과 새 기준 전은 그 시각 */
  inTime: string
  outTime: string
  /** 인정 분(급여와 같다) */
  minutes: number
  /** 담당자가 조정한 분. 조정하지 않았거나 예정 그대로 인정했으면 0 */
  adjusted: number
  /** 예정보다 늦게 온·일찍 간 분(표시용. 인정시간을 줄이지 않는다) */
  lateBy: number
  earlyBy: number
  issues: Issue[]
  memo: string | null
  review: HrDay['latestReview']
  hrState: HrShiftState | null
}

/** 지각은 10분 넘게, 조퇴는 30분 이상(서버 `early_leave` 와 같다) 차이 날 때만 표시한다 */
export const isLate = (l: DayLine) => l.lateBy > 10
export const isEarly = (l: DayLine) => l.earlyBy >= 30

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

/** 요일 0=일 … 6=토 */
export const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay()

export const WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토']

export function isOffDay(date: string, holidays: string[]): boolean {
  const w = weekdayOf(date)
  return w === 0 || w === 6 || holidays.includes(date)
}

/** 확인이 필요한 서버 상태 → 화면의 문제. 여기 없는 상태는 인정됐거나(minutes 가 있다) 결석·옮김·중단이다 */
const STATE_ISSUE: Partial<Record<HrShiftState, Issue>> = {
  no_record: 'no_record',
  start_missing: 'missing_checkin',
  end_missing: 'missing_checkout',
  auto_ended: 'missing_checkout',
  early_leave: 'early_leave',
  off_schedule: 'odd_time',
  overnight: 'odd_time',
  no_memo: 'no_memo',
  stale: 'recheck',
  multiple: 'multiple',
}

export interface Now {
  /** 오늘(서울) */
  today: string
  /** 지금 시각(서울, 자정부터 분) */
  nowMinutes: number
}
/** 오늘 출근만 찍힌 근무는 예정 퇴근 1시간 뒤까지 「근무 중」으로 본다 */
const TODAY_GRACE = 60

/** 서버의 근무 한 건을 표의 한 칸으로 */
export function dayLine(d: HrDay, now: Now): DayLine {
  const planStart = d.plannedStart?.slice(0, 5) ?? '00:00'
  const planEnd = d.plannedEnd?.slice(0, 5) ?? '00:00'
  const rawIn = d.startedAt ? hm(seoulMinutes(d.startedAt)) : null
  const rawOut = d.endedAt ? hm(seoulMinutes(d.endedAt)) : null
  const plannedMinutes = d.plannedMinutes ?? null
  const review = d.latestReview
  const timed = d.hrState === 'reviewed' && review?.actualStart && review.actualEnd
  // 새 기준은 예정 시각을 적는다(찍힌 시각이 아니라 인정한 시간이다). 전 기준은 찍힌 시각이 곧 인정 시각이다
  const [inTime, outTime] = timed
    ? [review.actualStart!.slice(0, 5), review.actualEnd!.slice(0, 5)]
    : plannedMinutes === null
      ? [rawIn ?? planStart, rawOut ?? planEnd]
      : [planStart, planEnd]
  const line: DayLine = {
    shiftId: d.id,
    date: d.workDate,
    kind: 'unknown',
    team: teamOf(planStart),
    rawIn,
    rawOut,
    planStart,
    planEnd,
    plannedMinutes,
    inTime,
    outTime,
    minutes: 0,
    adjusted: 0,
    lateBy: rawIn ? Math.max(0, toMin(rawIn) - toMin(planStart)) : 0,
    earlyBy: rawOut ? Math.max(0, toMin(planEnd) - toMin(rawOut)) : 0,
    // updated_by 는 QR 출퇴근도 채운다(attendanceState.ts) — 손으로 넣은 기록만 「고친 기록」
    issues: d.method === 'manual' ? ['edited'] : [],
    memo: d.memo,
    review,
    hrState: d.hrState,
  }
  if (d.hrState === 'rescheduled') return { ...line, kind: 'moved' }
  if (d.hrState === 'suspended') return { ...line, kind: 'suspended' }
  if (d.hrState === 'marked_absent') return { ...line, kind: d.status === 'excused' ? 'excused' : 'absent' }
  if (d.hrState === 'reviewed' && review && review.outcome !== 'worked' && review.outcome !== 'left_early')
    return { ...line, kind: review.outcome === 'rescheduled' ? 'moved' : review.outcome }

  const issue = STATE_ISSUE[d.hrState]
  if (!issue && d.minutes !== null) {
    const before = plannedMinutes ?? review?.adjustedFromMinutes ?? d.minutes
    const adjusted = d.hrState === 'reviewed' && review?.adjustedFromMinutes != null ? d.minutes - before : 0
    return { ...line, kind: 'worked', minutes: d.minutes, adjusted }
  }
  if (d.workDate === now.today) {
    const working = issue === 'missing_checkout' && now.nowMinutes < toMin(planEnd) + TODAY_GRACE
    // 끝나기 전에는 내일 이후처럼 예정 시간으로 센다. 끝났는데 기록이 빠져 있으면 예정으로 채우지 않는다
    if (issue === 'no_record' || working) return { ...line, kind: 'pending', minutes: now.nowMinutes < toMin(planEnd) ? (plannedMinutes ?? 0) : 0 }
  }
  // 모르는 상태(새 서버)도 조용히 넘기지 않고 확인할 기록으로 둔다
  return { ...line, issues: [...line.issues, issue ?? 'odd_time'] }
}

/** 근무 예정 한 칸 — 근무표 시간에서 그 달 무급 휴게를 뺀다(서버 planned_minutes 와 같은 식) */
export function plannedLine(r: Pick<PlannedRosterRow, 'workDate' | 'plannedStart' | 'plannedEnd'>, breakMinutes: number): DayLine {
  const planStart = r.plannedStart.slice(0, 5)
  const planEnd = r.plannedEnd.slice(0, 5)
  const minutes = Math.max(0, toMin(planEnd) - toMin(planStart) - breakMinutes)
  return {
    shiftId: null,
    date: r.workDate,
    kind: 'planned',
    team: teamOf(planStart),
    rawIn: null,
    rawOut: null,
    planStart,
    planEnd,
    plannedMinutes: minutes,
    inTime: planStart,
    outTime: planEnd,
    minutes,
    adjusted: 0,
    lateBy: 0,
    earlyBy: 0,
    issues: [],
    memo: null,
    review: null,
    hrState: null,
  }
}

export function datesOfMonth(month: string): string[] {
  const [y = 0, m = 1] = month.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return Array.from({ length: last }, (_, i) => `${month}-${pad(i + 1)}`)
}

/** 예정 시간으로 세는 근무 — 내일부터의 예정과 아직 끝나지 않은 오늘 근무 */
export const isPlanned = (l: DayLine) => l.kind === 'planned' || (l.kind === 'pending' && l.minutes > 0)

/** 문제(고친 기록 표시는 빼고) */
export const problemsOf = (l: DayLine) => l.issues.filter((i) => i !== 'edited')

/** 여러 칸을 한꺼번에 처리할 수 있는 칸 — 기록이 빠진 날만. 조퇴 확인·시간 확인은 한 건씩 봐야 한다 */
export const isBulkable = (l: DayLine) => l.issues.some((i) => i === 'no_record' || i === 'missing_checkin' || i === 'missing_checkout')

/** 인정시간을 조정할 수 있는 상태인가(서버 dbo_hr_adjust_minutes 와 같다). 권한과 급여 확정은 서버가 본다 */
export function canAdjustLine(l: DayLine): boolean {
  if (!l.rawIn || !l.rawOut || adjustBase(l) === null) return false
  return (l.kind === 'worked' && l.hrState !== null) || l.hrState === 'early_leave' || (l.hrState === 'stale' && l.kind === 'unknown')
}
/** 조정을 시작하는 분 — 인정된 날은 지금 인정 분, 확인 전이면 예정 근무시간 */
export const adjustBase = (l: DayLine): number | null => (l.kind === 'worked' ? l.minutes : l.plannedMinutes)
/** 0분(예정 그대로 인정)도 저장할 수 있는가 — 확인이 필요한 날만 */
export const canConfirmAsIs = (l: DayLine) => l.hrState === 'early_leave' || l.hrState === 'stale'

/** 조정 입력 검사. 문제가 없으면 null */
export function adjustError(l: DayLine, delta: number, reason: string): string | null {
  const base = adjustBase(l)
  if (base === null) return '예정 근무시간이 없어 조정할 수 없습니다.'
  if (delta === 0 && !canConfirmAsIs(l)) return '−30분이나 +30분으로 조정해 주세요.'
  if (base + delta <= 0) return '0분으로는 조정할 수 없습니다. 결석은 「출퇴근 시각」에서 바꿔 주세요.'
  if (base + delta > 1440) return '하루는 24시간을 넘을 수 없습니다.'
  if (!reason.trim()) return '조정한 이유를 적어 주세요.'
  return null
}

/** '+30' · '−30' */
export const signed = (min: number) => `${min > 0 ? '+' : '−'}${Math.abs(min)}`

export interface PersonInput {
  directoryId: string
  name: string
  lines: DayLine[]
  /**
   * 「그날 근무 아님」으로 뺀 날. DB 에 결석을 쓰지 않는다. 기록이 있는 날은 빼지 않는다(그건 출결을 고쳐야 한다)
   */
  offDates?: string[]
  /** 교육·간담회 시간(분), 기타 지급·공제(원) */
  educationMinutes?: number
  holidayPay?: number
  nightPay?: number
  deductions?: { health?: number; employment?: number; other?: number }
}

export interface PersonSheet {
  directoryId: string
  name: string
  team: Team
  /** 화면·서류에 쓰는 반 이름. 근무지에 반이 둘(9시 전 시작 / 그 뒤 시작)일 때만 '오전반'·'오후반', 하나뿐이면 '' */
  teamName: string
  /** 이 달에 근무가 있는 요일 */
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

const daysOf = (lines: DayLine[]) => new Set(lines.map((l) => l.date)).size

export function buildPersonSheet(p: PersonInput, hourlyWage: number): PersonSheet {
  const off = new Set(p.offDates ?? [])
  const lines = p.lines
    .filter((l) => !(off.has(l.date) && l.issues.includes('no_record')))
    .sort((a, b) => a.date.localeCompare(b.date) || a.planStart.localeCompare(b.planStart))
  const worked = lines.filter((l) => l.kind === 'worked')
  const workedDates = new Set(worked.map((l) => l.date))
  const planned = lines.filter(isPlanned)
  const minutes = worked.reduce((s, l) => s + l.minutes, 0)
  const plannedMinutes = planned.reduce((s, l) => s + l.minutes, 0)
  const educationMinutes = p.educationMinutes ?? 0
  // 달 전체 분을 한 번에 곱해 반올림한다 — 급여 화면의 기본급과 같은 식
  const base = basePay(minutes + plannedMinutes, hourlyWage)
  const education = basePay(educationMinutes, hourlyWage)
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
    team: lines[0]?.team ?? 'am',
    teamName: '',
    weekdays: [...new Set(lines.map((l) => weekdayOf(l.date)))].sort(),
    lines,
    workedDays: workedDates.size,
    plannedDays: daysOf(planned.filter((l) => !workedDates.has(l.date))),
    absentDays: daysOf(lines.filter((l) => l.kind === 'absent')),
    minutes,
    plannedMinutes,
    educationMinutes,
    pay: { base, education, holiday, night, gross, health, employment, other, deduction, net: gross - deduction },
    issueCount: lines.filter((l) => problemsOf(l).length).length,
  }
}

/** 서류에 적을 줄 — 다른 날로 옮긴 근무는 옮긴 날에 적히므로 뺀다 */
export const docLines = (p: PersonSheet) => p.lines.filter((l) => l.kind !== 'moved')

// ── 출근부 서식(인쇄·한글 파일 공용) ───────────────────────────
const BASE_ROWS = 20 // 기관 서식의 줄 수
const MAX_ROWS = 25 // 한 장에 넣는 최대 줄 수(줄 높이를 줄여 맞춘다)
/** 한 사람의 출근부를 장으로 나눈다. 평일이 20일을 넘는 달은 줄을 늘려 한 장에, 25줄을 넘으면 다음 장으로 */
export function docPages(p: PersonSheet): { rows: number; chunks: DayLine[][] } {
  const lines = docLines(p)
  const rows = Math.min(MAX_ROWS, Math.max(BASE_ROWS, lines.length))
  const chunks: DayLine[][] = []
  for (let i = 0; i < Math.max(lines.length, 1); i += rows) chunks.push(lines.slice(i, i + rows))
  return { rows, chunks }
}
/**
 * 날짜 줄 높이(1/100pt) — 서식의 20줄 높이에서 한 줄 남짓을 뺀 만큼을 n줄이 나눠 쓴다.
 * 여유를 두는 이유: 어느 칸의 글자가 두 줄로 넘어가 표가 길어져도 아래 기관 로고가 다음 쪽으로 밀리지 않게.
 */
export const docRowHeight = (rows: number, base = 2758) => Math.floor((base * BASE_ROWS - 2400) / rows)
/** 일자 칸이 좁아(서식 그대로) 요일 없이 월/일만 */
export const docMd = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`
export const docContent = (l: DayLine, c: { am: string; pm: string }) =>
  l.kind === 'worked' || isPlanned(l) ? (l.team === 'am' ? c.am : c.pm) : ''
/** 비고 칸 — 서식대로 빈칸. 한 사람이 두 장일 때만 쪽 번호 */
export const docNote = (page: number, count: number) => (count > 1 ? `${page + 1}/${count}쪽` : '')
/** 근무 결과 칸은 좁다 — 「52시간 30분」은 두 줄이 되므로 「52시간30분」으로 붙여 쓴다 */
export const docHours = (p: PersonSheet) => `${p.workedDays + p.plannedDays}일/${hoursText(p.minutes + p.plannedMinutes).replace(' ', '')}`
/** 칸(너비·높이 pt) 안에 들어가는 가장 큰 글자 크기. 서식은 15pt */
export function fitPt(text: string, width: number, height: number): number {
  const em = [...text].reduce((a, c) => a + (c.charCodeAt(0) > 0x2e80 ? 0.97 : 0.55), 0)
  for (let pt = 15; pt > 5; pt -= 0.5) if (Math.ceil((em * pt) / width) * pt * 1.2 <= height) return pt
  return 5
}

/** 출근부 머리줄(사업단명·성명)이 칸 안에 한 줄로 들어가는 글자 크기(pt). 자간 0.1em·장평 95%·앞 여백 1em 은 서식(attendanceForm.css) 값이다 */
export function fitHeadPt(text: string, width: number): number {
  const em = [...text].reduce((a, c) => a + 0.1 + (c.charCodeAt(0) > 0x2e80 ? 0.93 : /[\s:.]/.test(c) ? 0.3 : 0.68), 1) * 0.95
  return Math.max(5, Math.min(15, Math.floor((width / em) * 2) / 2))
}

/**
 * 서류의 시간 칸(인쇄·한글 파일 공용). 조정한 분은 적지 않는다 — 합계에만 들어가고 표시는 어드민 화면에만 한다.
 * 확인이 필요한 날은 빈칸으로 둔다 — 정리할 기록 표시는 어드민 화면에만 한다.
 */
export function docTimeText(l: DayLine): string {
  if (l.kind === 'absent') return '/'
  if (l.kind === 'excused') return '인정 결석'
  if (l.kind === 'suspended') return '출근 중단'
  if ((l.kind === 'pending' && !isPlanned(l)) || l.kind === 'unknown') return ''
  return `${l.inTime}~${l.outTime}`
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
  early_leave: '조퇴 확인',
  missing_checkout: '퇴근 누락',
  missing_checkin: '출근 누락',
  no_record: '기록 없음',
  odd_time: '시간 확인',
  no_memo: '고친 이유 없음',
  recheck: '다시 확인',
  multiple: '하루 여러 근무',
  edited: '수정됨',
}

/** 날짜가 고정된 공휴일(월-일) — 날짜 줄의 빨간 표시와 활동일지 기본 시간표에만 쓴다. 근무를 빼는 것은 휴무 관리에 등록한 날이다 */
const FIXED_HOLIDAYS = ['01-01', '03-01', '05-05', '06-06', '08-15', '10-03', '10-09', '12-25']
export const fixedHolidays = (month: string) => FIXED_HOLIDAYS.filter((d) => d.startsWith(month.slice(5))).map((d) => `${month.slice(0, 4)}-${d}`)

/** 그 달의 기본 지급일(다음 달 5일) */
export function defaultPayDate(month: string): string {
  const [y = 0, m = 1] = month.split('-').map(Number)
  const next = new Date(Date.UTC(y, m, 5))
  return `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-05`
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
