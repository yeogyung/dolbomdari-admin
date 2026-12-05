// HR 급여 유틸 — 서버와 같은 인정 시간·금액 미리 계산, 사람별 검토 입력 검사, 명단과 검토 행 맞추기
import type { HrAdjustment, HrBatch, HrEntry, HrPerson, HrRounding, HrScheduleRequest, HrShift } from '~/types/hr'
import { reviewState } from './hrAttendance'

/**
 * 인정 시간(분). 서버 `dbo_hr_internal.attendance_total` 과 같다 — 취소되지 않은 근무의 가장 나중 대조를 날마다 더하고,
 * 일별(daily)은 날마다 30분 단위로 버린 뒤 더하고, 월별(monthly)은 한 달 합계를 30분 단위로 버린다
 */
export function recognizedMinutes(shifts: HrShift[], directoryId: string, rounding: HrRounding): number {
  const days = new Map<string, number>()
  for (const s of shifts) {
    if (s.directoryId !== directoryId || s.state === 'cancelled') continue
    days.set(s.workDate, (days.get(s.workDate) ?? 0) + (s.latestReview?.worked_minutes ?? 0))
  }
  const worked = [...days.values()]
  if (rounding === 'daily') return worked.reduce((sum, m) => sum + Math.floor(m / 30) * 30, 0)
  return Math.floor(worked.reduce((sum, m) => sum + m, 0) / 30) * 30
}

/**
 * 이 사람의 이 달 근무 중 대조가 끝나지 않은 수. 0 이 아니면 서버가 검토를 받지 않는다(`hr_unreviewed_attendance`).
 * 아직 오지 않은 근무도 센다 — 서버는 달의 모든 근무가 대조돼야 받으므로 달이 끝나기 전에는 급여를 낼 수 없다
 */
export function personReviewGaps(
  shifts: HrShift[],
  schedule: HrScheduleRequest[],
  directoryId: string,
  today: string,
): number {
  return shifts.filter((s) => {
    if (s.directoryId !== directoryId) return false
    const state = reviewState(s, schedule, today)
    return state !== 'done' && state !== 'cancelled'
  }).length
}

/**
 * 검토한 뒤 그 사람의 대조가 바뀌었는가 — 서버(`require_payroll_ready`)는 검토 행에 적힌 대조 id 묶음·인정 시간이 지금과
 * 같아야 제출·승인을 받는다(`hr_stale_attendance_review`). 같은 분으로 다시 대조해도 대조 id 가 바뀌므로 분만 보면 놓친다
 */
export function entryStale(entry: Pick<HrEntry, 'attendance_review_ids' | 'recognized_minutes'>, shifts: HrShift[], directoryId: string, rounding: HrRounding): boolean {
  if (entry.recognized_minutes !== recognizedMinutes(shifts, directoryId, rounding)) return true
  const now = shifts
    .filter((s) => s.directoryId === directoryId && s.state !== 'cancelled' && s.latestReview)
    .map((s) => s.latestReview!.id)
    .sort()
  const then = [...entry.attendance_review_ids].sort()
  return now.length !== then.length || now.some((id, i) => id !== then[i])
}

export type PayInput = {
  minutes: number
  hourlyRate: number
  educationMinutes: number
  educationRate: number
  adjustments: HrAdjustment[]
}

export type PayPreview = {
  base: number
  education: number
  additions: number
  deductions: number
  gross: number
  net: number
}

/** 서버 `review_entry` 와 같은 계산 — 기본급 round(분×시급/60), 교육비 round(교육 분×교육 시급/60), 총액 = 둘 + 가산 */
export function payPreview(i: PayInput): PayPreview {
  const base = Math.round((i.minutes * i.hourlyRate) / 60)
  const education = Math.round((i.educationMinutes * i.educationRate) / 60)
  const sum = (kind: HrAdjustment['kind']) =>
    i.adjustments.filter((a) => a.kind === kind).reduce((s, a) => s + (Number(a.amountWon) || 0), 0)
  const additions = sum('addition')
  const deductions = sum('deduction')
  const gross = base + education + additions
  return { base, education, additions, deductions, gross, net: gross - deductions }
}

export const ADJUSTMENT_MAX = 50
export const ADJUSTMENT_LABEL_MAX = 100
export const WON_MAX = 9_999_999_999
export const EDUCATION_MINUTES_MAX = 44_640
export const RATE_MAX = 10_000_000

