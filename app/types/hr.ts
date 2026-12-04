// HR(근무·급여) 어드민 타입 — 앱 함수 `/dbo/hr/*` 응답(서버 RPC `dbo_hr_*`)과 dbo-admin HR 설정 응답

export type HrPermission = 'operator' | 'approver' | 'accountant'

/** `query:access` — 내 HR 권한. 담당(operator)만 근무지가 있다 */
export interface HrAccess {
  institutionId: string
  institutionName: string
  worksiteId: string | null
  worksiteName: string | null
  permission: HrPermission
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

/** 대조할 때 떠 둔 QR 출결. 서버는 이것이 지금 출결과 같아야 급여에 넣는다 */
export interface HrRawAttendance {
  id: string
  status: string
  method: string | null
  startedAt: string | null
  endedAt: string | null
  updatedAt: string
}

export interface HrAttendanceReview {
  id: string
  shift_id: string
  worksite_id: string
  raw_attendance: HrRawAttendance | null
  outcome: HrOutcome
  worked_minutes: number
  break_minutes: number
  reason: string
  evidence_ref: string
  reviewed_by: string
  reviewed_at: string
}

/** `worksite_month.shifts` — 근무와 QR 출퇴근, 가장 나중 대조 */
export interface HrShift {
  id: string
  directoryId: string
  workDate: string
  plannedStart: string | null
  plannedEnd: string | null
  /** scheduled · rescheduled(옮겨진 원래 날) · cancelled */
  state: string
  startedAt: string | null
  endedAt: string | null
  latestReview: HrAttendanceReview | null
}

export type HrBatchStatus = 'draft' | 'submitted' | 'returned' | 'approved' | 'discarded'
export type HrRounding = 'daily' | 'monthly'

/** 근무지 한 달 급여 차수. 정정은 차수(revision)를 올려 새로 만든다 */
export interface HrBatch {
  id: string
  worksite_id: string
  payroll_month: string
  revision: number
  previous_batch_id: string | null
  correction_reason: string | null
  hourly_rate_won: number
  submission_due_date: string
  rounding_scope: HrRounding
  status: HrBatchStatus
  created_by: string
  created_at: string
  evidence_refs: string[] | null
  submitted_by: string | null
  submitted_at: string | null
  decided_by: string | null
  decided_at: string | null
  decision_note: string | null
}

export interface HrPerson {
  id: string
  name: string
}

export interface HrWorksiteMonth {
  /** 차수가 높은 것부터 */
  batches: HrBatch[]
  /** 그 달에 배정이나 근무가 있는 시니어 — 급여 차수는 이 명단과 같아야 제출된다 */
  roster: HrPerson[]
  schedule: HrScheduleRequest[]
  shifts: HrShift[]
}

export interface HrAdjustment {
  kind: 'addition' | 'deduction'
  label: string
  amountWon: number
}

/** 사람별 급여 — `dbo_hr_payroll_entries` 행 + 명세서 게시 여부 */
export interface HrEntry {
  id: string
  batch_id: string
  directory_id: string
  participant_name: string
  attendance_review_ids: string[]
  recognized_minutes: number
  education_minutes: number
  education_hourly_rate_won: number
  base_pay_won: number
  education_pay_won: number
  adjustments: HrAdjustment[]
  gross_won: number
  deduction_won: number
  net_won: number
  subsidy_won: number
  earned_revenue_won: number
  reviewed_by: string
  reviewed_at: string
  statementReady: boolean
}

export interface HrBatchDetail {
  batch: HrBatch
  entries: HrEntry[]
}

export interface HrQueueItem {
  batch: HrBatch
  worksiteName: string
}

/** `finance_month.worksites` — 근무지별 가장 나중 승인본과 지급 */
export interface HrFinanceSite {
  worksite_id: string
  program_id: string
  name: string
  latest_status: HrBatchStatus | null
  batch_id: string | null
  revision: number | null
  paid_on: string | null
  /** 앞 차수가 지급됐는데 이 정정본은 아직 지급 확인 전 */
  requires_payment_review: boolean | null
  participants: number | null
  gross: number | null
  deduction: number | null
  net: number | null
}

export interface HrFinanceMonth {
  worksites: HrFinanceSite[]
  approvedWorksites: number
  participants: number
  grossWon: number
  deductionWon: number
  netWon: number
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
}

export interface HrSetup {
  institutions: HrInstitution[]
  worksites: HrSetupWorksite[]
  access: HrAccessRow[]
  people: HrSetupPerson[]
}
