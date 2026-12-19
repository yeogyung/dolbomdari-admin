// 시니어 어드민 공용 포맷·라벨 유틸 — 요일·출결 상태·시간(Asia/Seoul) 표기
import type { Assignment, AttendanceRecord, AttendanceShift, LifeStatus } from '~/types/dbo'

/**
 * 출결 목록 행에서 출결 기록을 꺼낸다.
 *
 * **응답의 attendance 는 배열이 아니라 객체(기록이 없으면 null)다.** dbo_attendance.shift_id
 * 에 unique 제약이 있어서 PostgREST 가 이 조인을 to-one 으로 판정하고 배열 대신 단일 객체를
 * 내려 준다(2026-09-17 실측). 배열로 읽으면 QR 출퇴근이 DB 에 멀쩡히 들어와 있어도
 * 출근·퇴근·상태 칸이 조용히 전부 빈 채로 보인다.
 */
export function attendanceOf(
  shift: Pick<AttendanceShift, 'attendance'>,
): AttendanceRecord | null {
  return shift.attendance ?? null
}

/** ISO-8601 요일 번호 (1=월 … 7=일) */
export const WEEKDAYS: { value: number; label: string }[] = [
  { value: 1, label: '월' },
  { value: 2, label: '화' },
  { value: 3, label: '수' },
  { value: 4, label: '목' },
  { value: 5, label: '금' },
  { value: 6, label: '토' },
  { value: 7, label: '일' },
]

/** 요일 빠른 선택(QA 2026-11-07 SHIFT-01). 누르면 고른 요일을 이 묶음으로 바꾼다 — 평일 배정에 다섯 번 누르던 것을 한 번에 */
export const WEEKDAY_PRESETS: { label: string; days: number[] }[] = [
  { label: '평일', days: [1, 2, 3, 4, 5] },
  { label: '매일', days: [1, 2, 3, 4, 5, 6, 7] },
  { label: '주말', days: [6, 7] },
]

/** 고른 요일이 그 묶음과 같은가(순서 무관) — 빠른 선택 버튼을 눌린 모양으로 보인다 */
export function sameWeekdays(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((d) => b.includes(d))
}

export function weekdaysLabel(days: number[] | null | undefined): string {
  if (!days?.length) return '—'
  return [...days]
    .sort((a, b) => a - b)
    .map((d) => WEEKDAYS.find((w) => w.value === d)?.label ?? d)
    .join('·')
}

/**
 * 출결 상태 코드.
 *
 * **서버·앱이 실제로 쓰는 값에 맞췄다.** 2026-09-06 에 운영 DB 를 실측했다 —
 * present 204 · absent 11 · late 9 · excused 6 이고 checked_in · checked_out 은 0건이다.
 * 서버의 QR 출퇴근이 status='present' 를 쓰고(check-in · check-out 모두),
 * 담당자 대리 기록(PATCH /dbo/attendance/{shiftId})이 late · absent · excused 를 받는다.
 *
 * 예전 어휘(checked_in · checked_out)는 이 화면에만 있어서 present 와 excused 가
 * 라벨을 못 찾고 코드 그대로 표시됐다.
 *
 * 출근·퇴근 시각은 status 가 아니라 started_at · ended_at 로 구분한다 —
 * 「퇴근」이 별도 상태가 아니라 ended_at 이 찼는지의 문제다.
 */
export const ATTENDANCE_STATUSES = [
  { value: 'present', label: '출근' },
  { value: 'late', label: '지각' },
  { value: 'absent', label: '결석' },
  { value: 'excused', label: '인정 결석' },
] as const

export function attendanceLabel(status: string | null | undefined): string {
  if (!status) return '미기록'
  return ATTENDANCE_STATUSES.find((s) => s.value === status)?.label ?? status
}

export function attendanceTone(status: string | null | undefined): 'green' | 'red' | 'amber' | 'blue' | 'gray' {
  switch (status) {
    case 'present':
      return 'green'
    case 'late':
      return 'amber'
    case 'absent':
      return 'red'
    // 인정 결석은 결석과 뜻이 다르다. 사전 연락된 것이라 붉게 칠하지 않는다.
    case 'excused':
      return 'gray'
    default:
      return 'gray'
  }
}

export function lifeStatusLabel(status: LifeStatus | string): string {
  return status === 'active' ? '활성' : status === 'ended' ? '종료' : status
}

