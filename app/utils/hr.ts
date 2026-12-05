// HR 어드민 공용 유틸 — 오류 문구, 금액·시간·날짜 표기, 권한으로 고를 근무지·기관, 신청·차수 상태 표기
import type {
  HrAccess,
  HrBatch,
  HrBatchStatus,
  HrPermission,
  HrRequestStatus,
  HrScheduleRequest,
} from '~/types/hr'
import { NotSentError } from './managerKnowledge'

/** 서버 HR 함수가 내는 오류 코드(`hr_*`)의 뜻. 서버 RPC 의 raise 문구와 같은 이름이다 */
export const HR_ERROR_TEXT: Record<string, string> = {
  hr_forbidden: '이 근무지(기관)의 HR 권한이 없습니다. HR 설정에서 권한을 확인해 주세요.',
  hr_conflict: '같은 기록이 이미 있습니다. 새로고침한 뒤 다시 확인해 주세요.',
  hr_invalid_data: '입력값이 서버 조건에 맞지 않습니다. 새로고침한 뒤 다시 시도해 주세요.',
  hr_invalid_action: '서버가 모르는 처리입니다. 서버 배포 상태를 확인해 주세요.',
  hr_invalid_schedule_transition: '이미 처리된 신청입니다. 새로고침해 주세요.',
  hr_replacement_date_unavailable:
    '대신 활동할 날에 이미 근무가 있거나 배정 요일·기간과 겹쳐 승인할 수 없습니다. 보완 안내로 돌려보내 주세요.',
  hr_replacement_already_recorded: '대신 활동한 날에 이미 출결이나 대조 기록이 있어 취소할 수 없습니다.',
  hr_invalid_suspension: '출근 중단 기간은 14일 이내여야 하고, 그 기간에 이 근무지 명단에 있는 분이어야 합니다.',
  hr_future_attendance: '아직 오지 않은 날은 대조할 수 없습니다.',
  hr_missing_schedule_approval: '「옮김」·「출근 중단」으로 대조하려면 승인된 근무일 변경이나 출근 중단 기록이 있어야 합니다.',
  hr_batch_already_open_or_missing_reason: '작성 중이거나 승인 대기인 차수가 있거나, 정정 차수인데 정정 사유가 없습니다.',
  hr_entry_not_editable: '작성 중인 차수가 아니거나 이 달 명단과 맞지 않는 분입니다.',
  hr_unreviewed_attendance:
    '이 분의 출결 대조가 끝나지 않았거나 대조한 뒤 출결이 바뀌었습니다. 출결 상태만 바뀐 근무는 화면에 「대조함」으로 보일 수 있으니, 출결 대조 탭에서 이 분의 근무를 「다시 대조」해 주세요.',
  hr_unconfirmed_amount: '교육 시간·교육 시급·조정 항목을 확인해 주세요. 교육 시간이 있으면 교육 시급도 있어야 합니다.',
  hr_invalid_adjustment: '조정 항목의 이름(100자 이내)과 금액을 확인해 주세요.',
  hr_batch_not_editable: '작성 중인 차수만 버릴 수 있습니다.',
  hr_batch_not_submittable: '작성 중인 차수만 제출할 수 있고, 증빙이 하나 이상 있어야 합니다.',
  hr_multiple_worksites_require_review:
    '같은 달 다른 근무지 급여에 이미 들어간 분이 있습니다. 두 근무지 담당과 확인해 주세요.',
  hr_unresolved_schedule: '이 달에 처리하지 않은 근무일 변경 신청이 있습니다. 근무일 변경 탭에서 먼저 처리해 주세요.',
  hr_incomplete_roster: '이 달 명단의 모든 분을 검토해야 합니다. 빠진 분이나 명단에 없는 분을 확인해 주세요.',
  hr_stale_attendance_review: '검토한 뒤 출결 대조가 바뀐 분이 있습니다. 그분을 다시 검토해 주세요.',
  hr_batch_not_decidable: '승인 대기인 차수만 승인·반려할 수 있고, 제출한 본인은 처리할 수 없습니다.',
  hr_batch_not_current: '가장 나중 승인본이 아닙니다. 새로고침해 주세요.',
  hr_invalid_payment_date: '지급일은 급여 달 1일부터 오늘 사이여야 합니다.',
  hr_payment_requires_correction: '이미 다른 날로 지급 확인했습니다. 바꾸려면 정정 차수가 필요합니다.',
  hr_payment_unconfirmed: '지급 확인을 먼저 해 주세요.',
  hr_statement_already_published: '이미 게시된 명세서입니다.',
  hr_statement_missing: '올린 명세서 파일을 찾지 못했습니다. 다시 올려 주세요.',
}

