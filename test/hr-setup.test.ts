// HR 설정 유틸 테스트 — 막힌 권한 경고, 권한 표 순서, 줄 수 있는 사람, HR 근무지 경고, 넣을 수 있는 근무지·사업
import { describe, it, expect } from 'vitest'
import type { Program, Worksite } from '../app/types/dbo'
import type { HrAccessRow, HrRateSite, HrSetup, HrSetupPerson, HrSetupWorksite } from '../app/types/hr'
import {
  accessViews,
  accessWarning,
  addableWorksites,
  grantCandidates,
  HR_PERMISSION_HINTS,
  HR_PERMISSION_LABELS,
  hrWorksiteWarning,
  programChoicesFor,
  ratesFailure,
  setupRateCell,
} from '../app/utils/hrSetup'

const person = (over: Partial<HrSetupPerson> = {}): HrSetupPerson => ({
  profile_id: 'p1',
  directory_id: 'd1',
  name: '김담당',
  role: 'manager',
  worksite_id: null,
  active: true,
  ...over,
})
const access = (over: Partial<HrAccessRow> = {}): HrAccessRow => ({
  id: 'a1',
  institution_id: 'i1',
  profile_id: 'p1',
  worksite_id: 'w1',
  permission: 'operator',
  ...over,
})
const site = (over: Partial<HrSetupWorksite> = {}): HrSetupWorksite => ({
  worksite_id: 'w1',
  institution_id: 'i1',
  program_id: 'g1',
  enabled: true,
  worksite_name: '청춘식당',
  worksite_status: 'active',
  worksite_program_id: null,
  program_name: '공동체사업단',
  program_status: 'active',
  ...over,
})

describe('막힌 권한 경고 — 서버 판정이 막는 경우', () => {
  it('종료·없는 계정, 수요처 계정의 급여 관리자 권한, 근무지가 바뀐 수요처', () => {
    expect(accessWarning(access(), person())).toBeNull()
    expect(accessWarning(access(), person({ active: false }))).toContain('종료')
    expect(accessWarning(access(), undefined)).toContain('종료')
    expect(accessWarning(access({ permission: 'payroll_manager', worksite_id: null }), person())).toBeNull()
    expect(accessWarning(access({ permission: 'payroll_manager', worksite_id: null }), person({ role: 'master' }))).toBeNull()
    expect(accessWarning(access({ permission: 'payroll_manager', worksite_id: null }), person({ role: 'worksite' }))).toContain('급여 관리자')
    expect(accessWarning(access(), person({ role: 'worksite', worksite_id: 'w1' }))).toBeNull()
    expect(accessWarning(access(), person({ role: 'worksite', worksite_id: 'w2' }))).toContain('거두세요')
  })

  it('권한 표 — 기관, 담당·급여 관리자, 근무지, 이름 순이고 이름을 붙인다', () => {
    const setup: HrSetup = {
      institutions: [
        { id: 'i1', name: '나래센터', created_at: '' },
        { id: 'i2', name: '가람센터', created_at: '' },
      ],
      worksites: [site(), site({ worksite_id: 'w2', worksite_name: '가람카페', institution_id: 'i2' })],
      access: [
        access({ id: 'x1', permission: 'payroll_manager', worksite_id: null }),
        access({ id: 'x2' }),
        access({ id: 'x3', institution_id: 'i2', worksite_id: 'w2', profile_id: 'p2' }),
      ],
      people: [person({ role: 'master' }), person({ profile_id: 'p2', name: '이수요', role: 'worksite', worksite_id: 'w2' })],
    }
    const views = accessViews(setup)
    expect(views.map((v) => [v.institutionName, v.permission, v.worksiteName, v.personName])).toEqual([
      ['가람센터', 'operator', '가람카페', '이수요'],
      ['나래센터', 'operator', '청춘식당', '김담당'],
      ['나래센터', 'payroll_manager', null, '김담당'],
    ])
    expect(views.every((v) => v.warning === null)).toBe(true)
  })
})

describe('권한 이름', () => {
  it('권한은 근무지 담당과 급여 관리자 두 가지뿐이다', () => {
    expect(HR_PERMISSION_LABELS).toEqual({ operator: '근무지 담당', payroll_manager: '급여 관리자' })
    expect(Object.keys(HR_PERMISSION_HINTS)).toEqual(['operator', 'payroll_manager'])
  })
})

describe('줄 수 있는 사람', () => {
  const people = [
    person({ profile_id: 'm', name: '마스터', role: 'master' }),
    person({ profile_id: 'g', name: '담당', role: 'manager' }),
    person({ profile_id: 's1', name: '수요1', role: 'worksite', worksite_id: 'w1' }),
    person({ profile_id: 's2', name: '수요2', role: 'worksite', worksite_id: 'w2' }),
    person({ profile_id: 'x', name: '종료', role: 'master', active: false }),
  ]

  it('담당은 담당자·운영관리자와 그 근무지 수요처, 급여 관리자는 담당자·운영관리자, 종료 계정은 빼고', () => {
    expect(grantCandidates(people, 'operator', 'w1').map((c) => c.value)).toEqual(['m', 'g', 's1'])
    expect(grantCandidates(people, 'operator', null).map((c) => c.value)).toEqual(['m', 'g'])
    expect(grantCandidates(people, 'payroll_manager', null).map((c) => c.value)).toEqual(['m', 'g'])
  })
})

