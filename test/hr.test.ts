// HR 어드민 유틸 테스트 — 오류 문구, 표기, 권한으로 고를 근무지·기관, 신청 처리, 대조 상태·기본값·검사, 급여 계산·검사·명단
import { describe, it, expect } from 'vitest'
import type { HrAccess, HrAttendanceReview, HrBatch, HrEntry, HrScheduleRequest, HrShift } from '../app/types/hr'
import {
  dayLabel,
  hrErrorMessage,
  hrMonths,
  hrSetupErrorMessage,
  hrSetupUnsupported,
  institutionsWith,
  minutesText,
  monthEnd,
  operatorSites,
  payrollMonth,
  scheduleActions,
  scheduleLine,
  seoulDateOf,
  withdrawnBySenior,
  won,
} from '../app/utils/hr'
import {
  minutesBetween,
  reviewDefault,
  reviewFormError,
  reviewState,
  sameInstant,
} from '../app/utils/hrAttendance'
import {
  entryFormError,
  entryStale,
  evidenceError,
  evidenceLines,
  latestBatch,
  openBatchRule,
  payPreview,
  personReviewGaps,
  recognizedMinutes,
  rosterRows,
} from '../app/utils/hrPayroll'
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

const review = (over: Partial<HrAttendanceReview> = {}): HrAttendanceReview => ({
  id: 'rv1',
  shift_id: 's1',
  worksite_id: 'w1',
  raw_attendance: {
    id: 'a1',
    status: 'present',
    method: 'qr',
    startedAt: '2026-11-03T00:00:00+00:00',
    endedAt: '2026-11-03T03:00:00+00:00',
    updatedAt: '2026-11-03T03:00:00+00:00',
  },
  outcome: 'worked',
  worked_minutes: 180,
  break_minutes: 0,
  reason: '일치',
  evidence_ref: '출근부',
  reviewed_by: 'p-op',
  reviewed_at: '2026-11-04T00:00:00Z',
  ...over,
})

const shift = (over: Partial<HrShift> = {}): HrShift => ({
  id: 's1',
  directoryId: 'd1',
  workDate: '2026-11-03',
  plannedStart: '09:00:00',
  plannedEnd: '12:00:00',
  state: 'scheduled',
  startedAt: '2026-11-03T09:00:00+09:00',
  endedAt: '2026-11-03T12:00:00+09:00',
  latestReview: null,
  ...over,
})

