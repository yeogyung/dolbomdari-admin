// HR 어드민 유틸 테스트 — 오류 문구, 표기, 권한으로 고를 근무지·기관, 신청 처리, 출결 확인 상태·검토 입력, 사람별 급여 계산·확정 조건
import { describe, it, expect } from 'vitest'
import type { HrAccess, HrDay, HrPersonMonth, HrScheduleRequest } from '../app/types/hr'
import {
  HR_ERROR_TEXT,
  dayLabel,
  hrAttendanceLink,
  hrErrorMessage,
  hrMonths,
  hrRateLink,
  hrScheduleLink,
  monthFromQuery,
  withPhoneTail,
  hrSetupErrorMessage,
  hrSetupUnsupported,
  institutionsWith,
  minWageNote,
  minutesText,
  parseRateWon,
  monthEnd,
  operatorSites,
  pickSite,
  payrollMonth,
  pendingChangeCount,
  replacementDaysText,
  scheduleActions,
  scheduleLine,
  seoulDateOf,
  withdrawnBySenior,
  won,
  worksiteRateArea,
} from '../app/utils/hr'
import {
  HR_STATE_LABELS,
  needsCheck,
  needsReviewNow,
  reviewDefault,
  reviewFormError,
  reviewMinutes,
  type ReviewForm,
} from '../app/utils/hrAttendance'
import {
  PAY_STATE_LABELS,
  basePay,
  basePayLine,
  canConfirm,
  confirmAsk,
  confirmDoneText,
  confirmExpected,
  confirmKey,
  expectedPayText,
  hasEarlierConfirmation,
  isNewConfirmation,
  itemFormError,
  monthNotClosed,
  parseAmountWon,
  statementFileError,
} from '../app/utils/hrPay'
import { payrollExcelFileName, payrollExcelSheets } from '../app/utils/hrPayExcel'
import { NotSentError } from '../app/utils/managerKnowledge'


const request = (over: Partial<HrScheduleRequest> = {}): HrScheduleRequest => ({
  id: 'r1',
  worksite_id: 'w1',
  directory_id: 'd1',
  shift_id: 's1',
  replacement_shift_id: null,
  kind: 'change',
  start_date: '2026-11-03',
  end_date: '2026-11-03',
  requested_date: '2026-11-05',
  reason: '병원',
  evidence_ref: null,
  status: 'pending',
  requested_by: 'p-senior',
  requested_at: '2026-11-01T00:00:00Z',
  decided_by: null,
  decided_at: null,
  decision_note: null,
  cancelled_by: null,
  cancelled_at: null,
  cancellation_reason: null,
  ...over,
})

describe('오류 문구', () => {
  it('서버 코드가 있으면 그 뜻, 없으면 상태로 고른다', () => {
    expect(hrErrorMessage({ status: 400, data: { error: 'hr_month_confirmed' } })).toBe(HR_ERROR_TEXT.hr_month_confirmed)
    expect(hrErrorMessage({ status: 401 })).toContain('로그인')
    expect(hrErrorMessage({ status: 403 })).toContain('HR 권한')
    expect(hrErrorMessage(new NotSentError('인터넷에 연결되어 있지 않습니다.'))).toBe('인터넷에 연결되어 있지 않습니다.')
    expect(hrErrorMessage({ status: 500, data: { error: 'internal' } }, '저장하지 못했습니다.')).toBe(
      '저장하지 못했습니다. (internal) 잠시 뒤 다시 시도해 주세요.',
    )
  })

  it('새 서버 코드는 모두 문구가 있고 한 문장이다', () => {
    const codes = [
      'hr_forbidden', 'hr_not_found', 'hr_invalid_data', 'hr_invalid_action', 'hr_invalid_attendance_time',
      'hr_attendance_overlap', 'hr_future_attendance', 'hr_missing_schedule_approval', 'hr_month_confirmed',
      'hr_not_on_roster', 'hr_day_exists', 'hr_multiple_worksites', 'hr_stale_rate', 'hr_stale_payroll',
      'hr_invalid_item', 'hr_item_conflict', 'hr_items_exist', 'hr_not_ready', 'hr_month_not_closed', 'hr_already_confirmed',
      'hr_invalid_statement', 'hr_statement_missing', 'hr_missing_correction_reason', 'hr_invalid_amount',
      'hr_invalid_pay_date', 'hr_record_immutable', 'hr_invalid_schedule_request', 'storage_unavailable',
      'hr_minutes_changed', 'hr_adjust_unavailable', 'hr_invalid_adjustment',
      'hr_active_suspension', 'hr_replacement_date_unavailable', 'inactive',
    ]
    for (const code of codes) expect(HR_ERROR_TEXT[code]?.endsWith('.'), code).toBe(true)
  })

  it('종료 계정의 403 inactive 는 권한 없음이 아니라 이용 종료로 알린다', () => {
    expect(hrErrorMessage({ status: 403, data: { error: 'inactive' } })).toBe(HR_ERROR_TEXT.inactive)
    expect(hrErrorMessage({ status: 409, data: { error: 'hr_active_suspension' } })).toBe(HR_ERROR_TEXT.hr_active_suspension)
  })

  it('옛 차수·지급 코드는 없다', () => {
    expect(HR_ERROR_TEXT.hr_batch_not_editable).toBeUndefined()
    expect(HR_ERROR_TEXT.hr_payment_unconfirmed).toBeUndefined()
  })

  it('설정 오류 — 코드의 뜻, 403 은 master 안내, 경로가 없는 옛 서버는 따로 가린다', () => {
    expect(hrSetupErrorMessage({ status: 409, data: { error: 'in_use' } })).toContain('지울 수 없습니다')
    expect(hrSetupErrorMessage({ status: 409, data: { error: 'name_taken' } })).toContain('같은 이름')
    expect(hrSetupErrorMessage({ status: 403, data: { error: 'forbidden' } })).toContain('master')
    expect(hrSetupUnsupported({ status: 404, data: { error: 'not_found' } })).toBe(true)
    expect(hrSetupUnsupported({ status: 404, data: { error: 'institution_not_found' } })).toBe(false)
  })
})

