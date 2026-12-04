// HR 설정 화면 유틸 — 권한 행 표기·경고(막힌 권한), 줄 수 있는 사람, HR 에 넣을 수 있는 근무지·사업
import type { Program, Worksite } from '~/types/dbo'
import type { HrAccessRow, HrPermission, HrSetup, HrSetupPerson, HrSetupWorksite } from '~/types/hr'

export const HR_PERMISSION_LABELS: Record<HrPermission, string> = {
  operator: '담당',
  approver: '급여 승인',
  accountant: '회계',
}

export const HR_PERMISSION_HINTS: Record<HrPermission, string> = {
  operator: '근무지 하나의 근무일 변경·출결 대조·급여 작성. 담당자·수요처·운영관리자 계정',
  approver: '기관의 급여 차수 승인·반려. 운영관리자 계정만',
  accountant: '기관의 지급 확인·명세서 게시. 운영관리자 계정만',
}

const PERSON_ROLE_LABELS: Record<HrSetupPerson['role'], string> = {
  master: '운영관리자',
  manager: '담당자',
  worksite: '수요처',
}

export type AccessView = {
  id: string
  institutionId: string
  institutionName: string
  permission: HrPermission
  worksiteName: string | null
  personName: string
  personRole: string
  /** 권한 행은 있지만 서버 판정이 막는 까닭. 없으면 null */
  warning: string | null
}

/**
 * 권한 행이 실제로 쓰이는가 — 서버 판정(`dbo_hr_internal.actor` · `require_permission`)이 막는 경우를 미리 알린다.
 * 수요처 계정은 줄 때 자기 근무지만 담당으로 받는데, 그 뒤 계정의 근무지가 바뀌면 예전 근무지 권한이 남는다(서버 노트 S5)
 */
export function accessWarning(row: HrAccessRow, person: HrSetupPerson | undefined): string | null {
  if (!person || !person.active) return '종료됐거나 역할이 바뀐 계정입니다. HR 처리가 막혀 있습니다.'
  if (row.permission !== 'operator' && person.role !== 'master') return '운영관리자 계정이 아니라 막혀 있습니다.'
  if (row.permission === 'operator' && person.role === 'worksite' && person.worksite_id !== row.worksite_id) {
    return '수요처 계정의 근무지가 바뀌었습니다. 예전 근무지 권한이니 거두세요.'
  }
  return null
}

/** 권한 표 — 기관·권한·근무지·이름 순 */
export function accessViews(setup: HrSetup): AccessView[] {
  const people = new Map(setup.people.map((p) => [p.profile_id, p]))
  const institutions = new Map(setup.institutions.map((i) => [i.id, i.name]))
  const sites = new Map(setup.worksites.map((w) => [w.worksite_id, w.worksite_name]))
  const order: Record<HrPermission, number> = { operator: 0, approver: 1, accountant: 2 }
  return setup.access
    .map((row) => {
      const person = people.get(row.profile_id)
      return {
        id: row.id,
        institutionId: row.institution_id,
        institutionName: institutions.get(row.institution_id) ?? '—',
        permission: row.permission,
        worksiteName: row.worksite_id ? (sites.get(row.worksite_id) ?? '—') : null,
        personName: person?.name ?? '알 수 없는 계정',
        personRole: person ? PERSON_ROLE_LABELS[person.role] : '—',
        warning: accessWarning(row, person),
      }
    })
    .sort(
      (a, b) =>
        a.institutionName.localeCompare(b.institutionName, 'ko') ||
        order[a.permission] - order[b.permission] ||
        (a.worksiteName ?? '').localeCompare(b.worksiteName ?? '', 'ko') ||
        a.personName.localeCompare(b.personName, 'ko'),
    )
}

/**
 * 이 권한을 줄 수 있는 사람. 서버 거절 조건과 같다 — active 계정, 담당은 담당자·수요처·운영관리자(수요처는 그 근무지 사람만),
 * 승인·회계는 운영관리자
 */
export function grantCandidates(
  people: HrSetupPerson[],
  permission: HrPermission,
  worksiteId: string | null,
): { label: string; value: string }[] {
  return people
    .filter((p) => {
      if (!p.active) return false
      if (permission !== 'operator') return p.role === 'master'
      return p.role !== 'worksite' || (worksiteId !== null && p.worksite_id === worksiteId)
    })
    .map((p) => ({ label: `${p.name} · ${PERSON_ROLE_LABELS[p.role]}`, value: p.profile_id }))
}

/** HR 근무지가 처리될 수 없는 까닭(서버 `dbo_hr_internal.site` 가 막는 조합). 없으면 null. 꺼짐은 따로 보인다 */
export function hrWorksiteWarning(w: HrSetupWorksite): string | null {
  if (w.worksite_status !== 'active') return '종료된 근무지입니다.'
  if (w.program_status !== 'active') return '종료된 사업입니다.'
  if (w.worksite_program_id && w.worksite_program_id !== w.program_id) {
    return '근무지에 적힌 사업이 HR 사업과 달라 HR 처리가 막혀 있습니다.'
  }
  return null
}

/** HR 에 넣을 수 있는 근무지 — 운영 중이고 아직 HR 근무지가 아닌 곳 */
export function addableWorksites(worksites: Worksite[], hr: HrSetupWorksite[]): Worksite[] {
  const taken = new Set(hr.map((w) => w.worksite_id))
  return worksites
    .filter((w) => w.status === 'active' && !taken.has(w.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
}

/** 그 근무지에 고를 수 있는 사업 — 근무지에 사업이 적혀 있으면 그것 하나(서버가 다른 사업을 400 으로 막는다) */
export function programChoicesFor(worksite: Worksite | undefined, programs: Program[]): Program[] {
  const active = programs.filter((p) => p.status === 'active')
  if (!worksite?.program_id) return active
  return active.filter((p) => p.id === worksite.program_id)
}
