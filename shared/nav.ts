// 통합 어드민 좌측 네비게이션 정의 — 앱별(구인구직 / 시니어) 섹션·항목
import { TABLE_LIST } from './tables'

export interface NavItem {
  label: string
  icon: string
  to: string
}
export interface NavSection {
  label?: string
  items: NavItem[]
}
export interface AppNav {
  key: 'jobs' | 'senior'
  label: string
  icon: string
  home: string
  sections: NavSection[]
}

// 구인구직 앱 테이블 아이콘 (lucide)
const JOB_ICONS: Record<string, string> = {
  users: 'i-lucide-users',
  organization_manager: 'i-lucide-id-card',
  organization: 'i-lucide-building-2',
  jobs: 'i-lucide-briefcase',
  notices: 'i-lucide-megaphone',
}

// 구인구직 앱 — 레지스트리(TABLE_LIST) 기반 동적 생성
function jobsApp(): AppNav {
  const crud = TABLE_LIST.filter((t) => t.mode === 'crud' && !t.hideInNav)
  const log = TABLE_LIST.filter((t) => t.mode === 'log' && !t.hideInNav)
  return {
    key: 'jobs',
    label: '구인구직',
    icon: 'i-lucide-briefcase',
    home: '/',
    sections: [
      { items: [{ label: '대시보드', icon: 'i-lucide-layout-dashboard', to: '/' }] },
      {
        label: '데이터 관리',
        items: crud.map((t) => ({
          label: t.label,
          icon: JOB_ICONS[t.name] || 'i-lucide-table',
          to: `/${t.name}`,
        })),
      },
      {
        label: '로그',
        items: log.map((t) => ({
          label: t.label,
          icon: 'i-lucide-scroll-text',
          to: `/${t.name}`,
        })),
      },
    ],
  }
}

/**
 * 출결 조정 요청(QA 2026-11-02 PARTNER-02) — 담당자·master 가 확정·반려한다. 메뉴에 기다림 수를 붙인다(`AppSidebar`).
 * 수요처는 이 메뉴 없이 출퇴근 기록의 「내 요청」 탭으로 본다
 */
export const ATTENDANCE_REQUESTS_PATH = '/senior/attendance-requests'
/** 근무표 — 사이드바가 이 메뉴에 기다리는 휴가 신청 수를 붙인다 */
export const ROSTER_PATH = '/senior/roster'

/**
 * HR(근무·급여, 2026-12-05). 권한은 둘이다 — 근무지 담당(operator)은 근무지 하나, 급여 관리자(payroll_manager)는 기관 전체(운영관리자·담당자만)다.
 * 기획서대로(2026-12-06) 새 메뉴는 「급여」의 개인별 월 급여뿐이다. 출결 확인은 출퇴근 기록 탭, 근무일 변경은 근무표 탭,
 * 현장별 월 시급은 근무지 상세의 「월 시급」으로 기존 메뉴 안에 있다. 개인별 월 급여는 급여 관리자 몫이라 담당자에게만 열고
 * 수요처에는 막는다. 설정은 master 만 한다
 */
export const HR_PAYROLL_PATH = '/senior/hr/payroll'

/** 출근부 — master·담당자만. 서버가 맡은 근무지로 좁히고 수요처는 막는다. 화면은 아래 주소(`/book`)라 이 주소로 메뉴 강조가 걸린다 */
export const TIMESHEET_PATH = '/senior/timesheet'