export function lifeStatusTone(status: LifeStatus | string): 'green' | 'gray' {
  return status === 'active' ? 'green' : 'gray'
}

export const ROLE_LABELS: Record<string, string> = {
  senior: '시니어',
  manager: '담당자',
  worksite: '수요처',
  master: '운영관리자',
}

/** 'HH:MM:SS' → 'HH:MM' */
export function hhmm(time: string | null | undefined): string {
  if (!time) return '—'
  return time.slice(0, 5)
}

/**
 * 근무시간 — 목업 W4 의 「3시간 58분」 칸.
 *
 * 출근·퇴근 시각의 차이로만 낸다. 예정 시간(planned)이 아니라 실제 기록이다.
 * 퇴근 전이면 아직 확정된 값이 없으므로 빈 값을 낸다 — 0분으로 쓰면
 * 근무하지 않은 것처럼 보인다.
 */
export function workedDuration(
  startedAt: string | null | undefined,
  endedAt: string | null | undefined,
): string {
  if (!startedAt || !endedAt) return '—'
  const ms = new Date(endedAt).getTime() - new Date(startedAt).getTime()
  if (Number.isNaN(ms) || ms < 0) return '—'
  return durationText(Math.round(ms / 60000))
}

/** 분 → 「3시간 58분」 */
function durationText(mins: number): string {
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (h === 0) return `${m}분`
  return `${h}시간 ${String(m).padStart(2, '0')}분`
}

/**
 * 출결 행의 근무시간. **자동 퇴근(QA 412 · D48)은 배정 시간을 인정한다** — 늦게 와도 배정 그대로.
 * 서버 리포트 `workedMinutesOf`(`_domain/adminReport.ts`)와 같은 규칙이다. 끝이 시작보다 이르면 밤을 넘긴다.
 * 닫힌 뒤 결석·인정 결석으로 바뀐 행은 배정 시간을 주지 않는다.
 */
export function shiftWorkedDuration(
  shift: { planned_start: string; planned_end: string },
  rec:
    | { status?: string; started_at: string | null; ended_at: string | null; auto_ended?: boolean }
    | null
    | undefined,
): string {
  const credited = rec?.status !== 'absent' && rec?.status !== 'excused'
  if (rec?.auto_ended && credited && rec.started_at && rec.ended_at) {
    const minutesOfDay = (t: string) => {
      const [h = 0, m = 0] = t.split(':').map(Number)
      return h * 60 + m
    }
    const planned = minutesOfDay(shift.planned_end) - minutesOfDay(shift.planned_start)
    return durationText(planned > 0 ? planned : planned + 24 * 60)
  }
  return workedDuration(rec?.started_at, rec?.ended_at)
}

/**
 * 「기록 수정」 저장 전 검사(QA 2026-10-14 7번). 칸 이름 → 안내 문구.
 * 시각은 <input type="datetime-local"> 값이라 같은 형식끼리 문자열로 비교된다.
 * 날짜까지 들어 있어 자정을 넘긴 퇴근은 그대로 통과한다.
 *
 * 수정 사유는 선택이다(HR QA 2026-12-14 16행, 운영 요청 — 현장에서 출결만 빨리 고친다). 서버도 선택이고,
 * 비우면 HR 근무지의 출결 확인에 「사유 없는 수정」으로 올라가 담당이 다시 본다(서버 `shift_states` 의 `no_memo`).
 */
export function attendanceEditErrors(form: {
  startedAt: string | null
  endedAt: string | null
}): { endedAt?: string } {
  const errors: { endedAt?: string } = {}
  if (form.startedAt && form.endedAt && form.endedAt <= form.startedAt) {
    errors.endedAt = '퇴근 시각은 출근 시각보다 늦어야 합니다.'
  }
  return errors
}

/**
 * 명부 「앱 연결」 배지(QA 2026-10-14 8번). 판정은 서버가 실제 로그인 기록으로 한다 —
 * 프로필이 있어도 미리 만든 계정이면 미연결이다. 값이 없으면(수요처·조회 실패) 그리지 않는다.
 */
export function appConnectionBadge(entry: {
  app_connected?: boolean | null
}): { label: string; tone: 'green' | 'gray' } | null {
  if (entry.app_connected === true) return { label: '연결됨', tone: 'green' }
  if (entry.app_connected === false) return { label: '미연결', tone: 'gray' }
  return null
}