/**
 * 사람별 검토 입력. 총액은 보조금 + 자체 수익이어야 한다(테이블 check). 공공형은 모두 보조금이라 자체 수익을 적고
 * 보조금은 총액에서 뺀 나머지로 둔다
 */
export type EntryForm = {
  educationMinutes: number | null
  educationRate: number | null
  adjustments: HrAdjustment[]
  earnedRevenueWon: number | null
}

const intIn = (v: number | null, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max

/** 서버 검사(`hr_unconfirmed_amount` · `hr_invalid_adjustment` · 테이블 check)와 같은 입력 검사. 문제가 없으면 null */
export function entryFormError(f: EntryForm, preview: PayPreview): string | null {
  if (!intIn(f.educationMinutes, EDUCATION_MINUTES_MAX)) return '교육 시간은 0분 이상 정수로 적어 주세요.'
  if (!intIn(f.educationRate, RATE_MAX)) return '교육 시급은 0원 이상 정수로 적어 주세요.'
  if (f.educationMinutes > 0 && f.educationRate === 0) return '교육 시간이 있으면 교육 시급을 적어 주세요.'
  if (f.adjustments.length > ADJUSTMENT_MAX) return `조정 항목은 ${ADJUSTMENT_MAX}개까지입니다.`
  for (const a of f.adjustments) {
    const label = a.label.trim()
    if (!label || label.length > ADJUSTMENT_LABEL_MAX) return `조정 항목 이름을 ${ADJUSTMENT_LABEL_MAX}자 안으로 적어 주세요.`
    if (!intIn(a.amountWon, WON_MAX)) return `「${label}」 금액을 0원 이상 정수로 적어 주세요.`
  }
  if (preview.deductions > preview.gross) return '공제 합계가 총액보다 큽니다.'
  if (!intIn(f.earnedRevenueWon, WON_MAX)) return '자체 수익을 0원 이상 정수로 적어 주세요.'
  if (f.earnedRevenueWon > preview.gross) return '자체 수익이 총액보다 큽니다.'
  return null
}

export type HrRosterRow = {
  directoryId: string
  name: string
  entry: HrEntry | null
  /** 검토는 있는데 이 달 명단에 없다(배정이 끝났다) — 빼야 제출된다 */
  outsideRoster: boolean
}

/** 명단의 사람마다 검토 행을 붙이고, 명단 밖 검토 행은 뒤에 붙인다. 서버는 둘이 같아야 제출을 받는다(`hr_incomplete_roster`) */
export function rosterRows(roster: HrPerson[], entries: HrEntry[]): HrRosterRow[] {
  const byPerson = new Map(entries.map((e) => [e.directory_id, e]))
  const rows: HrRosterRow[] = roster.map((p) => ({
    directoryId: p.id,
    name: p.name,
    entry: byPerson.get(p.id) ?? null,
    outsideRoster: false,
  }))
  const inRoster = new Set(roster.map((p) => p.id))
  for (const e of entries) {
    if (!inRoster.has(e.directory_id)) {
      rows.push({ directoryId: e.directory_id, name: e.participant_name, entry: e, outsideRoster: true })
    }
  }
  return rows
}

/** 가장 나중 차수 — 서버가 차수 높은 것부터 준다 */
export function latestBatch(batches: HrBatch[]): HrBatch | null {
  return batches.reduce<HrBatch | null>((top, b) => (!top || b.revision > top.revision ? b : top), null)
}

/** 새 차수를 열 수 있는가. 앞 차수가 있으면 정정 사유가 필요하다(서버 `hr_batch_already_open_or_missing_reason`) */
export function openBatchRule(latest: HrBatch | null): { allowed: boolean; needsReason: boolean } {
  if (!latest) return { allowed: true, needsReason: false }
  return { allowed: latest.status !== 'draft' && latest.status !== 'submitted', needsReason: true }
}

/** 제출 증빙 — 한 줄에 하나, 빈 줄은 뺀다. 서버는 1~20개, 하나에 500자까지 */
export function evidenceLines(text: string): string[] {
  return [...new Set(text.split('\n').map((l) => l.trim()).filter(Boolean))]
}

export function evidenceError(lines: string[]): string | null {
  if (lines.length === 0) return '증빙을 한 줄 이상 적어 주세요.'
  if (lines.length > 20) return '증빙은 20줄까지입니다.'
  if (lines.some((l) => l.length > 500)) return '증빙 한 줄은 500자까지입니다.'
  return null
}
