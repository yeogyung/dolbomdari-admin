// HR 출결 확인 유틸 — 근무별 확인 상태 문구·색·확인 필요 여부, 본인 기록에서 고른 검토 기본값, 검토 입력 검사와 확인 시간 미리 계산
import type { HrDay, HrOutcome, HrShiftState } from '~/types/hr'

export const HR_OUTCOME_LABELS: Record<HrOutcome, string> = {
  worked: '근무',
  left_early: '조퇴',
  absent: '결근',
  rescheduled: '옮김',
  suspended: '출근 중단',
}

/** 출결 확인 상태 문구(설계 5.5-2). 서버 `shift_states` 가 판정한 값을 그대로 보인다 */
export const HR_STATE_LABELS: Record<HrShiftState, string> = {
  reviewed: '보완 완료',
  auto: '자동 인정',
  auto_staff: '자동 인정 · 담당 입력',
  rescheduled: '옮김',
  suspended: '중단',
  no_record: '기록 없음',
  start_missing: '출근 누락',
  end_missing: '퇴근 누락',
  auto_ended: '자동 퇴근',
  no_memo: '사유 없는 수정',
  overnight: '자정 경과',
  multiple: '하루 여러 근무',
  marked_absent: '결석 표시',
  stale: '원본 변경됨',
  early_leave: '조퇴 확인',
  off_schedule: '배정 시간 밖 기록',
  future: '예정',
}

const READY_STATES: ReadonlySet<HrShiftState> = new Set(['reviewed', 'auto', 'auto_staff', 'rescheduled', 'suspended'])

/** 확인이 필요한 상태인가 — 서버 `person_month` 가 확인 필요 근무로 세는 것과 같다 */
export function needsCheck(state: HrShiftState): boolean {
  return !READY_STATES.has(state)
}

/**
 * 출결 확인 탭에서 지금 검토할 기록인가 — 확인 필요에서 아직 오지 않은 날(예정)을 뺀다. 예정 행은 [검토]가 없고 서버도 막아,
 * 배지 수와 처음 필터에 넣으면 이번 달 남은 날이 모두 할 일처럼 보인다. 급여 판정은 `needsCheck`(서버와 같음)를 쓴다
 */
export function needsReviewNow(state: HrShiftState): boolean {
  return needsCheck(state) && state !== 'future'
}

export function hrStateTone(state: HrShiftState): 'green' | 'amber' | 'red' | 'gray' {
  if (state === 'reviewed' || state === 'auto' || state === 'auto_staff') return 'green'
  if (state === 'rescheduled' || state === 'suspended' || state === 'future') return 'gray'
  if (state === 'stale' || state === 'marked_absent') return 'red'
  return 'amber'
}

export const REVIEW_REASON_MAX = 1000
export const REVIEW_EVIDENCE_MAX = 500

export type ReviewForm = {
  outcome: HrOutcome | null
  /** 'HH:MM'. 근무·조퇴만 쓴다 */
  actualStart: string
  actualEnd: string
  breakMinutes: number | null
  reason: string
  evidenceRef: string
}

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/

function clockMinutes(v: string): number | null {
  if (!CLOCK.test(v)) return null
  return Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5))
}

/** 확인 시간(분) = 종료 − 시작 − 휴게. 시각이 틀렸거나 종료가 시작 이하이거나 휴게가 시간 이상이면 null(서버 `attendance_minutes` 와 같다) */
export function reviewMinutes(f: Pick<ReviewForm, 'actualStart' | 'actualEnd' | 'breakMinutes'>): number | null {
  const start = clockMinutes(f.actualStart)
  const end = clockMinutes(f.actualEnd)
  if (start === null || end === null) return null
  const total = end - start
  const rest = f.breakMinutes
  if (total <= 0 || typeof rest !== 'number' || !Number.isInteger(rest) || rest < 0 || rest >= total) return null
  return total - rest
}

/** ISO 시각 → 서울 'HH:MM'. 없으면 '' */
function seoulClock(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d)
  return parts
}

/**
 * 검토 기본값. 옮김·중단은 시각 없이, 이미 근무·조퇴로 보완한 날은 그 값을, 아니면 본인 QR 시각을 채운다.
 * 휴게는 0 으로 둔다 — QR 은 휴게를 모른다. 본인 출근 시각이 없으면 결과를 고르지 않는다. 확인 안 된 근무를 결근으로
 * 미리 골라 그대로 저장되지 않게 하려는 것이다. 이때 시각은 있는 것(본인 퇴근, 그다음 지금 출결 시각)으로 채운다.
 * 사유·근거는 늘 비워 둔다(새로 적는다).
 */
export function reviewDefault(day: HrDay): ReviewForm {
  const empty = { reason: '', evidenceRef: '' }
  if (day.hrState === 'rescheduled') return { outcome: 'rescheduled', actualStart: '', actualEnd: '', breakMinutes: 0, ...empty }
  if (day.hrState === 'suspended') return { outcome: 'suspended', actualStart: '', actualEnd: '', breakMinutes: 0, ...empty }
  const review = day.latestReview
  // 인정시간만 조정한 행은 실제 시각이 없다 — 빈 시각을 채우지 않고 아래 본인 기록에서 고른다
  if (review?.actualStart && (review.outcome === 'worked' || review.outcome === 'left_early')) {
    return {
      outcome: review.outcome,
      actualStart: review.actualStart.slice(0, 5),
      actualEnd: review.actualEnd?.slice(0, 5) ?? '',
      breakMinutes: review.breakMinutes,
      ...empty,
    }
  }
  const self = day.selfRecord
  if (self?.startedAt) {
    return {
      outcome: 'worked',
      actualStart: seoulClock(self.startedAt),
      actualEnd: seoulClock(self.endedAt),
      breakMinutes: 0,
      ...empty,
    }
  }
  return {
    outcome: null,
    actualStart: seoulClock(day.startedAt),
    actualEnd: seoulClock(self?.endedAt ?? day.endedAt),
    breakMinutes: 0,
    ...empty,
  }
}

/** 서버 검사(`attendance` zod·`attendance_minutes`)와 같은 입력 검사. 문제가 없으면 null */
export function reviewFormError(f: ReviewForm): string | null {
  if (!f.outcome) return '검토 결과를 고르세요.'
  if (f.outcome === 'worked' || f.outcome === 'left_early') {
    if (reviewMinutes(f) === null) {
      return '실제 시작·종료 시각(같은 날, 종료가 시작보다 뒤)과 휴게 시간(분, 근무 시간보다 짧게)을 확인해 주세요.'
    }
  }
  const reason = f.reason.trim()
  if (!reason || reason.length > REVIEW_REASON_MAX) return `보완 사유를 ${REVIEW_REASON_MAX}자 안으로 적어 주세요.`
  const evidence = f.evidenceRef.trim()
  if (!evidence || evidence.length > REVIEW_EVIDENCE_MAX) return `확인 근거(출근부 등)를 ${REVIEW_EVIDENCE_MAX}자 안으로 적어 주세요.`
  return null
}