describe('최저임금보다 낮은 시급 알림', () => {
  it('급여월이 든 해의 최저임금보다 낮을 때만 그 금액을 알린다', () => {
    expect(minWageNote(10_319, '2026-12')).toBe('2026년 최저임금은 시간당 10,320원입니다.')
    expect(minWageNote(10_320, '2026-12')).toBeNull()
    // 해가 바뀌면 같은 시급도 낮은 값이 된다
    expect(minWageNote(10_320, '2027-01')).toBe('2027년 최저임금은 시간당 10,700원입니다.')
    expect(minWageNote(10_700, '2027-01')).toBeNull()
  })

  it('금액을 모르는 해는 알리지 않는다', () => {
    expect(minWageNote(1, '2099-01')).toBeNull()
  })
})

describe('기다리는 휴가 신청 수', () => {
  it('근무지·달마다 온 수를 더한다. 모르면 null', () => {
    const at = (month: string, count: number) => ({ worksiteId: 'w1', worksiteName: '가 식당', month, count })
    expect(pendingChangeCount([at('2026-12', 2), at('2027-01', 1)])).toBe(3)
    expect(pendingChangeCount([])).toBe(0)
    expect(pendingChangeCount(null)).toBeNull()
  })
})

describe('보완 안내용 고를 수 있는 날', () => {
  it('날짜를 요일과 함께 잇고, 없으면 없다고 말한다. 모르면 null', () => {
    expect(replacementDaysText(['2026-12-19', '2026-12-20'])).toBe('12/19(토) · 12/20(일)')
    expect(replacementDaysText([])).toBe('앞으로 30일 안에 고를 수 있는 날이 없습니다.')
    expect(replacementDaysText(null)).toBeNull()
  })
})

describe('표기', () => {
  it('금액·시간·날짜·달', () => {
    expect(won(1234000)).toBe('1,234,000원')
    expect(won(null)).toBe('—')
    expect(minutesText(750)).toBe('12시간 30분')
    expect(minutesText(120)).toBe('2시간')
    expect(minutesText(45)).toBe('45분')
    expect(dayLabel('2026-11-03')).toBe('11/3(화)')
    expect(payrollMonth('2026-11')).toBe('2026-11-01')
    expect(monthEnd('2026-02')).toBe('2026-02-28')
    expect(monthEnd('2028-02-01')).toBe('2028-02-29')
    expect(seoulDateOf('2026-11-30T15:30:00Z')).toBe('2026-12-01')
    expect(seoulDateOf(null)).toBe('')
  })

  it('HR 달 — 다음 달부터 12개, 해가 넘어가도', () => {
    const months = hrMonths('2026-12-05')
    expect(months.length).toBe(12)
    expect(months.slice(0, 3).map((m) => m.value)).toEqual(['2027-01', '2026-12', '2026-11'])
    expect(months[0]!.label).toBe('2027년 1월')
    expect(months.at(-1)!.value).toBe('2026-02')
  })

  it('주소의 달 — 고를 수 있는 달이면 그것, 아니면 기본 달', () => {
    const months = hrMonths('2026-12-05')
    expect(monthFromQuery(months, '2026-11', '2026-12')).toBe('2026-11')
    expect(monthFromQuery(months, '2027-01', '2026-12')).toBe('2027-01')
    expect(monthFromQuery(months, '2025-11', '2026-12')).toBe('2026-12')
    expect(monthFromQuery(months, '2026-11-01', '2026-12')).toBe('2026-12')
    expect(monthFromQuery(months, undefined, '2026-12')).toBe('2026-12')
    expect(monthFromQuery(months, ['2026-11'], '2026-12')).toBe('2026-12')
  })
})

describe('권한으로 고를 근무지·기관', () => {
  const access: HrAccess[] = [
    { institutionId: 'i1', institutionName: '가람센터', worksiteId: 'w1', worksiteName: '청춘식당', permission: 'operator' },
    { institutionId: 'i1', institutionName: '가람센터', worksiteId: null, worksiteName: null, permission: 'payroll_manager' },
    { institutionId: 'i2', institutionName: '나래센터', worksiteId: 'w2', worksiteName: '청춘식당', permission: 'operator' },
  ]

  it('담당 근무지 — 기관이 둘 이상이면 이름에 기관을 붙인다', () => {
    expect(operatorSites(access)).toEqual([
      { value: 'w1', label: '청춘식당 · 가람센터', institutionId: 'i1' },
      { value: 'w2', label: '청춘식당 · 나래센터', institutionId: 'i2' },
    ])
    expect(operatorSites(access.slice(0, 2)).map((s) => s.label)).toEqual(['청춘식당'])
  })

  it('급여 관리자 기관은 그 권한이 있는 곳만', () => {
    expect(institutionsWith(access, 'payroll_manager')).toEqual([{ value: 'i1', label: '가람센터' }])
  })

  it('열 현장 — 원하는 현장이 일부만 읽은 목록에 없으면 다른 현장을 열지 않는다', () => {
    const list = [{ value: 'w1' }, { value: 'w2' }]
    expect(pickSite(list, 'w2', true)).toBe('w2')
    expect(pickSite(list, 'w2', false)).toBe('w2')
    expect(pickSite(list, 'w9', true)).toBeNull()
    expect(pickSite([], 'w9', true)).toBeNull()
    // 목록을 다 읽었으면 없는 현장은 고를 수 없는 곳이라 첫 현장
    expect(pickSite(list, 'w9', false)).toBe('w1')
    expect(pickSite(list, '', true)).toBe('w1')
    expect(pickSite([], '', false)).toBe('')
  })
})

