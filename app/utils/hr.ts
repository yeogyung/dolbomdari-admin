// HR 어드민 공용 유틸 — 오류 문구, 금액·시간·날짜 표기, 권한으로 고를 근무지·기관, 신청 상태 표기
import type { HrAccess, HrPendingChange, HrPermission, HrRequestStatus, HrScheduleRequest } from '~/types/hr'
import { NotSentError } from './managerKnowledge'

/** 서버 HR 함수가 내는 오류 코드(`hr_*`)의 뜻. 서버 RPC 의 raise 문구와 같은 이름이다 */
export const HR_ERROR_TEXT: Record<string, string> = {
  hr_forbidden: '이 근무지(기관)의 HR 권한이 없습니다. HR 설정에서 권한을 확인해 주세요.',
  hr_conflict: '같은 기록이 이미 있습니다. 새로고침한 뒤 다시 확인해 주세요.',
  hr_invalid_data: '입력값이 서버 조건에 맞지 않습니다. 새로고침한 뒤 다시 시도해 주세요.',
  hr_invalid_action: '서버가 모르는 처리입니다. 서버 배포 상태를 확인해 주세요.',
  hr_invalid_schedule_transition: '이미 처리된 신청입니다. 새로고침해 주세요.',
  hr_replacement_date_unavailable:
    '승인할 수 없는 날입니다. 원래 날이나 대신 날이 이미 지났거나, 원래 근무가 이미 처리됐거나 출결이 있거나, 대신 날이 명단 기간 밖이거나 근무지 휴무일이거나 다른 근무·배정이 있습니다. 보완 안내로 돌려보내 주세요.',
  hr_replacement_already_recorded: '대신 활동한 날에 이미 출결이나 검토 기록이 있어 취소할 수 없습니다.',
  hr_invalid_suspension: '출근 중단 기간은 14일 이내여야 하고, 그 기간에 이 근무지 명단에 있는 분이어야 합니다.',
  hr_active_suspension: '이 기간과 겹치는 출근 중단 기록이 이미 있습니다. 창을 닫고 목록에서 기존 기록을 확인해 주세요.',
  hr_invalid_schedule_request: '신청 내용이 맞지 않습니다. 새로고침한 뒤 다시 확인해 주세요.',
  hr_not_found: '대상을 찾지 못했습니다. 새로고침해 주세요.',
  hr_invalid_attendance_time: '시작·종료 시각(같은 날)과 휴게 시간을 확인해 주세요. 휴게는 근무 시간보다 짧아야 합니다.',
  hr_minutes_changed: '그사이 인정시간이 바뀌었습니다. 새로 불러온 시간을 확인하고 다시 저장해 주세요.',
  hr_adjust_unavailable: '출근과 퇴근이 모두 기록된 근무만 인정시간을 조정할 수 있습니다. 출퇴근 시각부터 확인해 주세요.',
  hr_invalid_adjustment: '인정시간은 30분 단위로, 0분보다 길고 24시간을 넘지 않게 조정해 주세요.',
  hr_attendance_overlap: '같은 날 다른 근무와 시간이 겹칩니다. 시각을 확인해 주세요.',
  hr_future_attendance: '아직 오지 않은 날은 검토할 수 없습니다.',
  hr_missing_schedule_approval: '「옮김」·「출근 중단」으로 검토하려면 승인된 근무일 변경이나 출근 중단 기록이 있어야 합니다.',
  hr_month_confirmed:
    '이미 급여를 확정한 달이라 근무지 담당은 출결·근무일 변경·출근 중단을 처리할 수 없습니다. 급여 관리자에게 요청해 주세요.',
  hr_not_on_roster: '이 달 명단에 없는 분입니다.',
  hr_day_exists: '그 날에 이미 근무가 있습니다. 출결 확인에서 검토해 주세요.',
  hr_multiple_worksites: '같은 달 다른 현장에도 기록이 있어 기관에서 따로 정산해야 합니다.',
  hr_stale_rate: '다른 사람이 시급을 먼저 바꿨습니다. 새로고침해 최신 값을 확인해 주세요.',
  hr_stale_payroll: '화면을 연 뒤 근무·시급·항목이 바뀌었습니다. 새로고침해 다시 확인해 주세요.',
  hr_invalid_item: '항목 이름(100자 이내)·금액(1원 이상 정수)·사유(500자 이내)를 확인해 주세요.',
  hr_item_conflict: '같은 항목 번호로 다른 내용이 이미 있습니다. 새로고침한 뒤 다시 넣어 주세요.',
  hr_items_exist: '지급·공제 항목이 있어 「추가 지급·공제 없음」을 확인할 수 없습니다.',
  hr_not_ready: '확정할 수 있는 상태가 아닙니다. 새로고침해 상태를 확인해 주세요.',
  hr_month_not_closed: '그 달이 끝난 뒤(다음 달 1일부터) 확정할 수 있습니다. 남은 근무가 아직 반영되지 않았습니다.',
  hr_already_confirmed: '바뀐 것이 없어 이미 확정된 급여입니다.',
  hr_invalid_statement: '명세서 파일이 이 분·이 달의 것이 아닙니다. 파일을 다시 올려 주세요.',
  hr_statement_missing: '올린 명세서 파일을 찾지 못했습니다. 다시 올려 주세요.',
  hr_missing_correction_reason: '확정본을 교체하려면 사유가 필요합니다.',
  hr_invalid_amount: '금액이 허용 범위를 벗어났습니다. 실수령액은 0원 이상이어야 합니다.',
  hr_invalid_pay_date: '지급일은 급여 달 1일 이후여야 합니다.',
  hr_record_immutable: '확정된 기록은 고칠 수 없습니다.',
  storage_unavailable: '명세서 저장소에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
  // 서버 앱 함수 공통 인증(`apps/dbo/api/app.ts`)이 명부가 종료된 계정에 403 으로 낸다
  inactive: '이용이 끝난 계정입니다. 운영관리자에게 문의해 주세요.',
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
  name_taken: '같은 이름의 기관이 이미 있습니다. 다른 이름으로 입력해 주세요.',
  already_hr_worksite: '이미 HR 근무지입니다.',
  program_mismatch: '근무지에 적힌 사업과 다른 사업입니다. 근무지의 사업을 고르세요.',
  worksite_ended: '종료된 근무지입니다.',
  program_ended: '종료된 사업입니다.',
  person_inactive: '종료됐거나 명부 역할이 맞지 않는 계정입니다.',
  role_not_allowed: '급여 관리자 권한은 담당자·운영관리자 계정에만 줄 수 있습니다.',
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

/**
 * 금액 글자 → 정수. 숫자만(`20000`)이나 세 자리 쉼표(`20,000`)만 받는다. `Number()` 에 그대로 넘기면
 * `0x2710`·`1e4` 가 금액으로 통과하고 사람이 흔히 쓰는 쉼표는 막힌다. `10,32` 처럼 자리가 어긋난 쉼표도 막는다
 */
export function parseWonText(v: unknown): number | null {
  const raw = String(v ?? '').trim()
  return /^(\d+|\d{1,3}(,\d{3})+)$/.test(raw) ? Number(raw.replaceAll(',', '')) : null
}

/** 월 시급 입력(숫자 칸은 number 로 올 수 있다) → 1~10,000,000 정수. 비었거나 소수·범위 밖이면 null */
export function parseRateWon(v: unknown): number | null {
  const n = parseWonText(v)
  return n !== null && n >= 1 && n <= 10_000_000 ? n : null
}

/**
 * 해마다 고시되는 최저임금(시간급, 원). 새해 금액은 전해 8월에 고용노동부가 고시한다 — 고시되면 한 줄을 더한다.
 * 2027년은 2026-08-05 고시
 */
const MIN_HOURLY_WAGE: Record<string, number> = { 2026: 10_320, 2027: 10_700 }

/**
 * 시급이 급여월이 든 해의 최저임금보다 낮으면 그 금액을 알리는 문구, 아니면 null. 금액을 모르는 해도 null 이다.
 * 저장을 막지는 않는다 — 시급은 기관 확인값이고 법 적용은 자동으로 판정하지 않는다(기획서). 오타를 저장 전에 한 번 더 보게 할 뿐이다
 */
export function minWageNote(hourlyRateWon: number, month: string): string | null {
  const year = month.slice(0, 4)
  const min = MIN_HOURLY_WAGE[year]
  return min !== undefined && hourlyRateWon < min ? `${year}년 최저임금은 시간당 ${won(min)}입니다.` : null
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

/** 주소의 달(`?month=YYYY-MM`)이 고를 수 있는 달이면 그것, 아니면 기본 달 — 다른 화면에서 그 달을 들고 들어올 때 쓴다 */
export function monthFromQuery(months: { value: string }[], wanted: unknown, fallback: string): string {
  return typeof wanted === 'string' && months.some((m) => m.value === wanted) ? wanted : fallback
}

/**
 * 열 현장 — 원하는 현장(보던 곳, 없으면 주소로 들어온 곳)이 목록에 있으면 그것. 목록 일부를 못 읽었는데(`partial`) 없으면
 * 못 읽은 쪽에 있을 수 있어 다른 현장을 열지 않고 null 을 준다(화면이 그렇다고 알린다). 그 밖에는 첫 현장, 목록이 비면 ''
 */
export function pickSite(sites: { value: string }[], wanted: string, partial: boolean): string | null {
  if (wanted && sites.some((s) => s.value === wanted)) return wanted
  if (wanted && partial) return null
  return sites[0]?.value ?? ''
}

/** 기다리는 휴가 신청 수의 합 — 메뉴·탭 배지. 아직 모르면(못 읽음·옛 서버) null */
export function pendingChangeCount(items: HrPendingChange[] | null): number | null {
  return items && items.reduce((sum, i) => sum + i.count, 0)
}

// ── 기획서 위치로 옮긴 HR 일(2026-12-06) — 받는 화면이 같은 이름의 `useListQuery` 칸으로 읽는다

/** 출결 확인 — 출퇴근 기록의 「출결 확인」 탭(기획서 「기존 출결 메뉴에서 현장·날짜 선택」) */
export function hrAttendanceLink(worksiteId: string, month: string) {
  return { path: '/senior/attendance', query: { tab: 'hr', hrWorksite: worksiteId, hrMonth: month } }
}

/** 근무일 변경 — 근무표의 「근무일 변경」 탭 */
export function hrScheduleLink(worksiteId: string, month: string) {
  return { path: '/senior/roster', query: { tab: 'schedule', hrWorksite: worksiteId, hrMonth: month } }
}

/**
 * 사람 이름 + 전화번호 뒤 4자리(HR QA 2026-12-14 49·52행) — 이름이 같은 사람을 가른다. 서버가 번호 전체 대신 뒤 4자리만 준다.
 * 번호가 없거나 옛 서버라 칸이 없으면 이름만
 */
export function withPhoneTail(name: string, tail: string | null | undefined): string {
  return tail ? `${name} (${tail})` : name
}

/** 현장별 월 시급 — 그 근무지 상세의 월 시급 카드, 그 달로(기획서 「기존 현장 관리에서 현장을 선택한 뒤 월 시급 영역으로 진입」) */
export function hrRateLink(worksiteId: string, month: string) {
  return { path: `/senior/worksites/${worksiteId}`, query: { rateMonth: month } }
}

/**
 * 근무지 상세의 월 시급 카드. `canEdit` 은 이 기관의 급여 관리자인지(`useHrManagerSites` 에 이 근무지가 있다),
 * `hrSite` 는 HR 설정의 그 근무지 행 — HR 근무지가 아니면 null, 모르면(담당자 · HR 설정 못 읽음) undefined.
 * `loadFailed` 는 HR 권한이나 급여 관리 현장을 못 읽었는가 — 그때는 권한 없음이라 단정하지 않고 다시 읽게 한다.
 * 꺼짐이 먼저다. 켜야 급여 관리자도 고친다
 */
export type RateArea = 'edit' | 'disabled' | 'failed' | 'forbidden' | 'none'
export function worksiteRateArea(
  canEdit: boolean,
  hrSite: { enabled: boolean } | null | undefined,
  loadFailed: boolean,
): RateArea {
  if (canEdit) return 'edit'
  if (hrSite === null) return 'none'
  if (hrSite && !hrSite.enabled) return 'disabled'
  if (loadFailed) return 'failed'
  return hrSite ? 'forbidden' : 'none'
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

/** 이 권한(급여 관리자 등)이 있는 기관 */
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

/**
 * 보완 안내 창의 「어르신이 고를 수 있는 날」(서버 `replacement_dates`, 오늘부터 30일). 담당이 앱에서 고를 수 없는 날을
 * 안내하지 않게 한다(HR QA 2026-12-14 72행). 모르면(못 읽음·옛 서버) null
 */
export function replacementDaysText(dates: string[] | null): string | null {
  if (!dates) return null
  return dates.length ? dates.map(dayLabel).join(' · ') : '앞으로 30일 안에 고를 수 있는 날이 없습니다.'
}

/** 이 행에서 할 수 있는 처리. 서버 전이 조건과 같다(기다리는 변경만 승인·보완 안내, 기다림·승인은 취소) */
export function scheduleActions(r: HrScheduleRequest): ('approve' | 'return' | 'cancel')[] {
  if (r.status === 'pending' && r.kind === 'change') return ['approve', 'return', 'cancel']
  if (r.status === 'pending' || r.status === 'approved') return ['cancel']
  return []
}
