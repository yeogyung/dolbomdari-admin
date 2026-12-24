/*
  활동일지(공익활동 사업단) — 출근부와 달리 출퇴근 기록이 아니라 「이 달 활동 시간표」로 채운다.
  기관이 달마다 날짜별 활동시간(예: 2시간·1시간)과 교육·평가회 날을 정해 월 활동시간(30시간)을 맞추고,
  모든 참여자에게 같은 표를 쓴다. 달 중간에 그만둔 사람만 그 뒤 줄을 비운다.
*/
import { weekdayOf } from './calc'

export interface ActivityDay {
  date: string // YYYY-MM-DD
  start: string // HH:MM
  end: string
  /** 교육·평가회처럼 배달이 아닌 날의 이름. 있으면 활동내용·장소를 비우고 서명 칸에 이 이름을 적는다 */
  label?: string
}
export interface ActivityPlan {
  days: ActivityDay[]
  content: string
  place: string
  /** 수요처 담당자(이름·직함) */
  client: string
  /** 기관 담당자(이름·직함)와 연락처 */
  manager: string
  managerTel: string
}
export interface ActivityRow {
  no: number
  /** 빈 줄(그만둔 뒤·남는 줄)은 date 가 '' */
  date: string
  start: string
  end: string
  minutes: number
  content: string
  place: string
  label: string
}
export interface ActivitySheet {
  directoryId: string
  name: string
  rows: ActivityRow[]
  minutes: number
}

export const ACTIVITY_ROWS = 20
const mins = (t: string) => (/^\d{2}:\d{2}$/.test(t) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : NaN)
/** 그날 활동시간(분). 시각이 비었거나 거꾸로면 0 */
export function dayMinutes(d: Pick<ActivityDay, 'start' | 'end'>): number {
  const m = mins(d.end) - mins(d.start)
  return m > 0 ? m : 0
}
/** 「2」「1.5」 — 활동일지의 총시간 칸 */
export const hoursLabel = (minutes: number) => String(Math.round((minutes / 60) * 100) / 100)
export const planMinutes = (plan: ActivityPlan) => plan.days.reduce((a, d) => a + dayMinutes(d), 0)

/** 기본 시간표 — 그 달의 평일(공휴일 제외)에 근무표 시간을 넣는다. 담당자가 시간표 창에서 고친다 */
export function defaultActivityDays(month: string, holidays: string[], time = { start: '09:30', end: '10:30' }): ActivityDay[] {
  const [y, m] = month.split('-').map(Number) as [number, number]
  const last = new Date(y, m, 0).getDate()
  const days: ActivityDay[] = []
  for (let d = 1; d <= last; d++) {
    const date = `${month}-${String(d).padStart(2, '0')}`
    const w = weekdayOf(date)
    if (w === 0 || w === 6 || holidays.includes(date)) continue
    days.push({ date, ...time })
  }
  return days
}

/** 2026년 12월 찾아가는도시락 — 기관이 쓴 활동일지 그대로(교육 날짜만 수요처마다 다르다) */
export function december2026(siteName: string): ActivityDay[] {
  const edu = siteName.includes('서대문종합') ? 9 : 10
  const two = [1, 2, 3, 4, 7, 8, 9, 10, 11, 14, 15].filter((d) => d !== edu)
  const one = [16, 17, 18, 22, 23, 24, 28, 29]
  const at = (d: number) => `2026-12-${String(d).padStart(2, '0')}`
  return [
    ...two.map((d) => ({ date: at(d), start: '09:30', end: '11:30' })),
    { date: at(edu), start: '09:00', end: '10:00', label: '혹한기교육' },
    ...one.map((d) => ({ date: at(d), start: '09:30', end: '10:30' })),
    { date: at(21), start: '11:00', end: '12:00', label: '종결평가회' },
  ].sort((a, b) => a.date.localeCompare(b.date))
}

/** 달 중간에 시작하거나 그만둔 사람의 활동 기간(빈 값 = 제한 없음) */
export interface ActivitySpan {
  from?: string
  to?: string
}

/** 시간표에서 고쳐야 인쇄할 수 있는 것 — 빈 날짜, 다른 달 날짜, 겹친 날짜, 거꾸로 된 시각 */
export function planProblems(plan: ActivityPlan, month: string): string[] {
  const out: string[] = []
  const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`
  if (plan.days.some((d) => !d.date)) out.push('날짜가 비어 있는 줄이 있습니다.')
  const other = plan.days.filter((d) => d.date && !d.date.startsWith(month))
  if (other.length) out.push(`${other.map((d) => md(d.date)).join(', ')}은 이 달 날짜가 아닙니다.`)
  const seen = new Set<string>()
  const dup = new Set<string>()
  for (const d of plan.days) if (d.date) (seen.has(d.date) ? dup : seen).add(d.date)
  if (dup.size) out.push(`${[...dup].sort().map(md).join(', ')}이 두 번 들어가 있습니다.`)
  const bad = plan.days.filter((d) => d.date && !dayMinutes(d))
  if (bad.length) out.push(`${bad.map((d) => md(d.date)).join(', ')}의 시작·종료 시각을 확인해 주세요.`)
  return out
}

/** 담당자 서명 칸에 적을 이름 — 「사회복지사 홍길동」「홍길동 주임」에서 직함을 뺀다 */
export function signerName(manager: string): string {
  const words = manager.trim().split(/\s+/).filter(Boolean)
  const names = words.filter((w) => !/(복지사|주임|팀장|과장|대리|선생님|담당자?|매니저)$/.test(w))
  return (names.length ? names : words).join(' ')
}

/** 한 사람의 활동일지. 활동 기간(span) 밖의 날은 빈 줄로 두고 시간에서 뺀다 */
export function buildActivitySheet(person: { directoryId: string; name: string }, plan: ActivityPlan, span?: ActivitySpan | string): ActivitySheet {
  const sp: ActivitySpan = typeof span === 'string' ? { to: span } : (span ?? {})
  const days = [...plan.days].filter((d) => d.date).sort((a, b) => a.date.localeCompare(b.date))
  const rows: ActivityRow[] = days.map((d, i) => {
    const gone = (!!sp.to && d.date > sp.to) || (!!sp.from && d.date < sp.from)
    return gone
      ? { no: i + 1, date: '', start: '', end: '', minutes: 0, content: '', place: '', label: '' }
      : {
          no: i + 1,
          date: d.date,
          start: d.start,
          end: d.end,
          minutes: dayMinutes(d),
          content: d.label ? '' : plan.content,
          place: d.label ? '' : plan.place,
          label: d.label ?? '',
        }
  })
  for (let i = rows.length; i < ACTIVITY_ROWS; i++) rows.push({ no: i + 1, date: '', start: '', end: '', minutes: 0, content: '', place: '', label: '' })
  return { directoryId: person.directoryId, name: person.name, rows, minutes: rows.reduce((a, r) => a + r.minutes, 0) }
}