// 기획서 위치(2026-12-06) — 받는 화면의 `useListQuery` 칸 이름과 같아야 그 탭·현장·달로 열린다
describe('HR 일로 가는 주소', () => {
  it('출결 확인은 출퇴근 기록의 hr 탭, 근무일 변경은 근무표의 schedule 탭으로 현장·달을 들고 간다', () => {
    expect(hrAttendanceLink('w1', '2026-11')).toEqual({
      path: '/senior/attendance',
      query: { tab: 'hr', hrWorksite: 'w1', hrMonth: '2026-11' },
    })
    expect(hrScheduleLink('w1', '2026-11')).toEqual({
      path: '/senior/roster',
      query: { tab: 'schedule', hrWorksite: 'w1', hrMonth: '2026-11' },
    })
  })

  it('월 시급은 그 근무지 상세의 월 시급 카드를 그 달로 연다', () => {
    expect(hrRateLink('w1', '2026-11')).toEqual({ path: '/senior/worksites/w1', query: { rateMonth: '2026-11' } })
  })
})

describe('근무지 상세의 월 시급 카드', () => {
  it('급여 관리자면 고칠 수 있다 — HR 설정이나 다른 기관을 못 읽었어도', () => {
    expect(worksiteRateArea(true, undefined, false)).toBe('edit')
    expect(worksiteRateArea(true, { enabled: true }, true)).toBe('edit')
  })

  it('HR 근무지가 아니라고 알면 카드를 두지 않는다 — 권한을 못 읽었어도', () => {
    expect(worksiteRateArea(false, null, false)).toBe('none')
    expect(worksiteRateArea(false, null, true)).toBe('none')
  })

  it('HR 근무지인지 모르면(담당자 · HR 설정 못 읽음) 카드가 없고, 권한·현장을 못 읽었으면 다시 읽게 한다', () => {
    expect(worksiteRateArea(false, undefined, false)).toBe('none')
    expect(worksiteRateArea(false, undefined, true)).toBe('failed')
  })

  it('HR 근무지인데 고칠 수 없으면 까닭을 가른다 — 꺼짐이 먼저다(켜야 급여 관리자도 고친다)', () => {
    expect(worksiteRateArea(false, { enabled: false }, false)).toBe('disabled')
    expect(worksiteRateArea(false, { enabled: false }, true)).toBe('disabled')
    expect(worksiteRateArea(false, { enabled: true }, false)).toBe('forbidden')
  })

  it('켜진 HR 근무지에서 권한·현장을 못 읽었으면 권한 없음이라 단정하지 않는다', () => {
    expect(worksiteRateArea(false, { enabled: true }, true)).toBe('failed')
  })
})

describe('근무일 변경·출근 중단', () => {
  it('줄 표기 — 변경은 화살표, 중단은 기간', () => {
    expect(scheduleLine(request())).toBe('11/3(화) → 11/5(목)')
    expect(
      scheduleLine(request({ kind: 'suspension', shift_id: null, requested_date: null, end_date: '2026-11-06' })),
    ).toBe('11/3(화) ~ 11/6(금)')
  })

  it('처리 — 기다리는 변경만 승인·보완 안내, 기다림·승인은 취소, 나머지는 없음', () => {
    expect(scheduleActions(request())).toEqual(['approve', 'return', 'cancel'])
    expect(scheduleActions(request({ status: 'approved' }))).toEqual(['cancel'])
    expect(scheduleActions(request({ kind: 'suspension', status: 'approved' }))).toEqual(['cancel'])
    expect(scheduleActions(request({ status: 'returned' }))).toEqual([])
    expect(scheduleActions(request({ status: 'cancelled' }))).toEqual([])
  })

  it('시니어 본인 취소는 거둔 사람이 신청한 사람이다', () => {
    expect(withdrawnBySenior(request({ status: 'cancelled', cancelled_by: 'p-senior' }))).toBe(true)
    expect(withdrawnBySenior(request({ status: 'cancelled', cancelled_by: 'p-op' }))).toBe(false)
  })
})


const day = (over: Partial<HrDay> = {}): HrDay => ({
  id: 's1',
  directoryId: 'd1',
  workDate: '2026-11-03',
  plannedStart: '09:00:00',
  plannedEnd: '12:00:00',
  state: 'scheduled',
  status: 'present',
  startedAt: '2026-11-03T09:00:00+09:00',
  endedAt: '2026-11-03T12:00:00+09:00',
  method: 'qr',
  memo: null,
  autoEnded: false,
  hrState: 'auto',
  minutes: 180,
  selfRecord: { startedAt: '2026-11-03T09:00:00+09:00', endedAt: '2026-11-03T12:00:00+09:00' },
  latestReview: null,
  ...over,
})

const form = (over: Partial<ReviewForm> = {}): ReviewForm => ({
  outcome: 'worked',
  actualStart: '09:00',
  actualEnd: '12:00',
  breakMinutes: 0,
  reason: '출근부 확인',
  evidenceRef: '종이 출근부 11/3',
  ...over,
})