function statusOf(e: any): number | undefined {
  return e?.status ?? e?.statusCode
}

/** HR 처리 실패를 사람이 읽는 문구로. 서버 코드가 있으면 그 뜻을, 없으면 상태로 고른다 */
export function hrErrorMessage(e: any, fallback = '처리하지 못했습니다.'): string {
  if (e instanceof NotSentError) return e.message
  const code: string | undefined = e?.data?.error
  if (code && HR_ERROR_TEXT[code]) return HR_ERROR_TEXT[code]!
  const status = statusOf(e)
  if (status === 401) return '로그인이 만료되었습니다. 다시 로그인해 주세요.'
  if (status === 404) return '서버에 이 HR 기능이 없습니다. 서버 배포 상태를 확인해 주세요.'
  if (status === 403) return HR_ERROR_TEXT.hr_forbidden!
  return `${fallback}${code ? ` (${code})` : ''} 잠시 뒤 다시 시도해 주세요.`
}

/**
 * 화면의 catch 블록이 쓴다 — 원래 오류를 콘솔에 남기고 사람이 읽는 문구를 준다. 문구는 대체 문구로 떨어질 수 있어
 * (`internal`·네트워크 오류) 원인을 콘솔에라도 남겨야 재현 없이 볼 수 있다
 */
export function hrFail(label: string, e: unknown, fallback?: string): string {
  console.error(`[hr] ${label}`, e)
  return hrErrorMessage(e, fallback)
}

/**
 * 명세서 파일을 저장소에 넣다가 난 오류. 저장소 오류의 상태(403 서명 만료·404·413)는 HR 서버 오류가 아니라
 * `hrErrorMessage` 로 풀면 「HR 권한 없음」처럼 엉뚱하게 읽힌다
 */
export function statementStorageMessage(e: unknown): string {
  const err = e as { message?: string; statusCode?: string | number }
  const status = String(err?.statusCode ?? '')
  if (status === '413') return '파일이 너무 큽니다. 5MB 이하 PDF 로 올려 주세요.'
  if (status === '400' || status === '415') return 'PDF 파일만 올릴 수 있습니다.'
  return `파일을 저장소에 올리지 못했습니다${err?.message ? ` (${err.message})` : ''}. 다시 골라 올려 주세요.`
}

/** HR 설정(dbo-admin) 오류 코드의 뜻 */
export const HR_SETUP_ERROR_TEXT: Record<string, string> = {
  in_use: '권한이나 기록이 걸려 있어 지울 수 없습니다.',
  already_hr_worksite: '이미 HR 근무지입니다.',
  program_mismatch: '근무지에 적힌 사업과 다른 사업입니다. 근무지의 사업을 고르세요.',
  worksite_ended: '종료된 근무지입니다.',
  program_ended: '종료된 사업입니다.',
  person_inactive: '종료됐거나 명부 역할이 맞지 않는 계정입니다.',
  role_not_allowed: '승인·회계 권한은 운영관리자(master) 계정에만 줄 수 있습니다.',
  worksite_mismatch: '수요처 계정은 자기 근무지만 담당할 수 있습니다.',
  worksite_not_in_institution: '그 기관의 HR 근무지가 아닙니다.',
  institution_not_found: '기관을 찾지 못했습니다. 새로고침해 주세요.',
  worksite_not_found: '근무지를 찾지 못했습니다. 새로고침해 주세요.',
  program_not_found: '사업을 찾지 못했습니다. 새로고침해 주세요.',
  person_not_found: '계정을 찾지 못했습니다. 새로고침해 주세요.',
}