describe('오류 문구', () => {
  it('서버 코드가 있으면 그 뜻, 없으면 상태로 고른다', () => {
    expect(hrErrorMessage({ status: 400, data: { error: 'hr_unresolved_schedule' } })).toContain('근무일 변경')
    expect(hrErrorMessage({ status: 401 })).toContain('로그인')
    expect(hrErrorMessage({ status: 403 })).toContain('HR 권한')
    expect(hrErrorMessage(new NotSentError('인터넷에 연결되어 있지 않습니다.'))).toBe('인터넷에 연결되어 있지 않습니다.')
    expect(hrErrorMessage({ status: 500, data: { error: 'internal' } }, '저장하지 못했습니다.')).toBe(
      '저장하지 못했습니다. (internal) 잠시 뒤 다시 시도해 주세요.',
    )
  })

  it('설정 오류 — 코드의 뜻, 403 은 master 안내, 경로가 없는 옛 서버는 따로 가린다', () => {
    expect(hrSetupErrorMessage({ status: 409, data: { error: 'in_use' } })).toContain('지울 수 없습니다')
    expect(hrSetupErrorMessage({ status: 403, data: { error: 'forbidden' } })).toContain('master')
    expect(hrSetupUnsupported({ status: 404, data: { error: 'not_found' } })).toBe(true)
    expect(hrSetupUnsupported({ status: 404, data: { error: 'institution_not_found' } })).toBe(false)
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
})

describe('권한으로 고를 근무지·기관', () => {
  const access: HrAccess[] = [
    { institutionId: 'i1', institutionName: '가람센터', worksiteId: 'w1', worksiteName: '청춘식당', permission: 'operator' },
    { institutionId: 'i1', institutionName: '가람센터', worksiteId: null, worksiteName: null, permission: 'approver' },
    { institutionId: 'i2', institutionName: '나래센터', worksiteId: 'w2', worksiteName: '청춘식당', permission: 'operator' },
    { institutionId: 'i2', institutionName: '나래센터', worksiteId: null, worksiteName: null, permission: 'accountant' },
  ]

  it('담당 근무지 — 기관이 둘 이상이면 이름에 기관을 붙인다', () => {
    expect(operatorSites(access)).toEqual([
      { value: 'w1', label: '청춘식당 · 가람센터', institutionId: 'i1' },
      { value: 'w2', label: '청춘식당 · 나래센터', institutionId: 'i2' },
    ])
    expect(operatorSites(access.slice(0, 2)).map((s) => s.label)).toEqual(['청춘식당'])
  })

  it('승인·회계 기관은 그 권한이 있는 곳만', () => {
    expect(institutionsWith(access, 'approver')).toEqual([{ value: 'i1', label: '가람센터' }])
    expect(institutionsWith(access, 'accountant')).toEqual([{ value: 'i2', label: '나래센터' }])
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

describe('출결 대조 상태', () => {
  const today = '2026-11-10'

  it('취소·미래·대조 전', () => {
    expect(reviewState(shift({ state: 'cancelled' }), [], today)).toBe('cancelled')
    expect(reviewState(shift({ workDate: '2026-11-11' }), [], today)).toBe('future')
    expect(reviewState(shift({ workDate: today }), [], today)).toBe('unreviewed')
  })

  it('대조 뒤 QR 시각이 바뀌면 낡음 — 같은 순간은 시간대 표기가 달라도 같다', () => {
    expect(sameInstant('2026-11-03T09:00:00+09:00', '2026-11-03T00:00:00+00:00')).toBe(true)
    expect(reviewState(shift({ latestReview: review() }), [], today)).toBe('done')
    expect(reviewState(shift({ endedAt: '2026-11-03T12:30:00+09:00', latestReview: review() }), [], today)).toBe('stale')
    // 대조할 때 기록이 없었는데 지금은 있다
    expect(reviewState(shift({ latestReview: review({ raw_attendance: null }) }), [], today)).toBe('stale')
    expect(
      reviewState(
        shift({ startedAt: null, endedAt: null, latestReview: review({ raw_attendance: null, outcome: 'absent', worked_minutes: 0 }) }),
        [],
        today,
      ),
    ).toBe('done')
  })

  it('승인된 출근 중단·근무일 변경과 결과가 맞아야 끝남(서버 attendance_total 의 ready)', () => {
    const suspension = request({
      id: 'sus',
      kind: 'suspension',
      shift_id: null,
      requested_date: null,
      start_date: '2026-11-01',
      end_date: '2026-11-05',
      status: 'approved',
    })
    const moved = request({ status: 'approved' })
    expect(reviewState(shift({ latestReview: review() }), [suspension], today)).toBe('mismatch')
    expect(reviewState(shift({ latestReview: review({ outcome: 'suspended', worked_minutes: 0 }) }), [suspension], today)).toBe('done')
    expect(reviewState(shift({ latestReview: review({ outcome: 'suspended', worked_minutes: 0 }) }), [], today)).toBe('mismatch')
    expect(reviewState(shift({ state: 'rescheduled', latestReview: review() }), [moved], today)).toBe('mismatch')
    expect(
      reviewState(shift({ state: 'rescheduled', latestReview: review({ outcome: 'rescheduled', worked_minutes: 0 }) }), [moved], today),
    ).toBe('done')
    expect(reviewState(shift({ latestReview: review({ outcome: 'rescheduled', worked_minutes: 0 }) }), [], today)).toBe('mismatch')
    // 중단 기간이면 옮김 승인이 있어도 중단이 맞다
    expect(
      reviewState(shift({ latestReview: review({ outcome: 'suspended', worked_minutes: 0 }) }), [suspension, moved], today),
    ).toBe('done')
  })
})

describe('대조 기본값·입력 검사', () => {
  it('중단·옮김이 먼저, 그다음 QR 출퇴근 분, 퇴근이 없으면 비워 둔다, 기록이 없으면 결근', () => {
    const suspension = request({ kind: 'suspension', shift_id: null, start_date: '2026-11-03', end_date: '2026-11-03', status: 'approved' })
    expect(reviewDefault(shift(), [suspension]).outcome).toBe('suspended')
    expect(reviewDefault(shift(), [request({ status: 'approved' })]).outcome).toBe('rescheduled')
    expect(reviewDefault(shift(), [])).toEqual({ outcome: 'worked', workedMinutes: 180, breakMinutes: 0 })
    expect(reviewDefault(shift({ endedAt: null }), [])).toEqual({ outcome: 'worked', workedMinutes: null, breakMinutes: 0 })
    expect(reviewDefault(shift({ startedAt: null, endedAt: null }), [])).toEqual({ outcome: 'absent', workedMinutes: 0, breakMinutes: 0 })
    expect(minutesBetween('2026-11-03T09:00:00+09:00', '2026-11-03T08:00:00+09:00')).toBeNull()
  })

  it('서버 check 와 같은 검사 — 근무·조퇴는 시간이 있어야 하고 나머지는 0, 합은 하루 안, 사유·증빙 필수', () => {
    const ok = { outcome: 'worked' as const, workedMinutes: 180, breakMinutes: 30, reason: '일치', evidenceRef: '출근부 3쪽' }
    expect(reviewFormError(ok)).toBeNull()
    expect(reviewFormError({ ...ok, outcome: null })).toContain('결과')
    expect(reviewFormError({ ...ok, workedMinutes: 0 })).toContain('근무·조퇴')
    expect(reviewFormError({ ...ok, outcome: 'absent' })).toContain('0분')
    expect(reviewFormError({ ...ok, workedMinutes: 1400, breakMinutes: 50 })).toContain('1440')
    expect(reviewFormError({ ...ok, workedMinutes: 12.5 })).toContain('정수')
    expect(reviewFormError({ ...ok, reason: '  ' })).toContain('사유')
    expect(reviewFormError({ ...ok, evidenceRef: '' })).toContain('증빙')
  })
})

describe('급여 계산 — 서버와 같은 식', () => {
  const day = (date: string, minutes: number, over: Partial<HrShift> = {}) =>
    shift({ id: `s-${date}-${minutes}`, workDate: date, latestReview: review({ worked_minutes: minutes }), ...over })

  it('일별은 날마다 30분 단위로 버리고, 월별은 합계를 버린다. 취소된 근무·다른 사람은 뺀다', () => {
    const shifts = [
      day('2026-11-03', 170),
      day('2026-11-04', 170),
      day('2026-11-05', 200, { state: 'cancelled' }),
      day('2026-11-06', 100, { directoryId: 'd2' }),
    ]
    expect(recognizedMinutes(shifts, 'd1', 'daily')).toBe(300)
    expect(recognizedMinutes(shifts, 'd1', 'monthly')).toBe(330)
  })

  it('같은 날 두 근무는 더한 뒤 버린다', () => {
    expect(recognizedMinutes([day('2026-11-03', 20), day('2026-11-03', 20)], 'd1', 'daily')).toBe(30)
  })

  it('기본급 round(분×시급/60), 교육비, 가산·공제, 총액·실지급', () => {
    const p = payPreview({
      minutes: 90,
      hourlyRate: 10025,
      educationMinutes: 60,
      educationRate: 10030,
      adjustments: [
        { kind: 'addition', label: '교통비', amountWon: 5000 },
        { kind: 'deduction', label: '식대', amountWon: 3000 },
      ],
    })
    expect(p).toEqual({ base: 15038, education: 10030, additions: 5000, deductions: 3000, gross: 30068, net: 27068 })
  })

  it('대조가 안 끝난 근무 수 — 아직 오지 않은 근무도 세고, 취소된 근무·다른 사람은 뺀다', () => {
    const shifts = [
      day('2026-11-03', 180),
      shift({ id: 's9', workDate: '2026-11-04' }),
      shift({ id: 's8', workDate: '2026-11-30' }),
      shift({ id: 's7', workDate: '2026-11-05', state: 'cancelled' }),
      shift({ id: 's6', workDate: '2026-11-05', directoryId: 'd2' }),
    ]
    expect(personReviewGaps(shifts, [], 'd1', '2026-11-10')).toBe(2)
    expect(personReviewGaps(shifts.slice(0, 1), [], 'd1', '2026-11-10')).toBe(0)
  })
})

describe('검토 뒤 대조가 바뀌었는가', () => {
  const reviewed = (id: string, minutes: number, over: Partial<HrShift> = {}) =>
    shift({ id: `s-${id}`, workDate: `2026-11-0${id.length}`, latestReview: review({ id, worked_minutes: minutes }), ...over })

  it('대조 id 묶음과 인정 시간이 지금과 같으면 그대로, 같은 분으로 다시 대조해도 id 가 바뀌면 낡음', () => {
    const shifts = [reviewed('a', 180), reviewed('bb', 180, { workDate: '2026-11-04' })]
    const entry = { attendance_review_ids: ['bb', 'a'], recognized_minutes: 360 }
    expect(entryStale(entry, shifts, 'd1', 'daily')).toBe(false)
    const again = [reviewed('a', 180), reviewed('cc', 180, { workDate: '2026-11-04' })]
    expect(entryStale(entry, again, 'd1', 'daily')).toBe(true)
    expect(entryStale({ ...entry, recognized_minutes: 330 }, shifts, 'd1', 'daily')).toBe(true)
  })

  it('취소된 근무·다른 사람의 대조는 묶음에 넣지 않는다', () => {
    const shifts = [reviewed('a', 180), reviewed('x', 60, { state: 'cancelled' }), reviewed('y', 60, { directoryId: 'd2' })]
    expect(entryStale({ attendance_review_ids: ['a'], recognized_minutes: 180 }, shifts, 'd1', 'daily')).toBe(false)
  })
})

describe('사람별 검토 검사', () => {
  const preview = payPreview({ minutes: 600, hourlyRate: 10000, educationMinutes: 0, educationRate: 0, adjustments: [] })
  const ok = { educationMinutes: 0, educationRate: 0, adjustments: [], earnedRevenueWon: 0 }

  it('서버 검사와 같다 — 교육 시간이 있으면 시급, 항목 이름·금액, 공제·자체 수익은 총액 안', () => {
    expect(entryFormError(ok, preview)).toBeNull()
    expect(entryFormError({ ...ok, educationMinutes: 60 }, preview)).toContain('교육 시급')
    expect(entryFormError({ ...ok, adjustments: [{ kind: 'addition', label: ' ', amountWon: 1 }] }, preview)).toContain('이름')
    expect(entryFormError({ ...ok, adjustments: [{ kind: 'addition', label: '수당', amountWon: -1 }] }, preview)).toContain('수당')
    const overDeduct = payPreview({ minutes: 60, hourlyRate: 10000, educationMinutes: 0, educationRate: 0, adjustments: [{ kind: 'deduction', label: '공제', amountWon: 20000 }] })
    expect(entryFormError({ ...ok, adjustments: [{ kind: 'deduction', label: '공제', amountWon: 20000 }] }, overDeduct)).toContain('공제')
    expect(entryFormError({ ...ok, earnedRevenueWon: 100000 }, preview)).toBeNull()
    expect(entryFormError({ ...ok, earnedRevenueWon: 100001 }, preview)).toContain('자체 수익')
    expect(entryFormError({ ...ok, earnedRevenueWon: null }, preview)).toContain('자체 수익')
  })
})

describe('명단·차수·증빙', () => {
  const entry = (directory_id: string, participant_name: string) => ({ directory_id, participant_name }) as HrEntry
  const batch = (revision: number, status: HrBatch['status']) => ({ id: `b${revision}`, revision, status }) as HrBatch

  it('명단마다 검토를 붙이고, 명단 밖 검토는 뒤에 붙인다', () => {
    const rows = rosterRows(
      [
        { id: 'd1', name: '김하나' },
        { id: 'd2', name: '이둘' },
      ],
      [entry('d2', '이둘'), entry('d9', '박끝')],
    )
    expect(rows.map((r) => [r.name, !!r.entry, r.outsideRoster])).toEqual([
      ['김하나', false, false],
      ['이둘', true, false],
      ['박끝', true, true],
    ])
  })

  it('가장 나중 차수와 새 차수 규칙 — 작성·대기 중이면 못 열고, 앞 차수가 있으면 정정 사유', () => {
    expect(latestBatch([batch(1, 'approved'), batch(2, 'returned')])?.revision).toBe(2)
    expect(openBatchRule(null)).toEqual({ allowed: true, needsReason: false })
    expect(openBatchRule(batch(1, 'draft')).allowed).toBe(false)
    expect(openBatchRule(batch(1, 'submitted')).allowed).toBe(false)
    expect(openBatchRule(batch(1, 'returned'))).toEqual({ allowed: true, needsReason: true })
  })

  it('증빙 — 한 줄에 하나, 빈 줄·겹침은 빼고 1~20줄·500자', () => {
    expect(evidenceLines(' 출근부 \n\n교육 대장\n출근부')).toEqual(['출근부', '교육 대장'])
    expect(evidenceError([])).toContain('한 줄')
    expect(evidenceError(Array.from({ length: 21 }, (_, i) => `${i}`))).toContain('20')
    expect(evidenceError(['가'.repeat(501)])).toContain('500')
    expect(evidenceError(['출근부'])).toBeNull()
  })
})