describe('출결 확인 상태', () => {
  it('상태 17개에 문구가 모두 있다', () => {
    expect(Object.keys(HR_STATE_LABELS).length).toBe(17)
    expect(HR_STATE_LABELS.auto_staff).toBe('자동 인정 · 담당 입력')
    expect(HR_STATE_LABELS.no_memo).toBe('사유 없는 수정')
  })

  it('확인이 필요한 상태는 12개 — 자동 인정(담당 입력)·보완 완료·옮김·중단은 아니다', () => {
    expect(needsCheck('auto_staff')).toBe(false)
    expect(needsCheck('reviewed')).toBe(false)
    expect(needsCheck('rescheduled')).toBe(false)
    expect(needsCheck('suspended')).toBe(false)
    expect(needsCheck('auto')).toBe(false)
    expect(needsCheck('no_memo')).toBe(true)
    expect(needsCheck('future')).toBe(true)
    expect(needsCheck('stale')).toBe(true)
    expect((Object.keys(HR_STATE_LABELS) as Parameters<typeof needsCheck>[0][]).filter(needsCheck).length).toBe(12)
  })

  it('지금 검토할 기록 — 확인 필요에서 아직 오지 않은 날(예정)만 뺀다', () => {
    expect(needsReviewNow('future')).toBe(false)
    expect(needsReviewNow('no_record')).toBe(true)
    expect(needsReviewNow('stale')).toBe(true)
    expect(needsReviewNow('auto')).toBe(false)
    expect((Object.keys(HR_STATE_LABELS) as Parameters<typeof needsCheck>[0][]).filter(needsReviewNow).length).toBe(11)
  })
})

describe('검토 입력', () => {
  it('확인 시간 — 종료 − 시작 − 휴게, 종료가 시작 이하이거나 휴게가 시간 이상이면 null', () => {
    expect(reviewMinutes({ actualStart: '09:00', actualEnd: '12:00', breakMinutes: 0 })).toBe(180)
    expect(reviewMinutes({ actualStart: '09:00', actualEnd: '12:00', breakMinutes: 30 })).toBe(150)
    expect(reviewMinutes({ actualStart: '12:00', actualEnd: '12:00', breakMinutes: 0 })).toBeNull()
    expect(reviewMinutes({ actualStart: '12:00', actualEnd: '09:00', breakMinutes: 0 })).toBeNull()
    expect(reviewMinutes({ actualStart: '09:00', actualEnd: '10:00', breakMinutes: 60 })).toBeNull()
    expect(reviewMinutes({ actualStart: '', actualEnd: '10:00', breakMinutes: 0 })).toBeNull()
  })

  it('입력 검사 — 사유·근거 빈칸, 시각, 결과별 규칙', () => {
    expect(reviewFormError(form())).toBeNull()
    expect(reviewFormError(form({ reason: '  ' }))).toContain('사유')
    expect(reviewFormError(form({ evidenceRef: '' }))).toContain('근거')
    expect(reviewFormError(form({ outcome: null }))).toContain('결과')
    expect(reviewFormError(form({ actualEnd: '09:00' }))).toContain('시간')
    expect(reviewFormError(form({ actualStart: '' }))).toContain('시간')
    expect(reviewFormError(form({ outcome: 'absent', actualStart: '', actualEnd: '', breakMinutes: 0 }))).toBeNull()
  })

  it('기본값 — 본인 기록 시각을 채우고, 옮김·중단은 시각 없이, 출근 근거가 없으면 결과를 고르지 않는다', () => {
    expect(reviewDefault(day())).toMatchObject({ outcome: 'worked', actualStart: '09:00', actualEnd: '12:00', breakMinutes: 0 })
    expect(reviewDefault(day({ selfRecord: { startedAt: '2026-11-03T09:10:00+09:00', endedAt: null } }))).toMatchObject({
      outcome: 'worked',
      actualStart: '09:10',
      actualEnd: '',
    })
    expect(reviewDefault(day({ hrState: 'rescheduled', selfRecord: null }))).toMatchObject({ outcome: 'rescheduled', actualStart: '' })
    expect(reviewDefault(day({ hrState: 'suspended', selfRecord: null }))).toMatchObject({ outcome: 'suspended' })
    // 기록이 없는 날을 결근으로 미리 고르지 않는다 — 확인 안 된 근무가 결근으로 확정되는 길을 막는다.
    expect(
      reviewDefault(day({ hrState: 'no_record', status: null, startedAt: null, endedAt: null, method: null, selfRecord: null, minutes: null })),
    ).toMatchObject({ outcome: null, actualStart: '', actualEnd: '', breakMinutes: 0 })
  })

  it('기본값 — 인정시간만 조정한 행은 빈 시각 대신 본인 기록을 채운다', () => {
    const latestReview = { outcome: 'worked', workedMinutes: 150, adjustedFromMinutes: 180, actualStart: null, actualEnd: null, breakMinutes: 0 }
    expect(reviewDefault(day({ hrState: 'stale', latestReview: latestReview as unknown as HrDay['latestReview'] }))).toMatchObject({
      actualStart: '09:00',
      actualEnd: '12:00',
    })
  })

  it('기본값 — 출근 누락(퇴근만 있음)은 결과 없이 본인 퇴근 시각만 채운다', () => {
    const endOnly = day({
      hrState: 'start_missing',
      startedAt: null,
      endedAt: '2026-11-03T12:00:00+09:00',
      minutes: null,
      selfRecord: { startedAt: null, endedAt: '2026-11-03T12:00:00+09:00' },
    })
    expect(reviewDefault(endOnly)).toMatchObject({ outcome: null, actualStart: '', actualEnd: '12:00', breakMinutes: 0 })
  })

  it('기본값 — 담당이 메모 없이 넣은 기록(본인 기록 없음)은 결과 없이 지금 출결 시각을 채운다', () => {
    const staffEntered = day({ hrState: 'no_memo', method: 'manual', minutes: null, selfRecord: null })
    expect(reviewDefault(staffEntered)).toMatchObject({ outcome: null, actualStart: '09:00', actualEnd: '12:00', breakMinutes: 0 })
    expect(reviewFormError({ ...reviewDefault(staffEntered), reason: '출근부 확인', evidenceRef: '11월 출근부 3쪽' })).toContain('결과')
  })
})

