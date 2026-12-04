// HR 출결 대조 유틸 — 근무별 대조 상태(안 함·낡음·안 맞음·끝남), QR 기록에서 고른 기본값, 입력 검사
import type { HrOutcome, HrScheduleRequest, HrShift } from '~/types/hr'

export const HR_OUTCOME_LABELS: Record<HrOutcome, string> = {
  worked: '근무',
  left_early: '조퇴',
  absent: '결근',
  rescheduled: '옮김',
  suspended: '출근 중단',
}

/** 둘 다 없거나 같은 순간인가 — 서버가 시각을 담는 모양(+00:00·+09:00)이 달라도 같은 순간이면 같다 */
export function sameInstant(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return !a && !b
  return Date.parse(a) === Date.parse(b)
}

/** QR 출근~퇴근 분(내림). 시각이 없거나 거꾸로면 null */
export function minutesBetween(start: string | null, end: string | null): number | null {
  if (!start || !end) return null
  const ms = Date.parse(end) - Date.parse(start)
  if (!Number.isFinite(ms) || ms <= 0) return null
  return Math.floor(ms / 60_000)
}

/** 그날을 덮는 승인된 출근 중단 */
export function suspensionOn(schedule: HrScheduleRequest[], directoryId: string, date: string): HrScheduleRequest | null {
  return (
    schedule.find(
      (r) =>
        r.kind === 'suspension' &&
        r.status === 'approved' &&
        r.directory_id === directoryId &&
        r.start_date <= date &&
        r.end_date >= date,
    ) ?? null
  )
}

/** 이 근무를 옮긴 승인된 근무일 변경 */
export function approvedChange(schedule: HrScheduleRequest[], shiftId: string): HrScheduleRequest | null {
  return schedule.find((r) => r.kind === 'change' && r.status === 'approved' && r.shift_id === shiftId) ?? null
}

/**
 * - future: 아직 오지 않은 날(서버가 대조를 받지 않는다)
 * - cancelled: 취소된 근무(급여에서 빠진다)
 * - unreviewed: 대조 전
 * - stale: 대조한 뒤 QR 출퇴근 시각이 바뀌었다
 * - mismatch: 대조 결과가 승인된 근무일 변경·출근 중단과 맞지 않는다
 * - done: 급여에 들어갈 수 있다
 */
export type ReviewState = 'future' | 'cancelled' | 'unreviewed' | 'stale' | 'mismatch' | 'done'

/**
 * 서버 급여 계산(`dbo_hr_internal.attendance_total` 의 ready)과 같은 조건으로 본다.
 *
 * **낡음은 QR 출퇴근 시각만 비교한다.** 서버는 출결 상태·방법·수정 시각까지 같아야 하는데 `worksite_month` 가
 * 그 칸을 주지 않는다. 그래서 여기서 「끝남」이어도 급여 검토에서 `hr_unreviewed_attendance` 로 걸릴 수 있다.
 */
export function reviewState(shift: HrShift, schedule: HrScheduleRequest[], today: string): ReviewState {
  if (shift.state === 'cancelled') return 'cancelled'
  if (shift.workDate > today) return 'future'
  const review = shift.latestReview
  if (!review) return 'unreviewed'
  const raw = review.raw_attendance
  if (!sameInstant(raw?.startedAt, shift.startedAt) || !sameInstant(raw?.endedAt, shift.endedAt)) return 'stale'
  const suspended = !!suspensionOn(schedule, shift.directoryId, shift.workDate)
  const moved = !!approvedChange(schedule, shift.id)
  if (suspended !== (review.outcome === 'suspended')) return 'mismatch'
  if (review.outcome !== 'suspended' && moved !== (review.outcome === 'rescheduled')) return 'mismatch'
  return 'done'
}

export const REVIEW_STATE_LABELS: Record<ReviewState, string> = {
  future: '예정',
  cancelled: '취소된 근무',
  unreviewed: '대조 전',
  stale: '출결이 바뀜',
  mismatch: '다시 대조',
  done: '대조함',
}

export function reviewStateTone(state: ReviewState): 'green' | 'amber' | 'red' | 'gray' {
  if (state === 'done') return 'green'
  if (state === 'unreviewed') return 'amber'
  if (state === 'stale' || state === 'mismatch') return 'red'
  return 'gray'
}

/** 다시 대조해야 하는 근무인가 */
export function needsReview(state: ReviewState): boolean {
  return state === 'unreviewed' || state === 'stale' || state === 'mismatch'
}

export type ReviewDraft = { outcome: HrOutcome; workedMinutes: number | null; breakMinutes: number }

/**
 * 대조 기본값. 승인된 출근 중단·근무일 변경이 먼저고, 그다음 QR 기록이다.
 * QR 출근만 있고 퇴근이 없으면 인정 시간을 비워 둔다(`workedMinutes: null`) — 종이 출근부로 채워야 한다.
 * 휴게는 0 으로 둔다. QR 은 휴게를 모른다
 */
export function reviewDefault(shift: HrShift, schedule: HrScheduleRequest[]): ReviewDraft {
  if (suspensionOn(schedule, shift.directoryId, shift.workDate)) {
    return { outcome: 'suspended', workedMinutes: 0, breakMinutes: 0 }
  }
  if (approvedChange(schedule, shift.id)) return { outcome: 'rescheduled', workedMinutes: 0, breakMinutes: 0 }
  if (shift.startedAt) {
    return { outcome: 'worked', workedMinutes: minutesBetween(shift.startedAt, shift.endedAt), breakMinutes: 0 }
  }
  return { outcome: 'absent', workedMinutes: 0, breakMinutes: 0 }
}

export const REVIEW_REASON_MAX = 1000
export const REVIEW_EVIDENCE_MAX = 500

export type ReviewForm = {
  outcome: HrOutcome | null
  workedMinutes: number | null
  breakMinutes: number | null
  reason: string
  evidenceRef: string
}

const minuteOk = (v: number | null): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 1440

/** 서버 테이블 조건(`dbo_hr_attendance_reviews` check)과 같은 입력 검사. 문제가 없으면 null */
export function reviewFormError(f: ReviewForm): string | null {
  if (!f.outcome) return '대조 결과를 고르세요.'
  if (!minuteOk(f.workedMinutes)) return '인정 시간은 0~1440분 사이 정수로 적어 주세요.'
  if (!minuteOk(f.breakMinutes)) return '휴게 시간은 0~1440분 사이 정수로 적어 주세요.'
  if (f.workedMinutes + f.breakMinutes > 1440) return '인정 시간과 휴게 시간의 합이 하루(1440분)를 넘습니다.'
  const working = f.outcome === 'worked' || f.outcome === 'left_early'
  if (working && f.workedMinutes === 0) return '근무·조퇴는 인정 시간이 있어야 합니다.'
  if (!working && f.workedMinutes > 0) return '결근·옮김·출근 중단은 인정 시간이 0분이어야 합니다.'
  const reason = f.reason.trim()
  if (!reason || reason.length > REVIEW_REASON_MAX) return `대조 사유를 ${REVIEW_REASON_MAX}자 안으로 적어 주세요.`
  const evidence = f.evidenceRef.trim()
  if (!evidence || evidence.length > REVIEW_EVIDENCE_MAX) return `증빙(출근부 등)을 ${REVIEW_EVIDENCE_MAX}자 안으로 적어 주세요.`
  return null
}