describe('HR 근무지', () => {
  it('경고 — 종료된 근무지·사업, 근무지 사업과 다른 HR 사업', () => {
    expect(hrWorksiteWarning(site())).toBeNull()
    expect(hrWorksiteWarning(site({ worksite_program_id: 'g1' }))).toBeNull()
    expect(hrWorksiteWarning(site({ worksite_status: 'ended' }))).toContain('근무지')
    expect(hrWorksiteWarning(site({ program_status: 'ended' }))).toContain('사업')
    expect(hrWorksiteWarning(site({ worksite_program_id: 'g2' }))).toContain('달라')
  })

  it('넣을 수 있는 근무지는 운영 중이고 아직 HR 이 아닌 곳, 사업은 근무지에 적힌 것 하나', () => {
    const ws = [
      { id: 'w1', name: '청춘식당', status: 'active', program_id: null },
      { id: 'w3', name: '하늘카페', status: 'active', program_id: 'g2' },
      { id: 'w4', name: '가람공방', status: 'ended', program_id: null },
      { id: 'w5', name: '나무공방', status: 'active', program_id: null },
    ] as Worksite[]
    expect(addableWorksites(ws, [site()]).map((w) => w.id)).toEqual(['w5', 'w3'])
    const programs = [
      { id: 'g1', name: '공동체', status: 'active' },
      { id: 'g2', name: '시장형', status: 'active' },
      { id: 'g3', name: '끝난 사업', status: 'ended' },
    ] as Program[]
    expect(programChoicesFor(ws[1], programs).map((p) => p.id)).toEqual(['g2'])
    expect(programChoicesFor(ws[0], programs).map((p) => p.id)).toEqual(['g1', 'g2'])
  })
})

describe('HR 근무지 이번 달 시급 칸', () => {
  const rate = (worksiteId: string, won10: number | null): HrRateSite => ({
    worksiteId,
    worksiteName: '청춘식당',
    current: won10 === null ? null : { id: 'r1', hourlyRateWon: won10, reason: '기관 승인', setBy: 'p1', setAt: '2026-12-01T00:00:00Z' },
    history: [],
  })
  const w = site()

  it('읽는 중이면 자리만 둔다', () => {
    expect(setupRateCell(w, undefined)).toEqual({ text: '…', tone: 'muted' })
  })

  it('시급이 있으면 금액, 없으면 미설정', () => {
    expect(setupRateCell(w, { sites: [rate(w.worksite_id, 10320)] })).toEqual({ text: '10,320원', tone: 'value' })
    expect(setupRateCell(w, { sites: [rate(w.worksite_id, null)] })).toEqual({ text: '미설정', tone: 'warn' })
  })

  it('꺼진 근무지와 목록에 없는 근무지는 「—」 — `rates` 는 켜진 근무지만 준다', () => {
    expect(setupRateCell(site({ enabled: false }), { sites: [rate(w.worksite_id, 10320)] })).toEqual({ text: '—', tone: 'muted' })
    expect(setupRateCell(w, { sites: [rate('other', 10320)] })).toEqual({ text: '—', tone: 'muted' })
  })

  it('기관을 못 읽으면 까닭을 가른다 — 급여 관리자가 아니면 「급여 관리자만」, 그 밖은 「못 읽음」', () => {
    expect(setupRateCell(w, { error: 'forbidden' })).toEqual({ text: '급여 관리자만', tone: 'muted' })
    expect(setupRateCell(w, { error: 'failed' })).toEqual({ text: '못 읽음', tone: 'warn' })
  })

  it('권한 없음은 서버 코드나 403 으로 안다', () => {
    expect(ratesFailure({ data: { error: 'hr_forbidden' } })).toBe('forbidden')
    expect(ratesFailure({ status: 403 })).toBe('forbidden')
    expect(ratesFailure({ statusCode: 500 })).toBe('failed')
    expect(ratesFailure(new Error('network'))).toBe('failed')
  })
})

// HR QA 2026-12-14 49행 — 권한 주기 목록과 권한 표에 「운영관리자 · 운영관리자」가 똑같이 두 줄 나와 누구인지 몰랐다
describe('동명 계정 구분', () => {
  const twins = [
    person({ profile_id: 'a', name: '운영관리자', role: 'master', phone_tail: '1111' }),
    person({ profile_id: 'b', name: '운영관리자', role: 'master', phone_tail: '2222' }),
  ]

  it('권한 줄 사람 — 이름 뒤에 전화번호 뒤 4자리', () => {
    expect(grantCandidates(twins, 'payroll_manager', null).map((c) => c.label)).toEqual([
      '운영관리자 (1111) · 운영관리자',
      '운영관리자 (2222) · 운영관리자',
    ])
    expect(grantCandidates([person()], 'payroll_manager', null)[0]!.label).toBe('김담당 · 담당자')
  })

  it('권한 표 — 이름 뒤에 전화번호 뒤 4자리', () => {
    const views = accessViews({
      institutions: [{ id: 'i1', name: '기관', created_at: '2026-12-01' }],
      worksites: [],
      access: [access({ id: 'x', profile_id: 'b', worksite_id: null, permission: 'payroll_manager' })],
      people: twins,
    })
    expect(views[0]!.personName).toBe('운영관리자 (2222)')
  })
})