const month = (over: Partial<HrPersonMonth> = {}): HrPersonMonth => ({
  state: 'ready',
  recognizedMinutes: 3600,
  checkCount: 0,
  rate: { id: 'r1', hourlyRateWon: 12000 },
  items: [{ id: 'i-b', kind: 'addition', label: '교통비', amountWon: 10000, reason: '기관 확인', createdAt: '2026-11-30T00:00:00Z' }],
  noItems: false,
  basePayWon: 720000,
  additionWon: 10000,
  deductionWon: 0,
  grossWon: 730000,
  netWon: 730000,
  otherWorksite: false,
  pendingSchedule: false,
  confirmation: null,
  ...over,
})
const file = new File(['x'], 's.pdf', { type: 'application/pdf' })
const ok = { payDate: '2026-12-05', file, checked: true, reason: '' }

describe('사람별 급여', () => {
  it('기본급 — round(분 × 시급 / 60)', () => {
    expect(basePay(3600, 12000)).toBe(720000)
    expect(basePay(170, 12000)).toBe(34000)
  })

  it('상태 문구 7개', () => {
    expect(Object.keys(PAY_STATE_LABELS).length).toBe(7)
    expect(PAY_STATE_LABELS.multi_worksite).toBe('여러 현장 · 기관 별도 정산')
    expect(PAY_STATE_LABELS.changed_after_confirm).toBe('확정 후 변경')
  })

  it('확정할 수 있는 조건 — 막는 이유는 문구, 통과면 null', () => {
    expect(canConfirm(month({ state: 'attendance_needed', recognizedMinutes: null }), ok)).toContain('출결')
    expect(canConfirm(month({ state: 'rate_missing', rate: null }), ok)).toContain('시급')
    expect(canConfirm(month({ state: 'multi_worksite' }), ok)).toContain('여러 현장')
    expect(canConfirm(month({ state: 'items_needed', items: [] }), ok)).toContain('항목')
    expect(canConfirm(month(), { ...ok, file: null })).toContain('PDF')
    expect(canConfirm(month(), { ...ok, payDate: '' })).toContain('지급일')
    expect(canConfirm(month(), { ...ok, checked: false })).toContain('확인')
    expect(canConfirm(month(), ok)).toBeNull()
  })

  it('끝나지 않은 달은 확정하지 않는다 — 한국 날짜로 말일까지 막고 다음 달 1일부터 연다(서버 hr_month_not_closed)', () => {
    expect(monthNotClosed('2026-11', '2026-11-15')).toContain('끝난 뒤')
    expect(monthNotClosed('2026-11', '2026-11-30')).toContain('끝난 뒤')
    expect(monthNotClosed('2026-11', '2026-12-01')).toBeNull()
    expect(monthNotClosed('2026-02', '2026-02-28')).toContain('끝난 뒤')
    expect(monthNotClosed('2026-02', '2026-03-01')).toBeNull()
    expect(monthNotClosed('2026-12-01', '2027-01-01')).toBeNull()
    expect(monthNotClosed('2027-01', '2026-12-06')).toContain('끝난 뒤')
  })

  it('모르는 상태는 막는다 — 확인 중·확정 후 변경·확정(명세서 교체)만 확정할 수 있다', () => {
    const confirmation = { id: 'c1', revision: 1, netWon: 700000, payDate: '2026-12-01', confirmedAt: '2026-12-01T00:00:00Z' }
    expect(canConfirm(month({ state: 'archived' as HrPersonMonth['state'] }), ok)).toContain('확정할 수 없')
    expect(canConfirm(month({ state: 'ready' }), ok)).toBeNull()
    expect(canConfirm(month({ state: 'changed_after_confirm', confirmation }), { ...ok, reason: '정정' })).toBeNull()
  })

  it('확정 후 변경이나 확정본이 있으면 교체 사유가 필요하다', () => {
    const confirmation = { id: 'c1', revision: 1, netWon: 700000, payDate: '2026-12-01', confirmedAt: '2026-12-01T00:00:00Z' }
    expect(canConfirm(month({ state: 'changed_after_confirm', confirmation }), ok)).toContain('사유')
    expect(canConfirm(month({ state: 'changed_after_confirm', confirmation }), { ...ok, reason: '  ' })).toContain('사유')
    expect(canConfirm(month({ state: 'changed_after_confirm', confirmation }), { ...ok, reason: '시급 정정' })).toBeNull()
  })

  it('확정(바뀐 것 없음)도 교체 사유가 있으면 명세서를 교체할 수 있다', () => {
    const confirmation = { id: 'c1', revision: 1, netWon: 730000, payDate: '2026-12-01', confirmedAt: '2026-12-01T00:00:00Z' }
    expect(canConfirm(month({ state: 'confirmed', confirmation }), ok)).toContain('사유')
    expect(canConfirm(month({ state: 'confirmed', confirmation }), { ...ok, reason: '  ' })).toContain('사유')
    expect(canConfirm(month({ state: 'confirmed', confirmation }), { ...ok, reason: '다른 분 명세서를 잘못 붙임' })).toBeNull()
    expect(canConfirm(month({ state: 'confirmed', confirmation }), { ...ok, reason: '잘못 붙임', file: null })).toContain('PDF')
    expect(canConfirm(month({ state: 'confirmed', confirmation }), { ...ok, reason: '잘못 붙임', payDate: '' })).toContain('지급일')
    expect(canConfirm(month({ state: 'confirmed', confirmation }), { ...ok, reason: '잘못 붙임', checked: false })).toContain('확인')
    // 확정본이 안 실린 확정 상태(서버가 내지 않는 값)도 사유 없이는 보내지 않는다
    expect(canConfirm(month({ state: 'confirmed' }), ok)).toContain('사유')
  })

  it('실수령액이 0원 아래면 명세서를 올리기 전에 막는다 — 서버가 hr_invalid_amount 로 거절한다', () => {
    expect(canConfirm(month({ deductionWon: 800000, netWon: -70000 }), ok)).toContain('실수령액')
    expect(canConfirm(month({ deductionWon: 730000, netWon: 0 }), ok)).toBeNull()
  })

  it('서버에 보낼 기대값 — 항목 id 는 정렬한다', () => {
    const items = [
      { id: 'i-c', kind: 'deduction' as const, label: 'a', amountWon: 1, reason: 'r', createdAt: '' },
      { id: 'i-a', kind: 'addition' as const, label: 'b', amountWon: 1, reason: 'r', createdAt: '' },
    ]
    expect(confirmExpected(month({ items }))).toEqual({
      recognizedMinutes: 3600,
      rateId: 'r1',
      itemIds: ['i-a', 'i-c'],
      noItems: false,
    })
  })

  it('확인 체크 해제용 키 — 항목·분·시급·없음 확인이 바뀌면 달라진다', () => {
    const base = month()
    expect(confirmKey(base)).toBe(confirmKey(month()))
    const more = { ...base.items[0]!, id: 'i-z' }
    expect(confirmKey(month({ items: [...base.items, more] }))).not.toBe(confirmKey(base))
    expect(confirmKey(month({ recognizedMinutes: 3630 }))).not.toBe(confirmKey(base))
    expect(confirmKey(month({ rate: { id: 'r2', hourlyRateWon: 12000 } }))).not.toBe(confirmKey(base))
    expect(confirmKey(month({ items: [], noItems: true }))).not.toBe(confirmKey(base))
  })

  it('항목 입력 검사 — 서버 조건과 같다', () => {
    const f = { kind: 'addition' as const, label: '교통비', amountWon: 10000, reason: '기관 확인' }
    expect(itemFormError(f)).toBeNull()
    expect(itemFormError({ ...f, label: ' ' })).toContain('이름')
    expect(itemFormError({ ...f, amountWon: 0 })).toContain('금액')
    expect(itemFormError({ ...f, amountWon: 1.5 })).toContain('금액')
    expect(itemFormError({ ...f, reason: '' })).toContain('사유')
  })
})

