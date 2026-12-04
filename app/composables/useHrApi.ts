// HR 처리 API(앱 함수 `/dbo/hr/*`) 호출 — 담당·승인·회계 화면이 쓴다. 권한은 서버가 `dbo_hr_access` 로 판정한다
import type {
  HrAccess,
  HrAdjustment,
  HrBatch,
  HrBatchDetail,
  HrFinanceMonth,
  HrOutcome,
  HrQueueItem,
  HrRounding,
  HrScheduleRequest,
  HrWorksiteMonth,
} from '~/types/hr'
import { NotSentError } from '~/utils/managerKnowledge'

const STATEMENT_BUCKET = 'dbo-hr-statements'

/**
 * `useDboApp` 과 같은 길(같은 세션 토큰, CORS 열림)이다. 응답은 모두 `{ data }` 라 벗겨서 준다.
 * 처리 대부분은 서버가 같은 요청을 다시 받아도 같은 결과를 준다(승인·보완 안내·지급 확인·게시). 출결 대조만 다시 보내면 대조가 한 번 더 쌓인다 —
 * 가장 나중 대조가 쓰이므로 결과는 같다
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
  const payroll = <T>(action: string, data: Record<string, unknown>) => post<T>('/payroll', { action, ...data })
  const payment = <T>(action: string, data: Record<string, unknown>) => post<T>('/payment', { action, ...data })

  /**
   * 명세서 PDF 올리기 → 게시. 서버가 서명한 올리기 주소로 파일을 넣고(버킷은 서버 전용), 들어간 것을 서버가 확인한 뒤 게시한다.
   * 올리기는 됐는데 게시가 실패했다면 다시 눌렀을 때 「이미 있음」이 나온다 — 그때는 있는 파일로 게시한다
   */
  async function uploadStatement(entryId: string, file: File) {
    const target = await payment<{ path: string; token: string; paidOn: string }>('statement_upload_path', { entryId })
    const { error } = await supabase.storage
      .from(STATEMENT_BUCKET)
      .uploadToSignedUrl(target.path, target.token, file, { contentType: 'application/pdf' })
    if (error && !alreadyUploaded(error)) throw error
    return await payment<{ entryId: string; publishedAt: string }>('publish_statement', { entryId })
  }

  return {
    access: () => query<HrAccess[]>('access'),
    worksiteMonth: (worksiteId: string, payrollMonth: string) =>
      query<HrWorksiteMonth>('worksite_month', { worksiteId, payrollMonth }),
    approvalQueue: (institutionId: string, payrollMonth: string) =>
      query<HrQueueItem[]>('approval_queue', { institutionId, payrollMonth }),
    financeMonth: (institutionId: string, payrollMonth: string, programId?: string) =>
      query<HrFinanceMonth>('finance_month', { institutionId, payrollMonth, ...(programId ? { programId } : {}) }),
    operatorBatch: (batchId: string) => query<HrBatchDetail>('operator_batch', { batchId }),
    approverBatch: (batchId: string) => query<HrBatchDetail>('approver_batch', { batchId }),
    accountantBatch: (batchId: string) => query<HrBatchDetail>('accountant_batch', { batchId }),
    /** 명세서 보기 주소 — 60초 동안만 열린다 */
    statementUrl: (entryId: string) => query<{ url: string; expiresIn: number }>('accountant_statement', { entryId }),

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

    reviewAttendance: (body: {
      shiftId: string
      outcome: HrOutcome
      workedMinutes: number
      breakMinutes: number
      reason: string
      evidenceRef: string
    }) => post<unknown>('/attendance/review', body),

    openBatch: (body: {
      worksiteId: string
      payrollMonth: string
      hourlyRateWon: number
      submissionDueDate: string
      roundingScope: HrRounding
      reason?: string
    }) => payroll<HrBatch>('open_batch', body),
    reviewEntry: (body: {
      batchId: string
      directoryId: string
      educationMinutes: number
      educationHourlyRateWon: number
      adjustments: HrAdjustment[]
      subsidyWon: number
      earnedRevenueWon: number
    }) => payroll<unknown>('review_entry', body),
    removeEntry: (batchId: string, directoryId: string) => payroll<unknown>('remove_entry', { batchId, directoryId }),
    submitBatch: (batchId: string, evidenceRefs: string[]) => payroll<HrBatch>('submit_batch', { batchId, evidenceRefs }),
    discardDraft: (batchId: string, reason: string) => payroll<HrBatch>('discard_draft', { batchId, reason }),
    approveBatch: (batchId: string) => payroll<HrBatch>('approve_batch', { batchId }),
    returnBatch: (batchId: string, reason: string) => payroll<HrBatch>('return_batch', { batchId, reason }),

    confirmPayment: (batchId: string, paidOn: string) => payment<unknown>('confirm_payment', { batchId, paidOn }),
    uploadStatement,
  }
}

/** 같은 경로에 이미 파일이 있다(앞서 올리기만 되고 게시가 실패했다) */
function alreadyUploaded(error: unknown): boolean {
  const e = error as { message?: string; statusCode?: string | number; error?: string }
  return String(e?.statusCode) === '409' || /already exists|duplicate/i.test(`${e?.message ?? ''} ${e?.error ?? ''}`)
}
