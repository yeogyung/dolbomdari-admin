// HR 설정 유틸 테스트 — 막힌 권한 경고, 권한 표 순서, 줄 수 있는 사람, HR 근무지 경고, 넣을 수 있는 근무지·사업
import { describe, it, expect } from 'vitest'
import type { Program, Worksite } from '../app/types/dbo'
import type { HrAccessRow, HrSetup, HrSetupPerson, HrSetupWorksite } from '../app/types/hr'
import {
  accessViews,
  accessWarning,
  addableWorksites,
  grantCandidates,
  HR_PERMISSION_HINTS,
  HR_PERMISSION_LABELS,
  hrWorksiteWarning,
  programChoicesFor,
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