describe('parseRateWon', () => {
  it('숫자·문자열 입력은 정수로, 비었거나 소수·범위 밖은 null 로 돌려준다', () => {
    expect(parseRateWon(12000)).toBe(12000)
    expect(parseRateWon(' 12000 ')).toBe(12000)
    expect(parseRateWon(1)).toBe(1)
    expect(parseRateWon('10000000')).toBe(10_000_000)
    expect(parseRateWon('')).toBeNull()
    expect(parseRateWon(null)).toBeNull()
    expect(parseRateWon(12000.5)).toBeNull()
    expect(parseRateWon('0')).toBeNull()
    expect(parseRateWon(10_000_001)).toBeNull()
  })

  it('세 자리 쉼표는 받고, 16진수·지수·자리가 어긋난 쉼표·부호·소수 글자는 막는다', () => {
    expect(parseRateWon('10,320')).toBe(10320)
    expect(parseRateWon(' 1,000,000 ')).toBe(1_000_000)
    for (const bad of ['0x2810', '1e4', '10,32', '1,0000', ',100', '+100', '-100', '10320.0', '10 320', 'Infinity']) {
      expect(parseRateWon(bad), bad).toBeNull()
    }
  })
})

describe('parseAmountWon', () => {
  it('숫자·문자열 입력은 정수로, 비었거나 소수·0 이하·범위 밖은 null 로 돌려준다', () => {
    expect(parseAmountWon(30000)).toBe(30000)
    expect(parseAmountWon(' 5000 ')).toBe(5000)
    expect(parseAmountWon(1)).toBe(1)
    expect(parseAmountWon('2147483647')).toBe(2_147_483_647)
    expect(parseAmountWon(2_147_483_648)).toBeNull()
    expect(parseAmountWon('')).toBeNull()
    expect(parseAmountWon(null)).toBeNull()
    expect(parseAmountWon(undefined)).toBeNull()
    expect(parseAmountWon(0)).toBeNull()
    expect(parseAmountWon(-100)).toBeNull()
    expect(parseAmountWon(100.5)).toBeNull()
    expect(parseAmountWon('12,000')).toBe(12000)
    expect(parseAmountWon('0x2710')).toBeNull()
    expect(parseAmountWon('1e4')).toBeNull()
    expect(parseAmountWon('12,00')).toBeNull()
  })
})

