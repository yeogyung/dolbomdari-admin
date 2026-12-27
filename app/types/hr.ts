// HR(근무·급여) 어드민 타입 — 앱 함수 `/dbo/hr/*` 응답(서버 RPC `dbo_hr_*`)과 dbo-admin HR 설정 응답

export type HrPermission = 'operator' | 'payroll_manager'

/** `query:access` — 내 HR 권한. 근무지 담당(operator)만 근무지가 있고 급여 관리자(payroll_manager)는 기관 전체다 */
export interface HrAccess {
  institutionId: string
  institutionName: string
  worksiteId: string | null
  worksiteName: string | null
  permission: HrPermission
}

/** `query:pending_changes` — 내가 처리할 수 있는 기다리는 휴가 신청 수. 근무지·쉬는 날의 달(`YYYY-MM`)마다 한 줄 */
export interface HrPendingChange {
  worksiteId: string
  worksiteName: string
  month: string
  count: number
}

export type HrRequestStatus = 'pending' | 'approved' | 'returned' | 'cancelled'

/** 근무일 변경(시니어 신청)·출근 중단(담당 기록) — `dbo_hr_schedule_requests` 행 그대로 */
export interface HrScheduleRequest {
  id: string
  worksite_id: string
  directory_id: string
  shift_id: string | null
  replacement_shift_id: string | null
  kind: 'change' | 'suspension'
  start_date: string
  end_date: string
  /** 근무일 변경의 대신 활동할 날 */
  requested_date: string | null
  reason: string
  evidence_ref: string | null
  status: HrRequestStatus
  requested_by: string
  requested_at: string
  decided_by: string | null
  decided_at: string | null
  decision_note: string | null
  cancelled_by: string | null
  cancelled_at: string | null
  cancellation_reason: string | null
}

export type HrOutcome = 'worked' | 'left_early' | 'absent' | 'rescheduled' | 'suspended'

/**
 * 근무 한 건의 출결 확인 상태(`dbo_hr_internal.shift_states`).
 * 바로 쓰는 상태 5개(reviewed·auto·auto_staff·rescheduled·suspended)와 확인이 필요한 상태 12개
 */
export type HrShiftState =
  | 'reviewed'
  | 'auto'
  | 'auto_staff'
  | 'rescheduled'
  | 'suspended'
  | 'no_record'
  | 'start_missing'
  | 'end_missing'
  | 'auto_ended'
  | 'no_memo'
  | 'overnight'
  | 'multiple'
  | 'marked_absent'
  | 'stale'
  /** 배정 끝보다 30분 이상 이른 퇴근(서버 2026-12-27) */
  | 'early_leave'
  /** 배정 시간과 겹치지 않는 기록(서버 2026-12-27) */
  | 'off_schedule'
  | 'future'

/** 가장 나중 대조(`attendance_days.latestReview`) — 시각은 'HH:MM:SS' */
export interface HrDayReview {
  id: string
  outcome: HrOutcome
  actualStart: string | null
  actualEnd: string | null
  breakMinutes: number
  workedMinutes: number
  /** 인정시간을 30분 단위로 조정한 행의 조정 전 분. 시각으로 보완한 행은 null, 옛 서버면 없다 */
  adjustedFromMinutes?: number | null
  reason: string
  evidenceRef: string
  reviewedBy: string
  reviewedAt: string
}

/** `worksite_month.shifts`·`payroll_person.days` 한 줄 — 취소된 근무는 없다 */
export interface HrDay {
  id: string
  directoryId: string
  workDate: string
  plannedStart: string | null
  plannedEnd: string | null
  /** 근무 행 상태 — scheduled · rescheduled(옮겨진 원래 날) */
  state: string
  /** 출결 원본 상태. 출결 행이 없으면 null */
  status: 'present' | 'late' | 'absent' | 'excused' | null
  startedAt: string | null
  endedAt: string | null
  method: string | null
  memo: string | null
  autoEnded: boolean | null
  /** 출결 확인 상태 */
  hrState: HrShiftState
  /** 인정 분. 확인이 필요하면 null */
  minutes: number | null
  /** 예정 근무시간 − 무급 휴게(분). 2026-12-01 앞 근무는 null, 옛 서버면 없다 */
  plannedMinutes?: number | null
  /** 본인 QR 원본 기록(담당이 고치기 전 첫 기록) */
  selfRecord: { startedAt: string | null; endedAt: string | null } | null
  latestReview: HrDayReview | null
}

export interface HrPerson {
  id: string
  name: string
  /** 전화번호 뒤 4자리 — 동명이인 구분(HR QA 2026-12-14 52행). 번호가 없거나 옛 서버면 없다 */
  phoneTail?: string | null
}

export interface HrWorksiteMonth {
  /** 그 달에 배정이나 근무가 있는 시니어 */
  roster: HrPerson[]
  schedule: HrScheduleRequest[]
  shifts: HrDay[]
}

