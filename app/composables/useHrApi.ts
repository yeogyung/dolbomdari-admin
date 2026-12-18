// HR 처리 API(앱 함수 `/dbo/hr/*`) 호출 — 근무지 담당·급여 관리자 화면이 쓴다. 권한은 서버가 `dbo_hr_access` 로 판정한다
import type {
  HrAccess,
  HrOutcome,
  HrPendingChange,
  HrPayrollPerson,
  HrPayrollRow,
  HrRateRecord,
  HrRateSite,
  HrScheduleRequest,
  HrWorksiteMonth,
} from '~/types/hr'
import { NotSentError } from '~/utils/managerKnowledge'

/** 한 사람·근무지·달 */
export type PersonKey = { worksiteId: string; directoryId: string; payrollMonth: string }

const STATEMENT_BUCKET = 'dbo-hr-statements'

/**
 * `useDboApp` 과 같은 길(같은 세션 토큰, CORS 열림)이다. 응답은 모두 `{ data }` 라 벗겨서 준다.
 * 급여 처리는 값이 화면이 본 것과 같을 때만 받는다(시급 `expectedRateId`, 확정 `expected`) — 그 사이 바뀌었으면 서버가 막는다.
 * 항목 넣기는 화면이 만든 `itemId` 로 같은 요청을 다시 보내도 한 번만 들어간다. 출결 검토만 다시 보내면 검토가 한 번 더 쌓인다 —
 * 가장 나중 검토가 쓰이므로 결과는 같다
 */