describe('급여 목록·상세 표기', () => {
  const confirmation = { id: 'c1', revision: 1, netWon: 745000, payDate: '2026-12-05', confirmedAt: '2026-12-04T00:00:00Z' }

  it('지급 예상액 — 확인 중·확정 후 변경만 계산 값, 확정은 확정액, 나머지는 「확인 전」', () => {
    expect(expectedPayText(month())).toBe('730,000원')
    expect(expectedPayText(month({ state: 'changed_after_confirm', confirmation }))).toBe('730,000원')
    expect(expectedPayText(month({ state: 'confirmed', confirmation, netWon: 999 }))).toBe('745,000원')
    // 항목 확인 전에는 서버가 실수령액을 계산해 줘도 확정 금액처럼 보이지 않는다
    expect(expectedPayText(month({ state: 'items_needed', items: [], additionWon: 0, netWon: 720000 }))).toBe('확인 전')
    expect(expectedPayText(month({ state: 'attendance_needed', recognizedMinutes: null, netWon: null }))).toBe('확인 전')
    expect(expectedPayText(month({ state: 'rate_missing', rate: null, netWon: null }))).toBe('확인 전')
    expect(expectedPayText(month({ state: 'multi_worksite', netWon: null }))).toBe('확인 전')
  })

  it('「확정본 있음」 — 확정본이 있는데 상태가 확정·확정 후 변경이 아닐 때만', () => {
    expect(hasEarlierConfirmation(month({ state: 'attendance_needed', confirmation }))).toBe(true)
    expect(hasEarlierConfirmation(month({ state: 'items_needed', confirmation }))).toBe(true)
    expect(hasEarlierConfirmation(month({ state: 'rate_missing', confirmation }))).toBe(true)
    expect(hasEarlierConfirmation(month({ state: 'multi_worksite', confirmation }))).toBe(true)
    expect(hasEarlierConfirmation(month({ state: 'confirmed', confirmation }))).toBe(false)
    expect(hasEarlierConfirmation(month({ state: 'changed_after_confirm', confirmation }))).toBe(false)
    expect(hasEarlierConfirmation(month())).toBe(false)
  })

  it('기본급 식 — 시간 × 시급 = 서버 기본급', () => {
    expect(basePayLine(3600, 12000, 720000)).toBe('60시간 × 12,000원 = 720,000원')
    expect(basePayLine(3410, 12000, 682000)).toBe('56시간 50분 × 12,000원 = 682,000원')
    expect(basePayLine(170, 12000, 34000)).toBe('2시간 50분 × 12,000원 = 34,000원')
    expect(basePayLine(0, 12000, 0)).toBe('0분 × 12,000원 = 0원')
  })

  it('명세서 파일 — PDF 이고 5MB 이하만', () => {
    expect(statementFileError({ type: 'application/pdf', size: 1000 })).toBeNull()
    expect(statementFileError({ type: 'application/pdf', size: 5 * 1024 * 1024 })).toBeNull()
    expect(statementFileError({ type: 'application/pdf', size: 5 * 1024 * 1024 + 1 })).toContain('5MB')
    expect(statementFileError({ type: 'image/png', size: 1000 })).toContain('PDF')
    expect(statementFileError({ type: '', size: 1000 })).toContain('PDF')
    expect(statementFileError({ type: 'application/pdf', size: 0 })).toContain('빈 파일')
  })

  it('확정 응답이 새 판인가 — 누르기 전에 알던 판(현재 확정본·이력)이면 같은 경로 반복이 돌려준 기존 판이다', () => {
    const none = { confirmation: null, confirmations: [] }
    expect(isNewConfirmation('c1', none)).toBe(true)
    const one = { confirmation, confirmations: [{ id: 'c1' }] }
    expect(isNewConfirmation('c2', one)).toBe(true)
    // 응답을 잃은 뒤 다시 읽어 그 판이 이미 현재 확정본이 된 상태에서 같은 경로로 누른 경우
    expect(isNewConfirmation('c1', one)).toBe(false)
    // 현재 확정본이 아닌 지난 판이 돌아온 경우도 새 판이 아니다
    const two = { confirmation: { ...confirmation, id: 'c2', revision: 2 }, confirmations: [{ id: 'c2' }, { id: 'c1' }] }
    expect(isNewConfirmation('c1', two)).toBe(false)
    expect(isNewConfirmation('c3', two)).toBe(true)
  })
})