// 시니어 출퇴근·채팅 앱 — dbo-admin API 연동
const seniorApp: AppNav = {
  key: 'senior',
  label: '시니어 출퇴근',
  icon: 'i-lucide-users-round',
  home: '/senior',
  sections: [
    { items: [{ label: '대시보드', icon: 'i-lucide-layout-dashboard', to: '/senior' }] },
    {
      label: '운영',
      items: [
        { label: '명부 관리', icon: 'i-lucide-users', to: '/senior/workers' },
        { label: '근무지·수요처', icon: 'i-lucide-building-2', to: '/senior/worksites' },
        { label: '근무표', icon: 'i-lucide-calendar-days', to: ROSTER_PATH },
        { label: '출퇴근 기록', icon: 'i-lucide-clock', to: '/senior/attendance' },
        { label: '출근부', icon: 'i-lucide-table-2', to: TIMESHEET_PATH },
        { label: '조정 요청', icon: 'i-lucide-clipboard-check', to: ATTENDANCE_REQUESTS_PATH },
        { label: '휴무 관리', icon: 'i-lucide-calendar-off', to: '/senior/holidays' },
        { label: '리포트', icon: 'i-lucide-chart-column', to: '/senior/reports' },
      ],
    },
    {
      label: '급여',
      items: [
        { label: '개인별 월 급여', icon: 'i-lucide-wallet', to: HR_PAYROLL_PATH },
        { label: 'HR 설정', icon: 'i-lucide-settings-2', to: '/senior/hr/setup' },
      ],
    },
    {
      label: '소통',
      items: [
        { label: '공지·미열람 관리', icon: 'i-lucide-megaphone', to: '/senior/notices' },
        { label: '채팅방', icon: 'i-lucide-message-square', to: '/senior/chat' },
        { label: 'FAQ 관리', icon: 'i-lucide-circle-help', to: '/senior/faqs' },
        { label: 'AI 문서 관리', icon: 'i-lucide-file-text', to: '/senior/documents' },
      ],
    },
    {
      label: '설정',
      items: [
        { label: '사업 관리', icon: 'i-lucide-layers', to: '/senior/programs' },
        { label: '계정·권한', icon: 'i-lucide-shield-check', to: '/senior/accounts' },
      ],
    },
  ],
}

/** 어드민 롤 — server/utils/admin.ts 의 AdminRole 과 같은 값이다 */
export type NavRole = 'master' | 'worksite' | 'org' | 'manager'

/**
 * 롤이 볼 수 있는 메뉴만 남긴다.
 *
 * **화면을 가리는 것은 편의일 뿐 보안이 아니다.** 실제 차단은 서버가
 * assertTableAccess·applyRoleScope 로 한다. 여기서 숨겨도 주소를 직접 치면
 * 요청은 가고, 거기서 404/403 이 난다.
 */
export function getApps(role: NavRole = 'master'): AppNav[] {
  if (role === 'master') return [jobsApp(), seniorApp]

  if (role === 'org') {
    // 기관 관리자 — 구인구직의 종사자·기관만
    const allowed = new Set(['/users', '/organization'])
    const jobs = jobsApp()
    return [
      {
        ...jobs,
        sections: jobs.sections
          .map((s) => ({ ...s, items: s.items.filter((i) => allowed.has(i.to)) }))
          .filter((s) => s.items.length > 0),
      },
    ]
  }

  // 담당자(사회복지사) — 맡은 수요처의 대시보드·명부·근무지·근무표·출퇴근 기록·조정 요청·휴무 관리·리포트·공지·채팅·FAQ·AI 문서·월 급여
  if (role === 'manager') return [seniorOnly([...MANAGER_EXACT_PATHS, ...MANAGER_PATHS], '/senior/attendance')]

  // 수요처 담당자 — 근무지·근무표(읽기만)·출퇴근 기록. 첫 화면은 오늘 출결이다(QA 2026-11-02 PARTNER-04)
  return [seniorOnly(WORKSITE_PATHS, '/senior/attendance')]
}

/**
 * 담당자에게 연 화면(아래 주소까지). 메뉴와 라우트 가드(`middleware/auth.global.ts`)가 같은 목록을 쓴다.
 * 휴무 관리(2026-10-27)·조정 요청(2026-11-04, QA PARTNER-02)은 서버가 맡은 근무지로 범위를 좁힌다.
 * 공지(QA 2026-11-07 MGR-01)는 작성·보낸 공지 상세, FAQ(MGR-05)는 목록·상세(읽기)·등록 — 앱과 같은 API·권한이다.
 */
// 개인별 월 급여는 아래 개인 급여 상세(`/senior/hr/payroll/person`)까지 연다
const MANAGER_PATHS = ['/senior/attendance', ATTENDANCE_REQUESTS_PATH, '/senior/holidays', '/senior/notices', '/senior/faqs', HR_PAYROLL_PATH, TIMESHEET_PATH]