export function hrSetupErrorMessage(e: any, fallback = '저장하지 못했습니다.'): string {
  const code: string | undefined = e?.data?.error
  if (code && HR_SETUP_ERROR_TEXT[code]) return HR_SETUP_ERROR_TEXT[code]!
  const status = statusOf(e)
  if (status === 401) return '로그인이 만료되었습니다. 다시 로그인해 주세요.'
  if (status === 403) return '운영관리자(master)만 HR 설정을 바꿀 수 있습니다.'
  if (status === 404) return '대상을 찾지 못했습니다. 새로고침해 주세요.'
  if (status === 400) return '입력값을 확인해 주세요.'
  return `${fallback}${code ? ` (${code})` : ''} 잠시 뒤 다시 시도해 주세요.`
}

/** 설정 API 가 아직 배포되지 않은 서버(경로 없음 404) */
export function hrSetupUnsupported(e: any): boolean {
  return statusOf(e) === 404 && (e?.data?.error ?? 'not_found') === 'not_found'
}

// ── 표기

/** 1234000 → 「1,234,000원」 */
export function won(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—'
  return `${n.toLocaleString('ko-KR')}원`
}

/** 분 → 「12시간 30분」. 0 은 「0분」 */
export function minutesText(m: number | null | undefined): string {
  if (m === null || m === undefined) return '—'
  const h = Math.floor(m / 60)
  const rest = m % 60
  if (h === 0) return `${rest}분`
  return rest === 0 ? `${h}시간` : `${h}시간 ${rest}분`
}

const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토']

/** 'YYYY-MM-DD' → 「11/3(월)」 */
export function dayLabel(date: string | null | undefined): string {
  if (!date) return '—'
  const [y, m, d] = date.split('-').map(Number)
  if (!y || !m || !d) return date
  const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return `${m}/${d}(${WEEKDAY[w]})`
}

/** 시각(ISO) → 서울 날짜 'YYYY-MM-DD'. 없으면 '' */
export function seoulDateOf(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(d)
}

/** 'YYYY-MM' 이나 'YYYY-MM-01' → 「2026년 11월」 */
export function monthLabel(month: string): string {
  return `${Number(month.slice(0, 4))}년 ${Number(month.slice(5, 7))}월`
}

/** 'YYYY-MM' → 서버가 받는 달 첫날 'YYYY-MM-01' */
export function payrollMonth(month: string): string {
  return `${month.slice(0, 7)}-01`
}

/** 달의 마지막 날 'YYYY-MM-DD' */
export function monthEnd(month: string): string {
  const y = Number(month.slice(0, 4))
  const m = Number(month.slice(5, 7))
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return `${month.slice(0, 7)}-${String(last).padStart(2, '0')}`
}

/**
 * HR 화면의 달 — 다음 달부터 지난 10달까지 12개, 값은 'YYYY-MM'. 시니어가 4주 앞까지 휴가를 신청하므로 다음 달이 있어야
 * 그 신청을 처리할 수 있다
 */
export function hrMonths(today: string): { label: string; value: string }[] {
  let y = Number(today.slice(0, 4))
  let m = Number(today.slice(5, 7)) + 1
  if (m === 13) {
    m = 1
    y++
  }
  const out: { label: string; value: string }[] = []
  for (let i = 0; i < 12; i++) {
    out.push({ label: `${y}년 ${m}월`, value: `${y}-${String(m).padStart(2, '0')}` })
    m--
    if (m === 0) {
      m = 12
      y--
    }
  }
  return out
}

// ── 권한으로 고를 것