export function useHrApi() {
  const supabase = useSupabase()
  const config = useRuntimeConfig()
  const base = `${config.public.supabaseUrl}/functions/v1/dbo/hr`

  async function post<T>(path: string, body: Record<string, unknown>): Promise<T> {
    const {
      data: { session },
    } = await supabase.auth.getSession()
    if (!session) throw new NotSentError('세션이 없습니다. 다시 로그인해 주세요.')
    if (navigator.onLine === false) throw new NotSentError('인터넷에 연결되어 있지 않습니다. 연결을 확인해 주세요.')
    const res = await $fetch<{ data: T }>(`${base}${path}`, {
      method: 'POST',
      body,
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        apikey: config.public.supabaseAnonKey as string,
      },
    })
    return res.data
  }
  const query = <T>(action: string, data: Record<string, unknown> = {}) => post<T>('/query', { action, ...data })
  const schedule = (action: string, data: Record<string, unknown>) => post<HrScheduleRequest>('/schedule', { action, ...data })
  const pay = <T>(action: string, data: Record<string, unknown>) => post<T>('/pay', { action, ...data })

  /**
   * 명세서 파일을 서버가 서명한 올리기 주소로 넣는다(버킷은 서버 전용). 올릴 때마다 새 경로를 받으므로 같은 경로가
   * 이미 있는 일은 사실상 없다 — 그래도 저장소가 거절하면 'exists' 를 돌려준다.
   * 게시는 확정(`confirmPay`)이 한다. 올리기만 하고 확정하지 않은 파일은 어디에도 연결되지 않는다
   */
  async function putStatement(target: { path: string; token: string }, file: File): Promise<'uploaded' | 'exists'> {
    const { error } = await supabase.storage
      .from(STATEMENT_BUCKET)
      .uploadToSignedUrl(target.path, target.token, file, { contentType: 'application/pdf' })
    if (!error) return 'uploaded'
    if (alreadyUploaded(error)) return 'exists'
    throw new StatementStorageError(error)
  }

  return {
    access: () => query<HrAccess[]>('access'),
    pendingChanges: () => query<HrPendingChange[]>('pending_changes'),
    /** 보완 안내할 신청의 시니어가 대신 활동할 수 있는 날(오늘부터 30일, 승인 조건과 같다) */
    replacementDates: (requestId: string) => query<string[]>('replacement_dates', { requestId }),
    worksiteMonth: (worksiteId: string, payrollMonth: string) =>
      query<HrWorksiteMonth>('worksite_month', { worksiteId, payrollMonth }),
    rates: (institutionId: string, payrollMonth: string) => query<HrRateSite[]>('rates', { institutionId, payrollMonth }),
    payrollMonth: (worksiteId: string, payrollMonth: string) =>
      query<HrPayrollRow[]>('payroll_month', { worksiteId, payrollMonth }),
    payrollPerson: (worksiteId: string, directoryId: string, payrollMonth: string) =>
      query<HrPayrollPerson>('payroll_person', { worksiteId, directoryId, payrollMonth }),
    /** 확정본 명세서 보기 주소 — 60초 동안만 열린다 */
    managerStatementUrl: (confirmationId: string) =>
      query<{ url: string; expiresIn: number }>('manager_statement', { confirmationId }),

    approveChange: (requestId: string, reason?: string) =>
      schedule('approve_change', { requestId, ...(reason ? { reason } : {}) }),
    returnChange: (requestId: string, reason: string) => schedule('return_change', { requestId, reason }),
    cancelSchedule: (requestId: string, reason: string) => schedule('cancel_schedule', { requestId, reason }),
    recordSuspension: (body: {
      worksiteId: string
      directoryId: string
      startDate: string
      endDate: string
      reason: string
      evidenceRef: string
    }) => schedule('record_suspension', body),

    /** 근무·조퇴는 시각 둘이 필요하고, 나머지 결과는 시각 null·휴게 0 이다 */
    reviewAttendance: (body: {
      shiftId: string
      outcome: HrOutcome
      actualStart: string | null
      actualEnd: string | null
      breakMinutes: number
      reason: string
      evidenceRef: string
    }) => post<unknown>('/attendance/review', body),
    /** 예정에 없던 날 일한 근무를 넣는다. 그 사람·날에 취소 안 된 근무가 이미 있으면 400 hr_day_exists */
    addMissingDay: (body: {
      worksiteId: string
      directoryId: string
      workDate: string
      actualStart: string
      actualEnd: string
      breakMinutes: number
      reason: string
      evidenceRef: string
    }) => post<unknown>('/attendance/add-day', body),

    /** 화면이 본 현재 시급 행(처음이면 null)이 아직 현재여야 한다 — 아니면 400 hr_stale_rate */
    setRate: (body: {
      worksiteId: string
      payrollMonth: string
      expectedRateId: string | null
      hourlyRateWon: number
      reason: string
    }) => pay<HrRateRecord>('set_rate', body),
    /** `itemId` 는 화면이 만든 uuid 다 — 같은 값으로 다시 보내도 한 번만 들어간다 */
    addItem: (body: {
      worksiteId: string
      directoryId: string
      payrollMonth: string
      itemId: string
      kind: 'addition' | 'deduction'
      label: string
      amountWon: number
      reason: string
    }) => pay<unknown>('add_item', body),
    removeItem: (itemId: string) => pay<unknown>('remove_item', { itemId }),
    confirmNoItems: (key: PersonKey) => pay<unknown>('confirm_no_items', key),
    clearNoItems: (key: PersonKey) => pay<unknown>('clear_no_items', key),
    /** 명세서 올리기 주소(올릴 때마다 새 경로). 이 경로를 `confirmPay` 의 `statementPath` 로 보낸다 */
    statementUploadTarget: (key: PersonKey) => pay<{ path: string; token: string }>('statement_upload_path', key),
    putStatement,
    /** 확정과 명세서 게시. 확정본이 이미 있으면 `correctionReason` 이 필요하다 */
    confirmPay: (body: PersonKey & {
      expected: { recognizedMinutes: number; rateId: string; itemIds: string[]; noItems: boolean }
      payDate: string
      statementPath: string
      correctionReason?: string
    }) => pay<{ id: string }>('confirm', body),
  }
}

/** 저장소(Storage)가 거절한 올리기 — HR 서버 오류와 문구를 가른다(`statementStorageMessage`) */
export class StatementStorageError extends Error {
  constructor(readonly storageError: unknown) {
    super('statement storage upload failed')
  }
}

/** 같은 경로에 이미 파일이 있다(앞서 올리기만 되고 게시가 실패했다) */
function alreadyUploaded(error: unknown): boolean {
  const e = error as { message?: string; statusCode?: string | number; error?: string }
  return String(e?.statusCode) === '409' || /already exists|duplicate/i.test(`${e?.message ?? ''} ${e?.error ?? ''}`)
}