/**
 * 담당자에게 **그 주소 하나만** 연 화면 — 맡은 근무지 대시보드·월별 리포트(QA 2026-11-07 MGR-03 · MGR-04, 결정 D4).
 * `/senior` 는 시니어 앱 모든 주소의 앞부분이라 `allows` 로 열면 명부·계정·공지까지 열린다. 리포트도 아래 주소는 열지 않는다
 */
const MANAGER_EXACT_PATHS = [
  '/senior',
  '/senior/reports',
  // 명부·근무지(2026-11-11) — 맡은 근무지만 읽기. 명부 상세는 master 전용 API(명부 상세·수정·배정)를 불러 열지 않는다(근무지 상세는 아래 `MANAGER_DETAIL_PATHS`)
  '/senior/workers',
  '/senior/worksites',
  // 근무표(QA SHIFT-08) · 채팅(MGR-02 · ACCT-03, 결정 D35 — 본인이 든 방만) · AI 문서 목록·올리기(MGR-05). 문서 상세·버전은 master 몫이다
  '/senior/roster',
  '/senior/chat',
  '/senior/documents',
  '/senior/documents/new',
]

/**
 * 담당자에게 **바로 아래 한 단계**(`/주소/<id>`)만 연 화면 — 근무지 상세(2026-12-07). 급여 관리자인 담당자가 월 시급 카드를 연다.
 * 급여 관리 근무지인지는 화면이 다시 보고, 시급 읽기·저장은 서버가 급여 관리자 권한으로 막는다
 */
const MANAGER_DETAIL_PATHS = ['/senior/worksites']

/** 연 화면 아래에서도 담당자에게 막는 주소 — 문자 실패 모아 보기는 전체 발송 기록이라 master 몫이다 */
const MANAGER_DENIED = ['/senior/notices/sms']

/** 담당자가 이 경로에 들어갈 수 있는가. 접두만 같은 다른 경로(`/senior/holidays-x`)는 막는다 */
export function managerAllows(path: string): boolean {
  if (allows(MANAGER_DENIED, path)) return false
  return (
    allows(MANAGER_PATHS, path) ||
    MANAGER_EXACT_PATHS.some((p) => path === p || path === `${p}/`) ||
    MANAGER_DETAIL_PATHS.some((p) => /^[^/]+\/?$/.test(path.startsWith(`${p}/`) ? path.slice(p.length + 1) : ''))
  )
}

/**
 * 수요처 담당자에게 연 화면. 메뉴와 라우트 가드가 같은 목록을 쓴다.
 *
 * **주소를 직접 쳐도 막는다**(QA 2026-11-02 PARTNER-03). 메뉴만 숨겼더니 명부 관리·계정 화면이
 * 「등록된 … 없습니다」 빈 화면으로 열렸다. 데이터는 서버가 막지만 화면이 이유 없이 비어 보인다.
 * 메뉴 순서가 곧 이 배열 순서다 — 시니어 앱 메뉴 정의 순서를 따른다.
 */
const WORKSITE_PATHS = ['/senior/worksites', '/senior/roster', '/senior/attendance']

/** 수요처 담당자가 이 경로에 들어갈 수 있는가 */
export function worksiteAllows(path: string): boolean {
  return allows(WORKSITE_PATHS, path)
}

/**
 * 사이드바의 HR 메뉴를 이 롤·HR 권한 행으로 보일지(R21). `access` 가 null 이면 아직 모르거나 못 읽은 것이라 숨기지 않는다 —
 * 못 읽었다고 일을 막지 않는다(수요처의 개인별 월 급여만 권한과 상관없이 늘 숨긴다. 가드가 막는다).
 * 개인별 월 급여는 담당자가 급여 관리자 행이 있을 때만 보인다. master·기관 관리자는 메뉴 목록이 정한 그대로다
 */
export function hrMenuVisible(role: NavRole, to: string, access: { permission: string }[] | null): boolean {
  if (to !== HR_PAYROLL_PATH) return true
  if (role === 'worksite') return false
  if (role !== 'manager' || access === null) return true
  return access.some((a) => a.permission === 'payroll_manager')
}