/**
 * 반복 배정 기간 검사. 칸마다 오류를 돌려준다(빈 객체면 통과).
 *
 * - **시작일은 반드시 넣는다**(QA 2026-11-02 ADM-05). 비워 저장하면 「— ~ 무기한」 배정이 생겼다.
 *   종료일은 비우면 무기한이다.
 * - 종료일이 시작일보다 빠르면 막는다(QA 2026-10-14 5번).
 */
export function assignmentPeriodErrors(
  start: string | null,
  end: string | null,
): { start?: string; end?: string } {
  if (!start) return { start: '시작일을 입력해 주세요.' }
  if (end && end < start) return { end: '종료일은 시작일보다 빠를 수 없습니다.' }
  return {}
}

/** 겹친 배정 한 건(409 assignment_overlap 의 conflicts). 칸 이름은 배정 목록과 같다 */
type OverlapConflict = Pick<Assignment, 'weekdays' | 'start_time' | 'end_time' | 'period_start' | 'period_end'>

/** 배정 표와 같은 표기 — 「월·화 09:00 – 11:00 · 2026-09-01 ~ 무기한」. 여러 명 배정 일괄 삭제 목록도 쓴다 */
export function assignmentLine(a: OverlapConflict): string {
  return `${weekdaysLabel(a.weekdays)} ${hhmm(a.start_time)} – ${hhmm(a.end_time)} · ${a.period_start || '—'} ~ ${a.period_end || '무기한'}`
}

/**
 * 배정 저장을 서버가 거절한 이유(서버 2026-11-04). 그 밖의 오류면 null — 공용 문구(dboErrorMessage)를 쓴다.
 * 옛 서버는 둘 다 내지 않는다.
 *
 * - 400 `period_start_required`(QA 2026-11-02 ADM-05) — 시작일이 없다. 화면 검사가 먼저 막아 보통은 오지 않는다.
 * - 409 `assignment_overlap`(APP-05 · 결정 D6) — 같은 사람·같은 근무지에 요일·시간·기간이 모두 겹치는 배정이 있다.
 *   겹친 배정(`conflicts`)을 한 줄씩 준다.
 */
export function assignmentSaveError(e: any): { message: string; conflicts: string[] } | null {
  const code: string | undefined = e?.data?.error
  if (code === 'period_start_required') return { message: '시작일을 입력해 주세요.', conflicts: [] }
  if (code === 'assignment_overlap') {
    const list: OverlapConflict[] = Array.isArray(e.data.conflicts) ? e.data.conflicts : []
    return { message: '같은 시간에 이미 배정이 있습니다.', conflicts: list.map(assignmentLine) }
  }
  return null
}

/**
 * 명부 상태를 저장했는데 근무 정리만 실패했다(서버 2026-11-04, QA 2026-11-02 ADM-04 · 결정 D4). 500 `shift_sync_failed`.
 * 상태는 이미 바뀌었고, 오늘·내일 근무(종료면 기록 없는 근무를 지우고, 활동이면 다시 만든다)만 못 맞췄다.
 * 같은 상태로 다시 저장하면 서버가 다시 맞춘다. 그 밖의 오류면 null. 옛 서버는 이 오류를 내지 않는다.
 *
 * @param kind 'end' 는 「계약 종료」 버튼 — 종료 뒤에는 그 버튼이 없어 인적사항의 「저장」으로 다시 맞춘다.
 *             'assignment' 는 배정 등록·수정 — 옛 서버도 같은 오류를 낸다. 배정은 이미 저장됐고, 그 배정을 「수정」으로
 *             다시 저장하면 맞춰진다(서버는 자기 자신과 겹침을 보지 않는다). 등록 창에서 다시 누르면 같은 배정이 하나 더 생기거나
 *             (옛 서버) 방금 저장한 배정과 겹친다고 막힌다(새 서버)
 */