/** `rates` 의 이력 한 줄 */
export interface HrRate {
  id: string
  hourlyRateWon: number
  reason: string
  setBy: string
  /** 저장한 사람 이름(HR QA 2026-12-14 8행). 프로필이 없거나 옛 서버면 없다 */
  setByName?: string | null
  setAt: string
}

/** `rates` — 켜진 HR 근무지마다 그 달 현재 시급(맨 앞 이력)과 이력(최신순) */
export interface HrRateSite {
  worksiteId: string
  worksiteName: string
  current: HrRate | null
  history: HrRate[]
}

/** `set_rate` 결과 — 표 행 그대로 */
export interface HrRateRecord {
  id: string
  seq: number
  worksite_id: string
  payroll_month: string
  hourly_rate_won: number
  reason: string
  set_by: string
  set_at: string
}

export interface HrPayItem {
  id: string
  kind: 'addition' | 'deduction'
  label: string
  amountWon: number
  reason: string
  createdAt: string
}

/** 뺀 항목 — 뺀 사람·때가 붙는다 */
export interface HrRemovedItem extends HrPayItem {
  removedBy: string
  removedAt: string
}

export type HrPayState =
  | 'multi_worksite'
  | 'rate_missing'
  | 'attendance_needed'
  | 'items_needed'
  | 'ready'
  | 'confirmed'
  | 'changed_after_confirm'

/** `dbo_hr_internal.person_month` — 한 사람·근무지·달의 급여 준비 상태와 계산 값 */
export interface HrPersonMonth {
  state: HrPayState
  /** 확인이 필요한 근무가 있거나 근무가 하나도 없으면 null */
  recognizedMinutes: number | null
  checkCount: number
  rate: { id: string; hourlyRateWon: number } | null
  items: HrPayItem[]
  noItems: boolean
  /** 인정 분·시급이 없거나 여러 현장이면 null */
  basePayWon: number | null
  additionWon: number
  deductionWon: number
  grossWon: number | null
  netWon: number | null
  otherWorksite: boolean
  pendingSchedule: boolean
  /** 가장 나중 확정본 */
  confirmation: { id: string; revision: number; netWon: number; payDate: string; confirmedAt: string } | null
}

/** `payroll_month` 한 줄 */
export type HrPayrollRow = HrPersonMonth & { directoryId: string; name: string }

/** `payroll_person` 확정 이력 한 판 — 표 행(snake_case, 명세서 경로 제외)에 확정자 이름이 붙는다 */
export interface HrConfirmation {
  id: string
  worksite_id: string
  directory_id: string
  payroll_month: string
  revision: number
  previous_id: string | null
  correction_reason: string | null
  participant_name: string
  rate_id: string | null
  hourly_rate_won: number
  days: unknown
  recognized_minutes: number
  base_pay_won: number
  items: unknown
  no_items: boolean
  addition_won: number
  deduction_won: number
  gross_won: number
  net_won: number
  pay_date: string
  confirmed_by: string
  confirmed_at: string
  confirmed_by_name: string | null
}

export type HrPayrollPerson = HrPayrollRow & {
  days: HrDay[]
  removedItems: HrRemovedItem[]
  confirmations: HrConfirmation[]
}

// ── HR 설정(dbo-admin `/hr/setup`, master 전용)

export interface HrInstitution {
  id: string
  name: string
  created_at: string
}

export interface HrSetupWorksite {
  worksite_id: string
  institution_id: string
  program_id: string
  enabled: boolean
  worksite_name: string | null
  worksite_status: string | null
  /** 근무지에 적힌 사업. HR 사업과 다르면 그 근무지의 HR 처리가 모두 막힌다 */
  worksite_program_id: string | null
  program_name: string | null
  program_status: string | null
}

export interface HrAccessRow {
  id: string
  institution_id: string
  profile_id: string
  worksite_id: string | null
  permission: HrPermission
}

/** 권한을 줄 수 있는 사람(master·manager·worksite 프로필) */
export interface HrSetupPerson {
  profile_id: string
  directory_id: string
  name: string
  role: 'master' | 'manager' | 'worksite'
  /** 수요처 계정의 근무지 — 수요처는 이 근무지만 담당한다 */
  worksite_id: string | null
  /** false 면 권한이 있어도 HR 처리가 막힌다(명부 종료·역할 불일치) */
  active: boolean
  /** 전화번호 뒤 4자리 — 이름이 같은 계정 구분(HR QA 2026-12-14 49행). 번호가 없거나 옛 서버면 없다 */
  phone_tail?: string | null
}

export interface HrSetup {
  institutions: HrInstitution[]
  worksites: HrSetupWorksite[]
  access: HrAccessRow[]
  people: HrSetupPerson[]
}