export type Choice = { label: string; value: string }

/**
 * 담당 권한이 있는 근무지. 기관이 둘 이상이면 이름에 기관을 붙인다(같은 이름의 근무지를 가른다).
 * 서버(`access`)가 기관·근무지 이름순으로 준다
 */
export function operatorSites(access: HrAccess[]): (Choice & { institutionId: string })[] {
  const ops = access.filter((a) => a.permission === 'operator' && a.worksiteId)
  const institutions = new Set(ops.map((a) => a.institutionId))
  const seen = new Set<string>()
  const out: (Choice & { institutionId: string })[] = []
  for (const a of ops) {
    if (seen.has(a.worksiteId!)) continue
    seen.add(a.worksiteId!)
    const name = a.worksiteName ?? '이름 없는 근무지'
    out.push({
      value: a.worksiteId!,
      label: institutions.size > 1 ? `${name} · ${a.institutionName}` : name,
      institutionId: a.institutionId,
    })
  }
  return out
}

/** 이 권한(승인·회계)이 있는 기관 */
export function institutionsWith(access: HrAccess[], permission: HrPermission): Choice[] {
  const seen = new Set<string>()
  const out: Choice[] = []
  for (const a of access) {
    if (a.permission !== permission || seen.has(a.institutionId)) continue
    seen.add(a.institutionId)
    out.push({ value: a.institutionId, label: a.institutionName })
  }
  return out
}

// ── 근무일 변경·출근 중단

export const HR_REQUEST_STATUS_LABELS: Record<HrRequestStatus, string> = {
  pending: '기다림',
  approved: '승인',
  returned: '보완 안내',
  cancelled: '취소',
}

export function hrRequestStatusTone(status: HrRequestStatus): 'green' | 'amber' | 'blue' | 'gray' {
  if (status === 'pending') return 'amber'
  if (status === 'approved') return 'green'
  if (status === 'returned') return 'blue'
  return 'gray'
}

/** 「11/3(월) → 11/5(수)」 · 「11/3(월) ~ 11/7(금)」 */
export function scheduleLine(r: HrScheduleRequest): string {
  if (r.kind === 'change') return `${dayLabel(r.start_date)} → ${dayLabel(r.requested_date)}`
  return r.start_date === r.end_date ? dayLabel(r.start_date) : `${dayLabel(r.start_date)} ~ ${dayLabel(r.end_date)}`
}

/** 시니어가 스스로 거둔 신청인가 — 서버는 거둔 사람을 `cancelled_by` 에 남긴다 */
export function withdrawnBySenior(r: HrScheduleRequest): boolean {
  return r.status === 'cancelled' && r.kind === 'change' && r.cancelled_by === r.requested_by
}

/** 이 행에서 할 수 있는 처리. 서버 전이 조건과 같다(기다리는 변경만 승인·보완 안내, 기다림·승인은 취소) */
export function scheduleActions(r: HrScheduleRequest): ('approve' | 'return' | 'cancel')[] {
  if (r.status === 'pending' && r.kind === 'change') return ['approve', 'return', 'cancel']
  if (r.status === 'pending' || r.status === 'approved') return ['cancel']
  return []
}

// ── 급여 차수

export const BATCH_STATUS_LABELS: Record<HrBatchStatus, string> = {
  draft: '작성 중',
  submitted: '승인 대기',
  returned: '반려',
  approved: '승인',
  discarded: '버림',
}

export function batchStatusTone(status: HrBatchStatus | null | undefined): 'green' | 'amber' | 'blue' | 'red' | 'gray' {
  if (status === 'approved') return 'green'
  if (status === 'submitted') return 'amber'
  if (status === 'draft') return 'blue'
  if (status === 'returned') return 'red'
  return 'gray'
}

/** 「2차(정정)」처럼 차수 표기 */
export function revisionLabel(b: Pick<HrBatch, 'revision'>): string {
  return b.revision === 1 ? '1차' : `${b.revision}차(정정)`
}