export function shiftSyncFailedMessage(e: any, kind: 'save' | 'end' | 'assignment'): string | null {
  if (e?.data?.error !== 'shift_sync_failed') return null
  if (kind === 'assignment') {
    return '배정은 저장됐지만 오늘·내일 근무 정리만 실패했습니다. 목록에서 그 배정의 「수정」을 열어 저장을 한 번 더 누르면 맞춰집니다.'
  }
  return kind === 'end'
    ? '계약은 종료됐지만 오늘·내일 근무 정리만 실패했습니다. 인적사항의 「저장」을 한 번 더 누르면 맞춰집니다.'
    : '상태는 바뀌었지만 오늘·내일 근무 정리만 실패했습니다. 「저장」을 한 번 더 누르면 맞춰집니다.'
}

/**
 * 근무지 목록의 담당자 이름(QA 2026-11-02 PARTNER-05). 서버(2026-11-04)가 목록에 싣는 이름(`care_manager`·`manager`)을
 * 먼저 쓴다 — 수요처 계정은 명부 API(마스터 전용)를 못 불러 이름 대신 긴 id 가 보였다.
 * 칸이 없거나(옛 서버·서버가 이름을 못 읽음) 이름이 비면 예전처럼 명부 목록에서 찾고, 거기도 없으면 id 다.
 */
export function worksiteStaffName(
  person: { name: string | null } | null | undefined,
  list: { id: string; name: string }[],
  id: string | null,
): string {
  if (person?.name) return person.name
  return id ? (list.find((m) => m.id === id)?.name ?? id) : '—'
}

/**
 * 근무지의 수요처 담당자 이름들(QA 438). 서버(2026-12-07)가 목록에 싣는 `contacts` — 그 근무지를 명부 근무지(권한 칸)로
 * 가진 활성 수요처 계정 전원 — 를 그 순서대로 쓴다. 이름이 비면 명부 목록에서 찾고, 거기도 없으면 id 다.
 * 칸이 없으면(옛 서버·서버가 못 읽음) 예전 표시 칸(`manager_directory_id`) 한 명으로 대신한다.
 */
export function worksiteContactNames(
  w: {
    contacts?: { id: string; name: string | null }[]
    manager?: { name: string | null } | null
    manager_directory_id: string | null
  },
  list: { id: string; name: string }[],
): string[] {
  if (w.contacts) return w.contacts.map((c) => worksiteStaffName(c, list, c.id))
  return w.manager_directory_id ? [worksiteStaffName(w.manager, list, w.manager_directory_id)] : []
}

/**
 * 기록 수정 버튼을 낼지.
 *
 * - **수요처 담당자는 고칠 수 없다**(QA 2026-11-02 PARTNER-01, 시안 W10 「수요처는 기록을 수정할 수
 *   없음」). 화면만 막는다 — 서버 API 는 2026-09-22 사용자 지시로 수요처에도 수정을 열어 두었다.
 * - 미래 근무일은 고칠 수 없다(QA 2026-10-14 14번, 사용자 결정: 전부 차단).
 */
export function canEditAttendance(role: string | undefined, workDate: string, today: string): boolean {
  if (role === 'worksite') return false
  return workDate <= today
}

/**
 * 수정 창에서 고친 것이 있는가. 열 때의 값과 지금 값을 칸마다 비교한다.
 * 저장하지 않고 닫을 때 묻는 데 쓴다(QA 2026-11-02 ADM-01).
 */
export function formChanged<T extends Record<string, unknown>>(initial: T, current: T): boolean {
  return (Object.keys(initial) as (keyof T)[]).some((k) => initial[k] !== current[k])
}

/** 운영 일자는 항상 Asia/Seoul 기준 */
export function todaySeoul(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date())
}

export function daysAgoSeoul(days: number): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(
    new Date(Date.now() - days * 86400000),
  )
}

/** ISO 타임스탬프 → 'MM.DD HH:MM' (Asia/Seoul) */
export function fmtStamp(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d)
}

/** ISO 타임스탬프 → 'HH:MM' (Asia/Seoul) */
export function fmtClock(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d)
}

/** ISO → <input type="datetime-local"> 값 (브라우저 로컬 타임존 기준) */
export function toLocalInput(iso: string | null | undefined): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** <input type="datetime-local"> 값 → ISO 문자열 */
export function fromLocalInput(value: string | null | undefined): string | null {
  if (!value) return null
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/** 전화번호 하이픈 표기 (010-1234-5678) */
export function fmtPhone(phone: string | null | undefined): string {
  if (!phone) return '—'
  const digits = phone.replace(/\D/g, '')
  if (digits.length === 11) return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`
  if (digits.length === 10) return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`
  return phone
}