describe('개인별 월 급여 엑셀(HR QA 67행)', () => {
  const confirmation = { id: 'c1', revision: 2, netWon: 745000, payDate: '2026-12-05', confirmedAt: '2026-12-04T01:30:00Z' }
  const row = (name: string, over: Partial<HrPersonMonth> = {}) => ({ ...month(over), directoryId: `d-${name}`, name })
  const rows = [
    row('김가'),
    row('이나', {
      state: 'confirmed',
      confirmation,
      items: [{ id: 'i-c', kind: 'deduction', label: '식대', amountWon: 5000, reason: '', createdAt: '2026-11-30T15:10:00Z' }],
    }),
    row('박다', { state: 'items_needed', items: [], additionWon: 0, grossWon: 720000, netWon: 720000 }),
    row('최라', { state: 'attendance_needed', recognizedMinutes: null, basePayWon: null, grossWon: null, netWon: null, items: [] }),
    row('정마', { state: 'changed_after_confirm', confirmation, items: [], additionWon: 40000, grossWon: 760000, netWon: 760000 }),
    row('한바', { state: 'attendance_needed', confirmation, recognizedMinutes: null, basePayWon: null, grossWon: null, netWon: null, items: [] }),
  ]
  const [ledger, items] = payrollExcelSheets(rows)

  it('급여대장 — 금액은 숫자 칸. 화면이 「확인 전」인 상태는 금액을 비운다', () => {
    expect(ledger!.name).toBe('급여대장')
    const byName = Object.fromEntries(ledger!.rows.map((r) => [r.name, r]))
    expect(byName['김가']).toMatchObject({
      state: '확인 중', hours: '60시간', minutes: 3600, rate: 12000,
      base: 720000, addition: 10000, deduction: 0, gross: 730000, net: 730000, revision: '', payDate: '',
    })
    // 확정이면 실수령은 확정액, 확정 판·지급일·확정 시각(서울)이 붙는다
    expect(byName['김가']).toMatchObject({ confirmedNet: '' })
    expect(byName['이나']).toMatchObject({
      state: '확정', net: 745000, confirmedNet: 745000, revision: 2, payDate: '2026-12-05', confirmedAt: '2026-12-04 10:30',
    })
    // 확정 뒤 바뀌면 화면처럼 두 금액을 다 싣는다 — 실수령은 다시 계산한 값, 확정 실수령은 시니어가 앱에서 보는 확정본 값
    expect(byName['정마']).toMatchObject({ state: '확정 후 변경', net: 760000, confirmedNet: 745000, revision: 2, payDate: '2026-12-05' })
    // 확인 전이어도 확정본이 있으면 그 확정액은 남긴다
    expect(byName['한바']).toMatchObject({ net: '', confirmedNet: 745000, revision: 2 })
    // 항목 확인 전 — 인정 시간·시급은 사실이라 두고 금액은 비운다(0원이나 확정 금액처럼 보이지 않게)
    expect(byName['박다']).toMatchObject({ state: '지급·공제 확인 필요', minutes: 3600, base: '', gross: '', net: '' })
    expect(byName['최라']).toMatchObject({ state: '출결 보완 필요', hours: '', minutes: '', net: '' })
    // 머리글은 화면 말 그대로
    expect(ledger!.columns.map((c) => c.label)).toEqual([
      '이름', '상태', '인정 시간', '인정 분', '시급', '기본급', '추가 지급', '공제', '지급 총액', '실수령',
      '확정 실수령', '확정 판', '지급일', '확정 시각',
    ])
  })

  it('지급·공제 항목 — 사람마다 지금 들어 있는 항목 한 줄씩', () => {
    expect(items!.name).toBe('지급·공제 항목')
    expect(items!.rows).toEqual([
      { name: '김가', kind: '지급', label: '교통비', amount: 10000, reason: '기관 확인', createdAt: '2026-11-30 09:00' },
      { name: '이나', kind: '공제', label: '식대', amount: 5000, reason: '', createdAt: '2026-12-01 00:10' },
    ])
  })

  it('파일 이름 — 현장·달을 넣고, 파일 이름에 못 쓰는 글자는 바꾼다', () => {
    expect(payrollExcelFileName('가 식당/본점', '2026-11', new Date('2026-12-18T01:02:00Z'))).toBe(
      '개인별월급여_가 식당_본점_2026년 11월_2612181002.xlsx',
    )
  })
})

// HR QA 2026-12-14 26·29행 — 확정은 되돌릴 수 없어 마지막 확인창을 거치고, 교체는 완료 문구를 가른다
describe('확정 마지막 확인과 완료 문구', () => {
  const who = { name: '정미숙', worksiteName: '예시 식당', month: '2026-11' }

  it('첫 확정 — 대상·급여월·실수령액·지급일을 보이고 앱 공개·알림을 알린다', () => {
    const ask = confirmAsk(month(), { payDate: '2026-12-15', reason: '' }, who)
    expect(ask.title).toBe('급여를 확정하고 명세서를 게시할까요?')
    expect(ask.lines).toEqual([
      { label: '대상', value: '정미숙 · 예시 식당' },
      { label: '급여월', value: '2026년 11월' },
      { label: '실수령액', value: '730,000원' },
      { label: '지급일', value: '2026.12.15' },
    ])
    expect(ask.notes.join(' ')).toContain('알림')
    expect(ask.notes.join(' ')).toContain('지울 수 없')
    expect(ask.action).toBe('확정·명세서 게시')
  })

  it('확정본 교체 — 교체 사유를 보이고 지금 판이 이력에 남는다고 알린다', () => {
    const confirmation = { id: 'c2', revision: 2, netWon: 700000, payDate: '2026-12-01', confirmedAt: '2026-12-01T00:00:00Z' }
    const ask = confirmAsk(
      month({ state: 'changed_after_confirm', confirmation }),
      { payDate: '2026-12-15', reason: ' 시급 정정 ' },
      who,
    )
    expect(ask.title).toBe('확정본을 교체할까요?')
    expect(ask.lines).toContainEqual({ label: '실수령액', value: '730,000원' })
    expect(ask.lines).toContainEqual({ label: '교체 사유', value: '시급 정정' })
    expect(ask.notes.join(' ')).toContain('2판')
    expect(ask.action).toBe('확정본 교체')
  })

  it('완료 문구 — 첫 확정과 교체를 가른다', () => {
    expect(confirmDoneText('정미숙', '2026-11', false)).toBe(
      '정미숙 2026년 11월 급여를 확정하고 명세서를 게시했습니다. 시니어 앱 「내 급여」에 보입니다.',
    )
    expect(confirmDoneText('정미숙', '2026-11', true)).toBe(
      '정미숙 2026년 11월 확정본을 교체했습니다. 시니어 앱 「내 급여」에 새 명세서가 보입니다.',
    )
  })
})

// HR QA 2026-12-14 49·52행 — 이름이 같은 사람을 가르려고 서버가 주는 전화번호 뒤 4자리를 붙인다
describe('withPhoneTail', () => {
  it('뒤 4자리가 있으면 이름 뒤 괄호에, 없으면(번호 없음 · 옛 서버) 이름만', () => {
    expect(withPhoneTail('김영순', '5678')).toBe('김영순 (5678)')
    expect(withPhoneTail('김영순', null)).toBe('김영순')
    expect(withPhoneTail('김영순', undefined)).toBe('김영순')
  })
})