/**
 * 근무표의 「근무일 변경」·출퇴근 기록의 「출결 확인」 탭을 보일지(R21). 담당자·수요처는 근무지 담당 또는 급여 관리자 행이
 * 있을 때만이다. master 는 늘 보인다(권한 행이 없으면 탭 안에서 「HR 설정」을 안내한다). 권한을 아직 모르거나 못 읽었으면(null)
 * 보인다 — 못 읽었다고 일을 막지 않는다
 */
export function hrWorkVisible(role: NavRole, access: { permission: string }[] | null): boolean {
  if (role === 'master') return true
  if (role !== 'manager' && role !== 'worksite') return false
  return access === null || access.some((a) => a.permission === 'operator' || a.permission === 'payroll_manager')
}

/**
 * 이 롤이 이 주소에 들어갈 수 있는가 — 라우트 가드(`middleware/auth.global.ts`)는 이것 하나만 본다.
 * 담당자·수요처는 연 화면 목록으로만, 기관 관리자는 전체 집계 화면(대시보드·리포트)만 막는다(예전 가드 그대로).
 * 대시보드·리포트를 master 전용으로 따로 막던 검사가 담당자 목록보다 먼저 걸려, 목록에 넣어도 열리지 않았다(결정 D4)
 */
export function roleAllows(role: NavRole, path: string): boolean {
  if (role === 'master') return true
  if (role === 'manager') return managerAllows(path)
  if (role === 'worksite') return worksiteAllows(path)
  return !(path === '/' || path === '/senior' || path.startsWith('/senior/reports'))
}

/**
 * 휴대폰 폭에서 여는 화면(QA 2026-11-02 MOBILE-02, 결정 F7). 나머지 메뉴는 「PC에서만 이용」으로 두고,
 * 주소로 들어오면 「PC에서 이용해 주세요」 안내를 그린다(`AdminShell`).
 *
 * **롤 규칙과 따로 본다.** 롤이 막은 화면은 라우트 가드가 먼저 돌려보낸다. 이 목록은 그 위에 폭 제한만 더한다.
 */
const PHONE_PATHS = ['/senior/attendance']

/** 휴대폰 폭에서 이 경로를 열 수 있는가 */
export function phoneAllows(path: string): boolean {
  return allows(PHONE_PATHS, path)
}

/**
 * 휴대폰 폭이 아닌 폭 — Tailwind `sm`(40rem = 640px) 이상. 휴대폰 카드(`DataTable` 의 `sm:` 클래스)와 같은 경계다.
 * 세로 휴대폰은 430px 안팎이다. 셸의 햄버거 전환(`lg` 1024px)이나 `md`(768px)를 쓰면 1366px 노트북 반쪽 창(683px)과
 * 아이패드 미니 세로(744px)까지 「PC에서 이용해 주세요」가 된다.
 */
export const PC_MEDIA = '(min-width: 40rem)'

/** 휴대폰 폭 안내 화면의 바로가기 — 이 롤의 메뉴 가운데 휴대폰에서 열리는 첫 화면. 없으면 null(기관 관리자) */
export function phoneHome(role: NavRole): string | null {
  for (const app of getApps(role)) {
    for (const section of app.sections) {
      const item = section.items.find((i) => phoneAllows(i.to))
      if (item) return item.to
    }
  }
  return null
}

function allows(paths: string[], path: string): boolean {
  return paths.some((p) => path === p || path.startsWith(`${p}/`))
}

/** 시니어 앱에서 허용한 메뉴만 남긴다. home 은 남긴 메뉴 중 하나여야 한다. */
function seniorOnly(paths: string[], home: string): AppNav {
  const allowed = new Set(paths)
  return {
    ...seniorApp,
    home,
    sections: seniorApp.sections
      .map((s) => ({ ...s, items: s.items.filter((i) => allowed.has(i.to)) }))
      .filter((s) => s.items.length > 0),
  }
}

// 현재 경로로 활성 앱 판별
export function appKeyForPath(path: string): AppNav['key'] {
  return path.startsWith('/senior') ? 'senior' : 'jobs'
}
