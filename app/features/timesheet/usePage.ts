/*
  출근부 화면(pages/senior/timesheet/book.vue)의 상태·동작 모음 — 불러오기·계산·고치기·일괄 처리·출력.
  화면 모양은 book.vue 와 features/timesheet 의 부품이 맡는다.
*/
import type { AttendanceShift, Program, Worksite } from '~/types/dbo'
import { downloadExcel, type ExcelColumn } from '~/utils/excel'
import { attendanceVersion, isAttendanceConflict } from '~/utils/attendanceState'
import {
  buildPersonSheet,
  datesOfMonth,
  defaultRules,
  hmText,
  hoursNum,
  monthDefaults,
  assignedWeekdays,
  withTeamNames,
  ISSUE_LABELS,
  recordsUntil,
  seoulMinutes,
  WEEKDAY_KO,
  weekdayOf,
  weekdaysText,
  type DayLine,
  type DayRecord,
  type EditForm,
  type Issue,
  type PersonSheet,
  type TimesheetRules,
} from '~/features/timesheet/calc'
import { buildTimesheetHwpx } from '~/features/timesheet/hwpx'
import { buildPayslipXlsx } from '~/features/timesheet/xlsx'
import { buildActivityHwpx } from '~/features/timesheet/activityHwpx'
import { buildActivitySheet, december2026, defaultActivityDays, type ActivityPlan, type ActivitySpan } from '~/features/timesheet/activityLog'
import type { AttendanceChange } from '~/types/dbo'

export interface Override {
  weekdays?: number[]
  educationMinutes?: number
  holidayPay?: number
  nightPay?: number
  health?: number
  employment?: number
  other?: number
  birth?: string
  /** 「그날 근무 아님」으로 출근부에서 뺀 날(DB 에 쓰지 않음) */
  offDates?: string[]
  /** 담당이 이 사람 출근부를 다 봤다(이 브라우저에만) */
  confirmed?: boolean
  /** 예정 날 시간을 따로 정한 것 */
  plannedTimes?: Record<string, { start: string; end: string }>
}

export function useTimesheetPage() {
  const api = useDboAdmin()
  const toast = useToast()
  const todayStr = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date())

  // ── 조건 ───────────────────────────────────────────────
  const worksites = ref<Worksite[]>([])
  const programs = ref<Program[]>([])
  const worksiteId = ref('')
  const month = ref('2026-12')
  const cutoffDate = ref('2026-12-23')
  const payDate = ref('2027-01-05')
  const orgNameOverride = ref('')
  const rules = ref<TimesheetRules>(defaultRules(month.value, cutoffDate.value))
  const workContent = ref<{ am: string; pm: string }>({ am: '오전조 근무', pm: '오후조 근무' })

  const worksite = computed(() => worksites.value.find((w) => w.id === worksiteId.value) ?? null)
  const orgName = computed(
    () => orgNameOverride.value || programs.value.find((p) => p.id === worksite.value?.program_id)?.name || worksite.value?.name || '',
  )
  const monthLabel = computed(() => `${month.value.slice(0, 4)}년 ${Number(month.value.slice(5))}월`)
  function shiftMonth(dir: 1 | -1) {
    const [y = 0, m = 1] = month.value.split('-').map(Number)
    const d = new Date(Date.UTC(y, m - 1 + dir, 1))
    month.value = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
  }

  // ── 사람별 손 입력(이 브라우저에만) ──────────────────────
  const overrides = ref<Record<string, Override>>({})
  /** 활동일지 시간표(공익활동) — 열어 본 적이 없으면 null. 달 중간에 시작·그만둔 사람의 기간은 activitySpans(손으로 고친 것만) */
  const activity = ref<ActivityPlan | null>(null)
  const activitySpans = ref<Record<string, ActivitySpan>>({})
  const storageKey = computed(() => `timesheet:${worksiteId.value}:${month.value}`)
  let restoring = false
  function restore() {
    restoring = true
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey.value) ?? 'null')
      overrides.value = saved?.overrides ?? {}
      // 달을 바꾸면 마감일·지급일도 그 달 기준으로 잡는다(앞 달 날짜가 남으면 기록이 하나도 안 읽힌다)
      const d = monthDefaults(month.value)
      cutoffDate.value = saved?.cutoffDate || d.cutoffDate
      payDate.value = saved?.payDate || d.payDate
      const fresh = defaultRules(month.value, cutoffDate.value, worksite.value?.name ?? '')
      // 예전 저장값(v 없음)은 청춘식당 시간이 모든 근무지에 들어가 있었다 → 근무시간만 새 기본값으로 바꾼다
      // v2 까지는 시급 10,500원(청춘식당)이 모든 근무지의 기본값이었다 → 다른 근무지는 「정하지 않음」으로 되돌린다
      const sr = saved?.rules
      const wage = sr && !(sr.v !== 3 && sr.hourlyWage === 10500 && fresh.hourlyWage === 0) ? sr.hourlyWage : fresh.hourlyWage
      rules.value = !sr ? fresh : sr.v === 3 ? sr : { ...sr, v: 3, windows: sr.v === 2 ? sr.windows : fresh.windows, hourlyWage: wage }
      // 근무내용: 청춘식당만 기관 양식의 말을 안다. 다른 근무지는 비워 두고 설정에서 넣는다
      const isCheongchun = (worksite.value?.name ?? '').includes('청춘식당')
      const sw = saved?.workContent
      const oldDefault = sw?.am === '오전조 근무' && sw?.pm === '오후조 근무'
      workContent.value = sw && (isCheongchun || !oldDefault) ? sw : isCheongchun ? { am: '오전조 근무', pm: '오후조 근무' } : { am: '', pm: '' }
      orgNameOverride.value = saved?.orgName ?? ''
      activity.value = saved?.activity ?? null
      activitySpans.value = saved?.activitySpans ?? {}
    } catch {
      // 저장값이 깨졌으면 전부 기본값으로 — 앞 근무지·달의 설정이 남아 새 열쇠로 저장되지 않게
      const d = monthDefaults(month.value)
      overrides.value = {}
      cutoffDate.value = d.cutoffDate
      payDate.value = d.payDate
      rules.value = defaultRules(month.value, d.cutoffDate, worksite.value?.name ?? '')
      workContent.value = (worksite.value?.name ?? '').includes('청춘식당') ? { am: '오전조 근무', pm: '오후조 근무' } : { am: '', pm: '' }
      orgNameOverride.value = ''
      activity.value = null
      activitySpans.value = {}
    } finally {
      nextTick(() => (restoring = false))
    }
  }
  function persist() {
    if (!worksiteId.value || restoring) return
    localStorage.setItem(
      storageKey.value,
      JSON.stringify({
        overrides: overrides.value,
        activity: activity.value ?? undefined,
        activitySpans: activitySpans.value,
        // 오늘·지금 시각은 저장하지 않는다(가져온 설정에 옛 날짜가 남아 계산이 틀어지지 않게)
        rules: { ...rules.value, today: undefined, nowMinutes: undefined },
        workContent: workContent.value,
        payDate: payDate.value,
        cutoffDate: cutoffDate.value,
        orgName: orgNameOverride.value,
      }),
    )
  }
  watch([overrides, rules, workContent, payDate, cutoffDate, orgNameOverride, activity, activitySpans], persist, { deep: true })
  const ov = (id: string) => (overrides.value[id] ??= {})

  // ── 불러오기(바꾸면 자동) ─────────────────────────────────
  const shifts = ref<AttendanceShift[]>([])
  /**
   * 급여 화면(HR)에 이 근무지·이 달의 월 시급이 있으면 그 값. 없으면 null(급여 관리 근무지가 아니거나 권한이 없음).
   * 시급을 아직 정하지 않았을 때(0)만 이 값으로 채운다 — 설정에서 직접 넣은 값은 덮지 않는다.
   */
  const siteRate = ref<number | null>(null)
  const hrApi = useHrApi()
  async function loadSiteRate(my: number) {
    siteRate.value = null
    try {
      const access = await hrApi.access()
      const insts = [...new Set(access.filter((a) => a.permission === 'payroll_manager').map((a) => a.institutionId))]
      for (const inst of insts) {
        const site = (await hrApi.rates(inst, `${month.value}-01`)).find((w) => w.worksiteId === worksiteId.value)
        if (site?.current && my === seq) {
          siteRate.value = site.current.hourlyRateWon
          if (!rules.value.hourlyWage) rules.value.hourlyWage = site.current.hourlyRateWon
          return
        }
      }
    } catch {
      /* 급여 화면 권한이 없거나 읽지 못하면 설정에서 넣는다 */
    }
  }
  /** 사람별 배정 요일(근무표) */
  const assigned = ref<Record<string, number[]>>({})
  const assignedPeriods = ref<Record<string, { weekdays: number[]; from: string | null; to: string | null; start: string; end: string }[]>>({})
  /** 아직 시작하지 않은 달(1일이 오늘보다 뒤) — 읽을 기록이 없다 */
  const notStarted = ref(false)
  /** 이 근무지에 배정된 사람의 이름(명부) — 근무 기록이 아직 없는 사람도 표와 활동일지에 넣을 수 있게 */
  const rosterNames = ref<Record<string, string>>({})
  const loading = ref(false)
  const error = ref('')
  const loadedAt = ref('')
  let seq = 0
  const LAST_WORKSITE_KEY = 'timesheet:lastWorksite'

  async function loadMeta() {
    try {
      // 사업단 이름(서류의 사업단명)은 못 읽어도 근무지는 보여 준다 — 역할에 따라 사업단 목록이 막힐 수 있다
      const [ws, ps] = await Promise.all([api.listAllWorksites(), api.listPrograms().catch(() => ({ items: [] as Program[] }))])
      worksites.value = ws
      programs.value = ps.items
      // 마지막으로 고른 근무지를 기억한다(이 브라우저). 없거나 사라졌으면 청춘식당, 맡은 근무지가 하나뿐이면 그 근무지
      const last = localStorage.getItem(LAST_WORKSITE_KEY)
      worksiteId.value ||=
        (last && ws.some((w) => w.id === last) ? last : '') || ws.find((w) => w.name.includes('청춘식당'))?.id || (ws.length === 1 ? ws[0]!.id : '')
    } catch (e) {
      error.value = dboErrorMessage(e)
    }
  }
  async function load({ keepSettings = false } = {}) {
    if (!worksiteId.value) return
    const my = ++seq
    lastLoad = Date.now()
    loading.value = true
    error.value = ''
    if (!keepSettings) {
      // 근무지·달을 바꿨으면 앞 근무지의 사람을 먼저 비운다 — 불러오기가 실패해도 새 설정에 옛 사람이 섞여 보이지 않게
      shifts.value = []
      assigned.value = {}
      assignedPeriods.value = {}
      restore()
    }
    rules.value.cutoffDate = cutoffDate.value
    rules.value.today = todayStr()
    rules.value.nowMinutes = seoulMinutes(new Date().toISOString())
    try {
      const all: AttendanceShift[] = []
      const last = datesOfMonth(month.value).at(-1)!
      const until = recordsUntil(rules.value)
      const to = until < last ? until : last
      notStarted.value = to < `${month.value}-01`
      if (!notStarted.value) {
        for (let page = 1; ; page++) {
          const res = await api.listAttendance({ page, size: 100, from: `${month.value}-01`, to, worksiteId: worksiteId.value })
          all.push(...res.items)
          if (all.length >= res.total || !res.items.length) break
        }
      }
      // 근무 요일은 근무표 배정을 따른다(배정 요일: ISO 1=월 … 7=일 → 0=일 … 6=토). 못 읽으면 근무가 잡힌 날에서 구한다
      // 아직 시작하지 않은 달에도 읽는다 — 다음 달 활동일지를 미리 뽑을 때 배정된 사람이 필요하다
      const byPerson: Record<string, number[]> = {}
      const periods: Record<string, { weekdays: number[]; from: string | null; to: string | null; start: string; end: string }[]> = {}
      try {
        for (let page = 1; ; page++) {
          const res = await api.listAssignments({ page, size: 100, worksiteId: worksiteId.value })
          for (const a of res.items) {
            const overlaps = (!a.period_start || a.period_start <= last) && (!a.period_end || a.period_end >= `${month.value}-01`)
            if (!overlaps) continue
            const wds = a.weekdays.map((w) => w % 7)
            byPerson[a.directory_id] = [...new Set([...(byPerson[a.directory_id] ?? []), ...wds])].sort()
            // 배정 기간을 함께 둔다 — 달 중간에 끝나거나 바뀐 배정은 그 기간 안에서만 근무 예정을 잡는다
            ;(periods[a.directory_id] ??= []).push({ weekdays: wds, from: a.period_start, to: a.period_end, start: a.start_time.slice(0, 5), end: a.end_time.slice(0, 5) })
          }
          if (page * 100 >= res.total || !res.items.length) break
        }
        // 배정은 있는데 근무 기록이 아직 없는 사람(마감 뒤에 시작)의 이름을 명부에서 읽는다
        const seen = new Set(all.map((s) => s.directory_id))
        if (Object.keys(periods).some((id) => !seen.has(id))) await loadRosterNames()
      } catch {
        /* 배정을 못 읽어도 화면은 뜬다 */
      }
      if (my !== seq) return
      shifts.value = all
      assigned.value = byPerson
      assignedPeriods.value = periods
      loadSiteRate(my)
      loadedAt.value = new Intl.DateTimeFormat('ko-KR', { timeStyle: 'short', timeZone: 'Asia/Seoul' }).format(new Date())
    } catch (e) {
      if (my === seq) error.value = dboErrorMessage(e)
    } finally {
      if (my === seq) loading.value = false
    }
  }
  onMounted(async () => {
    await loadMeta()
    await load()
  })
  watch([worksiteId, month], () => load())
  // 화면을 오래 켜 두었다가 돌아오면 「오늘」과 지금 시각을 새로 잡는다(어제의 빈 기록이 근무 예정으로 남지 않게)
  let lastLoad = Date.now()
  function onVisible() {
    if (document.visibilityState !== 'visible' || loading.value || editing.value) return
    if (todayStr() !== rules.value.today || Date.now() - lastLoad > 30 * 60 * 1000) load({ keepSettings: true })
  }
  onMounted(() => document.addEventListener('visibilitychange', onVisible))
  onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisible))
  watch(worksiteId, (id) => id && localStorage.setItem(LAST_WORKSITE_KEY, id))
  watch(cutoffDate, (v) => {
    // 날짜 칸을 지우면 빈 값이 된다 — 그대로 두면 한 달 전체가 근무 예정으로 계산되므로 그 달 기본 마감일로 되돌린다
    if (!v) return void (cutoffDate.value = monthDefaults(month.value).cutoffDate)
    rules.value.cutoffDate = v
    if (!restoring) load({ keepSettings: true })
  })

  // ── 계산 ───────────────────────────────────────────────
  const toRecord = (s: AttendanceShift): DayRecord => ({
    shiftId: s.id,
    date: s.work_date,
    plannedStart: s.planned_start,
    plannedEnd: s.planned_end,
    startedAt: s.attendance?.started_at ?? null,
    endedAt: s.attendance?.ended_at ?? null,
    status: s.attendance?.status ?? null,
    method: s.attendance?.method ?? null,
    memo: s.attendance?.memo ?? null,
    // updated_by 는 QR 출퇴근도 채운다(attendanceState.ts) — 손으로 넣은 기록만 「고친 기록」
    edited: s.attendance?.method === 'manual',
  })
  function sheetsFor(r: TimesheetRules): PersonSheet[] {
    const byPerson = new Map<string, { name: string; records: DayRecord[] }>()
    for (const sh of shifts.value) {
      const p = byPerson.get(sh.directory_id) ?? { name: sh.directory?.name ?? '(이름 없음)', records: [] }
      p.records.push(toRecord(sh))
      byPerson.set(sh.directory_id, p)
    }
    // 근무 기록은 매일 새로 생기므로, 배정이 「기록을 읽는 마지막 날」 뒤에 시작하는 사람은 아직 기록이 없다 → 배정으로 넣는다.
    // 지난 날짜에 배정이 걸쳐 있는데 기록이 하나도 없는 사람은 넣지 않는다(근무가 잡히지 않은 배정 — 사정을 모른다)
    const until = recordsUntil(r)
    if (!notStarted.value)
      for (const [id, ps] of Object.entries(assignedPeriods.value)) {
        const name = rosterNames.value[id]
        if (byPerson.has(id) || !name) continue
        if (shifts.value.length && !ps.every((a) => a.from && a.from > until)) continue
        byPerson.set(id, { name, records: [] })
      }
    return withTeamNames([...byPerson.entries()]
      .map(([id, p]) => {
        const o = overrides.value[id] ?? {}
        return buildPersonSheet(
          {
            directoryId: id,
            name: p.name,
            records: p.records,
            weekdays: o.weekdays,
            assignedWeekdays: assigned.value[id],
            assignments: assignedPeriods.value[id],
            offDates: o.offDates,
            plannedTimes: o.plannedTimes,
            educationMinutes: o.educationMinutes,
            holidayPay: o.holidayPay,
            nightPay: o.nightPay,
            deductions: { health: o.health, employment: o.employment, other: o.other },
          },
          month.value,
          r,
        )
      })
      .sort((a, b) => (a.team ?? '').localeCompare(b.team ?? '') || a.name.localeCompare(b.name, 'ko')))
  }
  const sheets = computed<PersonSheet[]>(() => sheetsFor(rules.value))
  /** 반이 둘인 근무지인가(오전반·오후반으로 나눠 부른다) */
  const twoTeams = computed(() => new Set(sheets.value.map((p) => p.team).filter(Boolean)).size > 1)
  /** 시간 맞춤을 바꾸면 지급 예정액이 얼마나 달라지는지(다른 쪽으로 계산해 본 값과의 차이) */
  const roundingDiff = computed(() => {
    const other = sheetsFor({ ...rules.value, rounding: rules.value.rounding === 'favor30' ? 'none' : 'favor30' })
    const gross = (list: PersonSheet[]) => list.reduce((acc, p) => acc + p.pay.gross, 0)
    return gross(sheets.value) - gross(other)
  })
  const signedWon = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${won(Math.abs(n))}원`
  const rounding = computed({
    get: () => rules.value.rounding ?? 'none',
    set: (v: 'none' | 'favor30') => (rules.value.rounding = v),
  })
  const plannedAfter = computed(() => recordsUntil(rules.value))
  const totals = computed(() => ({
    people: sheets.value.length,
    issues: sheets.value.reduce((s, p) => s + p.issueCount, 0),
    workedDays: sheets.value.reduce((s, p) => s + p.workedDays, 0),
    plannedDays: sheets.value.reduce((s, p) => s + p.plannedDays, 0),
    minutes: sheets.value.reduce((s, p) => s + p.minutes + p.plannedMinutes, 0),
    gross: sheets.value.reduce((s, p) => s + p.pay.gross, 0),
    net: sheets.value.reduce((s, p) => s + p.pay.net, 0),
  }))
  // ── 확인 완료(사람별) — Deputy 승인·Homebase 잠금 참고. 이 브라우저에만 남긴다 ─────────
  const isConfirmed = (p: PersonSheet) => !!overrides.value[p.directoryId]?.confirmed
  const confirmedCount = computed(() => sheets.value.filter(isConfirmed).length)
  function toggleConfirmed(p: PersonSheet) {
    ov(p.directoryId).confirmed = !isConfirmed(p)
  }
  /** 확인할 기록이 없는 사람을 한꺼번에 확인 완료(Deputy 「경고 없는 것만 모두 승인」) */
  function confirmAllClean() {
    const clean = sheets.value.filter((p) => !p.issueCount && !isConfirmed(p))
    for (const p of clean) ov(p.directoryId).confirmed = true
    const waiting = sheets.value.filter((p) => p.issueCount).length
    toast.add({
      title: clean.length ? `${clean.length}명 검토 끝` : '새로 검토 끝낼 사람 없음',
      description: waiting ? `정리할 기록이 남은 ${waiting}명 제외` : undefined,
      color: clean.length ? 'success' : 'neutral',
    })
  }
  const confirmedIds = computed(() => new Set(sheets.value.filter(isConfirmed).map((p) => p.directoryId)))

  const days = computed(() => datesOfMonth(month.value))
  const won = (n: number) => n.toLocaleString('ko-KR')
  const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}(${WEEKDAY_KO[weekdayOf(d)]})`

  /** 계산 기준 요약(이름 : 값). 기간별로 바뀐 근무시간은 지금 적용 중인 값만 보이고 바뀐 날을 작게 적는다 */
  const rulesItems = computed(() => {
    const r = rules.value
    const asOf = plannedAfter.value
    const winText = (team: 'am' | 'pm') => {
      const ws = r.windows.filter((x) => x.team === team)
      const cur = ws.find((x) => x.from <= asOf && (!x.to || asOf <= x.to)) ?? ws.at(-1)
      const changed = ws.length > 1 && cur ? `${Number(cur.from.slice(5, 7))}/${Number(cur.from.slice(8))}부터` : ''
      return { value: cur ? `${cur.start}–${cur.end}` : '—', note: changed }
    }
    const b = r.breaks.find((x) => x.breakMinutes > 0)
    return [
      { label: '오전반', ...winText('am') },
      { label: '오후반', ...winText('pm') },
      { label: '휴게', value: b ? `${b.breakMinutes}분` : '없음', note: b ? `${b.minWorkMinutes / 60}시간 이상 근무 시` : '' },
      { label: '시급', value: `${won(r.hourlyWage)}원`, note: '' },
      { label: '시간 단위', value: rounding.value === 'favor30' ? '30분' : '1분', note: '' },
    ]
  })

  // ── 탭 ─────────────────────────────────────────────────
  const tab = ref<'grid' | 'issues' | 'output'>('grid')

  // ── 확인 필요 ───────────────────────────────────────────
  type IssueKind = 'no_record' | 'missing' | 'odd'
  const ISSUE_KIND: Record<IssueKind, { label: string; match: (i: Issue[]) => boolean }> = {
    no_record: { label: '기록 없음', match: (i) => i.includes('no_record') },
    missing: { label: '누락', match: (i) => i.includes('missing_checkin') || i.includes('missing_checkout') },
    odd: { label: '시각 확인', match: (i) => i.includes('odd_time') || i.includes('beyond_schedule') },
  }
  const issueFilter = ref<IssueKind | ''>('')
  const issueRows = computed(() =>
    sheets.value.flatMap((p) => p.lines.filter((l) => l.issues.some((i) => i !== 'edited')).map((l) => ({ person: p, line: l }))),
  )
  const issueCounts = computed<Record<string, number>>(() =>
    Object.fromEntries((Object.keys(ISSUE_KIND) as IssueKind[]).map((k) => [k, issueRows.value.filter((r) => ISSUE_KIND[k].match(r.line.issues)).length])),
  )
  const shownIssues = computed(() =>
    issueFilter.value ? issueRows.value.filter((r) => ISSUE_KIND[issueFilter.value as IssueKind].match(r.line.issues)) : issueRows.value,
  )

  /** 담당 선생님께 물어볼 목록(카톡에 붙여 넣기) — 결근인지 미입력인지는 현장 담당만 안다(Homebase 누락 알림 참고) */
  async function copyAskList() {
    const ask = issueRows.value.filter((r) => r.line.shiftId)
    if (!ask.length) return void toast.add({ title: '물어볼 기록이 없습니다.', color: 'neutral' })
    const question = (l: DayLine) =>
      l.issues.includes('no_record')
        ? '기록 없음 — 출근하셨나요, 쉬신 날인가요?'
        : l.issues.includes('missing_checkout')
          ? `출근 ${l.rawIn}만 있음 — 퇴근 몇 시에 하셨나요?`
          : l.issues.includes('missing_checkin')
            ? `퇴근 ${l.rawOut}만 있음 — 출근 몇 시에 하셨나요?`
            : `기록 ${l.rawIn ?? '—'}~${l.rawOut ?? '—'} — 시각이 맞나요?`
    const byDate = new Map<string, string[]>()
    for (const r of [...ask].sort((a, b) => a.line.date.localeCompare(b.line.date)))
      byDate.set(r.line.date, [...(byDate.get(r.line.date) ?? []), `· ${r.person.name}: ${question(r.line)}`])
    const text = [
      `[${worksite.value?.name ?? ''} ${Number(month.value.slice(5))}월 출근부 확인 부탁드려요]`,
      ...[...byDate.entries()].flatMap(([d, lines]) => [`${md(d)}`, ...lines]),
    ].join('\n')
    try {
      await navigator.clipboard.writeText(text)
      toast.add({ title: `${ask.length}건 복사함`, color: 'success' })
    } catch {
      askText.value = text
    }
  }
  /** 클립보드가 막힌 브라우저면 창에 보여 주고 직접 복사하게 한다 */
  const askText = ref('')

  // ── 바로 고치기 ─────────────────────────────────────────
  // 기존 「출퇴근 기록 → 기록 수정」과 같은 저장(patchAttendance, method manual) — 수정 이력이 서버에 남는다.
  // 창을 연 뒤 다른 곳에서 고쳤으면 서버가 409 로 막는다(expectedUpdatedAt). 오늘 이후 날은 고치지 않는다(예정).
  const shiftById = computed(() => new Map(shifts.value.map((s) => [s.id, s])))
  const editing = ref<{ person: PersonSheet; line: DayLine } | null>(null)
  const editVersion = ref<ReturnType<typeof attendanceVersion> | undefined>(undefined)
  const editForm = ref<EditForm>({ status: 'present', start: '', end: '', memo: '' })
  const editSaving = ref(false)
  const editError = ref('')
  const editWindow = computed(() =>
    editing.value?.line.planStart && editing.value.line.planEnd ? { start: editing.value.line.planStart, end: editing.value.line.planEnd } : null,
  )
  const issueQueue = computed(() => issueRows.value.filter((r) => r.line.shiftId && r.line.date <= todayStr()))
  const queuePos = computed(() => {
    if (!editing.value || !issueQueue.value.length) return null
    const i = issueQueue.value.findIndex((r) => r.line.shiftId === editing.value!.line.shiftId)
    return i < 0 ? null : { index: i, total: issueQueue.value.length }
  })
  function openEditor(person: PersonSheet, line: DayLine) {
    // 아직 오지 않은 날(기록 없음)은 근무 예정 창, 오늘 근무처럼 기록이 있는 날은 출결 고치기 창
    if (line.kind === 'planned' && !line.shiftId) return openPlanned(person, line)
    if (!line.shiftId || line.date > todayStr()) return
    const opened = shiftById.value.get(line.shiftId)
    const st = opened?.attendance?.status
    // 창을 연 때의 버전 — 저장할 때 이 값과 다르면 서버가 막는다(그사이 다른 곳에서 고친 기록)
    editVersion.value = opened ? attendanceVersion(opened) : undefined
    editing.value = { person, line }
    editForm.value = {
      status: st === 'absent' || st === 'excused' || st === 'late' ? st : 'present',
      start: line.rawIn ?? '',
      end: line.rawOut ?? '',
      memo: '',
    }
    editError.value = ''
  }
  function stepIssue(dir: 1 | -1) {
    const q = issueQueue.value
    if (!q.length) return
    const i = queuePos.value?.index ?? -1
    const next = q[(i + dir + q.length) % q.length]
    if (!next) return
    openEditor(next.person, next.line)
  }
  /** 「그날 근무 아님」 — DB 에 쓰지 않고 그 날짜만 출근부에서 뺀다. 되돌리기 가능 */
  function markOffDay() {
    const cur = editing.value
    if (!cur) return
    const o = ov(cur.person.directoryId)
    o.offDates = [...new Set([...(o.offDates ?? []), cur.line.date])].sort()
    const date = cur.line.date
    const id = cur.person.directoryId
    toast.add({
      title: `${cur.person.name} ${md(date)} 쉬는 날로 뺌`,
      color: 'neutral',
      actions: [{ label: '되돌리기', onClick: () => { const x = ov(id); x.offDates = (x.offDates ?? []).filter((d) => d !== date) } }],
    })
    const next = issueQueue.value.find((r) => r.line.shiftId !== cur.line.shiftId)
    if (next) openEditor(next.person, next.line)
    else editing.value = null
  }
  function restoreOffDay(p: PersonSheet, date: string) {
    const o = ov(p.directoryId)
    o.offDates = (o.offDates ?? []).filter((d) => d !== date)
  }

  const isoAt = (date: string, hhmm: string) => (hhmm ? new Date(`${date}T${hhmm}:00+09:00`).toISOString() : null)
  async function saveEdit(goNext: boolean) {
    const cur = editing.value
    if (!cur?.line.shiftId) return
    const f = editForm.value
    const working = f.status === 'present' || f.status === 'late'
    if (working && !f.start) return void (editError.value = '출근 시각을 넣어 주세요.')
    if (working && f.end && f.end <= f.start) return void (editError.value = '퇴근 시각은 출근 시각보다 늦어야 합니다.')
    const shift = shiftById.value.get(cur.line.shiftId)
    /** 되돌리기용 — 저장 전 기록. 원래 기록이 없었으면 되돌릴 수 없다(지난 날 기록은 지울 수 없음) */
    const before = shift?.attendance
      ? { status: shift.attendance.status, startedAt: shift.attendance.started_at, endedAt: shift.attendance.ended_at, memo: shift.attendance.memo }
      : null
    editSaving.value = true
    editError.value = ''
    try {
      await api.patchAttendance(cur.line.shiftId, {
        status: f.status,
        startedAt: working ? isoAt(cur.line.date, f.start) : null,
        endedAt: working ? isoAt(cur.line.date, f.end) : null,
        method: 'manual',
        // 이유를 안 쓰면 있던 메모를 그대로 둔다(빈 값을 보내면 지워진다)
        memo: f.memo.trim() || shift?.attendance?.memo || null,
        expectedUpdatedAt: editVersion.value ?? (shift ? attendanceVersion(shift) : undefined),
      })
      const shiftId = cur.line.shiftId
      const label = `${cur.person.name} ${md(cur.line.date)}`
      toast.add({
        title: `${label} 저장함`,
        color: 'success',
        actions: before ? [{ label: '되돌리기', onClick: () => undoSave(shiftId, label, before) }] : undefined,
      })
      await load({ keepSettings: true })
      const next = goNext ? issueQueue.value.find((r) => r.line.shiftId !== cur.line.shiftId) : null
      if (next) openEditor(next.person, next.line)
      else editing.value = null
    } catch (e: any) {
      if (isAttendanceConflict(e)) {
        await load({ keepSettings: true })
        // 새로 읽은 기록으로 창을 다시 채운다 — 옛 내용과 옛 버전으로 계속 막히지 않게
        const fresh = sheets.value.flatMap((p) => p.lines.map((l) => ({ p, l }))).find((x) => x.l.shiftId === cur.line.shiftId)
        if (fresh) openEditor(fresh.p, fresh.l)
        editError.value = '다른 곳에서 먼저 고친 기록입니다. 새로 불러온 내용을 확인하고 다시 저장해 주세요.'
      } else {
        editError.value = dboErrorMessage(e)
      }
    } finally {
      editSaving.value = false
    }
  }

  async function undoSave(
    shiftId: string,
    label: string,
    before: { status: string; startedAt: string | null; endedAt: string | null; memo: string | null },
  ) {
    try {
      const now = shiftById.value.get(shiftId)
      // 근무지나 달을 바꾼 뒤에는 지금 기록을 볼 수 없다 — 확인 없이 덮어쓰지 않는다
      if (!now) return void toast.add({ title: '되돌리지 못했습니다', description: '근무지나 달을 바꾼 뒤에는 되돌릴 수 없습니다. 그 칸을 다시 고쳐 주세요.', color: 'warning' })
      await api.patchAttendance(shiftId, {
        status: before.status,
        // DB 에서 읽은 시각(+00:00)을 서버가 받는 형식(…Z)으로 바꿔 보낸다 — 그대로 보내면 400 bad_request(12/20 시험에서 확인)
        startedAt: before.startedAt ? new Date(before.startedAt).toISOString() : null,
        endedAt: before.endedAt ? new Date(before.endedAt).toISOString() : null,
        method: 'manual',
        memo: before.memo ? `${before.memo} (되돌림)` : '되돌림',
        expectedUpdatedAt: now ? attendanceVersion(now) : undefined,
      })
      toast.add({ title: `${label} 되돌림`, color: 'neutral' })
      await load({ keepSettings: true })
    } catch (e: any) {
      toast.add({
        title: '되돌리지 못했습니다',
        description: isAttendanceConflict(e) ? '다른 곳에서 먼저 고친 기록입니다.' : dboErrorMessage(e),
        color: 'error',
      })
    }
  }

  // ── D. 한 사람 한 달 보기(서랍) — 수정 이력은 읽기만(기존 출퇴근 기록 화면과 같은 조회) ─────────────
  const { listChangesByShifts } = useAttendanceChanges()
  const panelId = ref('')
  const panelPerson = computed(() => sheets.value.find((p) => p.directoryId === panelId.value) ?? null)
  const panelChanges = ref<Map<string, AttendanceChange[]> | null>(null)
  const panelChangesError = ref('')
  async function loadPanelChanges() {
    const p = panelPerson.value
    if (!p) return
    const ids = p.lines.map((l) => l.shiftId).filter((x): x is string => !!x)
    panelChangesError.value = ''
    try {
      const list = await listChangesByShifts(ids)
      const map = new Map<string, AttendanceChange[]>()
      for (const c of list) map.set(c.shift_id, [...(map.get(c.shift_id) ?? []), c])
      panelChanges.value = map
    } catch (e: any) {
      panelChangesError.value = dboErrorMessage(e)
    }
  }
  function openPanel(p: PersonSheet) {
    panelId.value = p.directoryId
    panelChanges.value = null
    loadPanelChanges()
  }
  // 고친 뒤 다시 불러오면 이력도 새로 읽는다
  watch(shifts, () => panelId.value && loadPanelChanges())
  function panelEdit(line: DayLine) {
    if (panelPerson.value) openEditor(panelPerson.value, line)
  }

  // ── A. 근무 요일 한 번에 정하기(기본 근무 패턴 — Oracle·Infor 참고) ───────────────
  const weekdaysOpen = ref(false)
  const weekdayDraft = ref<Record<string, number[]>>({})
  function openWeekdays() {
    weekdayDraft.value = Object.fromEntries(sheets.value.map((p) => [p.directoryId, [...p.weekdays]]))
    weekdaysOpen.value = true
  }
  function toggleDraft(id: string, w: number) {
    const cur = new Set(weekdayDraft.value[id] ?? [])
    cur.has(w) ? cur.delete(w) : cur.add(w)
    weekdayDraft.value[id] = [...cur].sort()
  }
  function setRowDraft(id: string, ws: number[]) {
    weekdayDraft.value[id] = ws
  }
  function saveWeekdays() {
    // 배정(기본값)과 같은 사람은 따로 적지 않는다 — 적어 두면 나중에 근무표를 고쳐도 이 달에는 반영되지 않는다
    for (const [id, ws] of Object.entries(weekdayDraft.value)) {
      const base = assigned.value[id] ?? assignedWeekdays(shifts.value.filter((s) => s.directory_id === id).map((s) => ({ date: s.work_date })))
      const same = base.length === ws.length && base.every((w, i) => w === [...ws].sort()[i])
      if (same) delete ov(id).weekdays
      else ov(id).weekdays = [...ws].sort()
    }
    weekdaysOpen.value = false
    toast.add({ title: '근무 요일 저장함', color: 'success' })
  }
  function resetWeekdaysToGuess() {
    for (const id of Object.keys(weekdayDraft.value)) delete ov(id).weekdays
    weekdaysOpen.value = false
    toast.add({ title: '근무 요일을 근무표 배정대로 되돌림', color: 'neutral' })
  }

  // ── E. 예정 칸 고치기(DB 에 쓰지 않음) ─────────────────────────────
  const plannedEditing = ref<{ person: PersonSheet; line: DayLine; start: string; end: string } | null>(null)
  function openPlanned(person: PersonSheet, line: DayLine) {
    plannedEditing.value = { person, line, start: line.inTime ?? '', end: line.outTime ?? '' }
  }
  function savePlannedTime() {
    const e = plannedEditing.value
    if (!e) return
    if (!e.start || !e.end || e.end <= e.start) return void toast.add({ title: '퇴근 시각은 출근 시각보다 늦어야 합니다.', color: 'warning' })
    const o = ov(e.person.directoryId)
    o.plannedTimes = { ...(o.plannedTimes ?? {}), [e.line.date]: { start: e.start, end: e.end } }
    plannedEditing.value = null
  }
  function resetPlannedTime() {
    const e = plannedEditing.value
    if (!e) return
    const o = ov(e.person.directoryId)
    if (o.plannedTimes) delete o.plannedTimes[e.line.date]
    plannedEditing.value = null
  }
  function plannedOff() {
    const e = plannedEditing.value
    if (!e) return
    const o = ov(e.person.directoryId)
    o.offDates = [...new Set([...(o.offDates ?? []), e.line.date])].sort()
    toast.add({
      title: `${e.person.name} ${md(e.line.date)} 근무 예정에서 뺌`,
      color: 'neutral',
      actions: [{ label: '되돌리기', onClick: () => restoreOffDay(e.person, e.line.date) }],
    })
    plannedEditing.value = null
  }

  // ── B. 확인 필요 여러 건 한꺼번에(Clockify·Deputy 일괄 승인 참고) ─────────────
  const rowKey = (r: { person: PersonSheet; line: DayLine }) => `${r.person.directoryId}|${r.line.date}`
  const selected = ref<Set<string>>(new Set())
  const selectableRows = computed(() => shownIssues.value.filter((r) => r.line.shiftId && r.line.date <= todayStr()))
  const selectedRows = computed(() => issueRows.value.filter((r) => selected.value.has(rowKey(r))))
  const allSelected = computed(() => selectableRows.value.length > 0 && selectableRows.value.every((r) => selected.value.has(rowKey(r))))
  function toggleRow(r: { person: PersonSheet; line: DayLine }) {
    const next = new Set(selected.value)
    next.has(rowKey(r)) ? next.delete(rowKey(r)) : next.add(rowKey(r))
    selected.value = next
  }
  function toggleAll() {
    selected.value = allSelected.value ? new Set() : new Set(selectableRows.value.map(rowKey))
  }
  watch([issueFilter, worksiteId, month], () => (selected.value = new Set()))

  function bulkOffDay() {
    const rows = selectedRows.value.filter((r) => r.line.issues.includes('no_record'))
    for (const r of rows) {
      const o = ov(r.person.directoryId)
      o.offDates = [...new Set([...(o.offDates ?? []), r.line.date])].sort()
    }
    const skipped = selectedRows.value.length - rows.length
    selected.value = new Set()
    toast.add({ title: `${rows.length}건 쉬는 날로 뺌`, description: skipped ? `기록이 있는 ${skipped}건은 제외` : undefined, color: 'neutral' })
  }

  /** DB 에 쓰는 일괄 처리 — 한 건씩 차례로 저장(기존 출결 일괄 수정과 같은 방식), 그사이 바뀐 기록은 덮지 않는다 */
  const bulkConfirm = ref<{ action: 'present' | 'absent'; rows: { person: PersonSheet; line: DayLine }[] } | null>(null)
  const bulkRunning = ref(false)
  const bulkDone = ref(0)
  function askBulk(action: 'present' | 'absent') {
    bulkConfirm.value = { action, rows: selectedRows.value }
    bulkDone.value = 0
  }
  async function runBulk() {
    const job = bulkConfirm.value
    if (!job) return
    bulkRunning.value = true
    const failed: string[] = []
    for (const r of job.rows) {
      const shift = r.line.shiftId ? shiftById.value.get(r.line.shiftId) : null
      const w = r.line.planStart && r.line.planEnd ? { start: r.line.planStart, end: r.line.planEnd } : null
      try {
        if (!r.line.shiftId) throw new Error('기록 없음')
        // 이미 찍힌 출근·퇴근 시각은 지우지 않는다 — 빈 쪽만 예정 시각으로 채운다
        const had = shift?.attendance
        const keep = (iso: string | null | undefined) => (iso ? new Date(iso).toISOString() : null)
        // 출근은 찍혔는데 그 시각이 예정 퇴근보다 늦으면, 퇴근을 예정 시각으로 채울 때 퇴근이 출근보다 앞선다 → 한꺼번에 처리하지 않는다
        if (job.action === 'present' && had?.started_at && !had.ended_at && w) {
          const endMin = Number(w.end.slice(0, 2)) * 60 + Number(w.end.slice(3, 5))
          if (seoulMinutes(had.started_at) >= endMin) throw new Error('출근이 예정 퇴근보다 늦게 찍혀 있습니다. 그 칸을 직접 고쳐 주세요')
        }
        await api.patchAttendance(r.line.shiftId, {
          status: job.action,
          startedAt: job.action === 'present' ? (keep(had?.started_at) ?? (w ? isoAt(r.line.date, w.start) : null)) : null,
          endedAt: job.action === 'present' ? (keep(had?.ended_at) ?? (w ? isoAt(r.line.date, w.end) : null)) : null,
          method: 'manual',
          memo: had?.memo ?? null,
          expectedUpdatedAt: shift ? attendanceVersion(shift) : undefined,
        })
      } catch (e: any) {
        failed.push(`${r.person.name} ${md(r.line.date)}: ${isAttendanceConflict(e) ? '다른 곳에서 먼저 고침' : dboErrorMessage(e)}`)
      }
      bulkDone.value++
    }
    bulkRunning.value = false
    bulkConfirm.value = null
    selected.value = new Set()
    toast.add({
      title: `${job.rows.length - failed.length}건 ${job.action === 'present' ? '출근' : '결석'} 처리함`,
      description: failed.length ? `실패 ${failed.length}건 — ${failed.slice(0, 3).join(' / ')}` : undefined,
      color: failed.length ? 'warning' : 'success',
    })
    await load({ keepSettings: true })
  }

  // ── G. 설정 내보내기·가져오기(이 브라우저에만 있는 값을 다른 PC 로 옮길 때) ─────────────
  function exportSettings() {
    const data = { kind: 'dolbomdari-timesheet', worksiteId: worksiteId.value, month: month.value, saved: JSON.parse(localStorage.getItem(storageKey.value) ?? '{}') }
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `출근부설정_${worksite.value?.name ?? ''}_${month.value}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  const importInput = ref<HTMLInputElement | null>(null)
  async function importSettings(e: Event) {
    const file = (e.target as HTMLInputElement).files?.[0]
    if (!file) return
    try {
      const data = JSON.parse(await file.text())
      if (data?.kind !== 'dolbomdari-timesheet' || !data.saved) throw new Error('형식이 다른 파일입니다.')
      if (data.worksiteId !== worksiteId.value || data.month !== month.value)
        throw new Error('지금 고른 근무지·달과 다른 파일입니다.')
      localStorage.setItem(storageKey.value, JSON.stringify(data.saved))
      await load() // 설정을 다시 읽고 오늘 기준으로 기록도 다시 불러온다
      toast.add({ title: '설정 가져옴', color: 'success' })
    } catch (err: any) {
      toast.add({ title: '가져오지 못했습니다', description: err?.message, color: 'error' })
    } finally {
      ;(e.target as HTMLInputElement).value = ''
    }
  }

  // ── 계산 기준 창 ────────────────────────────────────────
  const rulesOpen = ref(false)
  const holidaysText = ref('')
  function openRules() {
    holidaysText.value = rules.value.holidays.join(', ')
    rulesOpen.value = true
  }
  function closeRules() {
    rules.value.holidays = holidaysText.value.split(/[,\s]+/).filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s))
    rulesOpen.value = false
  }

  // ── 출력 ───────────────────────────────────────────────
  const docKind = ref<'timesheet' | 'payslip'>('timesheet')
  const focusId = ref('')
  const focused = computed(() => sheets.value.find((p) => p.directoryId === focusId.value) ?? sheets.value[0] ?? null)
  const births = computed(() => Object.fromEntries(Object.entries(overrides.value).map(([id, o]) => [id, o.birth])))
  const printTargets = ref<PersonSheet[]>([])
  const printKind = ref<'timesheet' | 'payslip' | 'activity'>('timesheet')
  /** 출력 전 점검(Toast: 열린 기록이 있으면 승인 막음 · Homebase: 급여 전 점검) — 막지는 않고 남은 일을 보여 준다 */
  const precheck = ref<{ kind: 'timesheet' | 'payslip'; only?: PersonSheet } | null>(null)
  const precheckNotes = computed(() => {
    const targets = precheck.value?.only ? [precheck.value.only] : sheets.value
    const issues = targets.reduce((a, p) => a + p.issueCount, 0)
    const planned = targets.reduce((a, p) => a + p.plannedDays, 0)
    const notes: string[] = []
    if (issues) notes.push(`정리 안 된 기록 ${issues}건은 출근부에 「확인 필요」로 찍힙니다.`)
    if (planned) notes.push(`${md(plannedAfter.value)} 다음 날부터는 근무 예정으로 들어갑니다. 서명은 근무한 날 받습니다.`)
    return notes
  })
  function doPrint(kind: 'timesheet' | 'payslip', only?: PersonSheet) {
    precheck.value = { kind, only }
  }
  async function confirmPrint() {
    const p = precheck.value
    if (!p) return
    precheck.value = null
    printKind.value = p.kind
    printTargets.value = p.only ? [p.only] : sheets.value
    await nextTick()
    window.print()
  }
  // ── 활동일지(공익활동) — 출퇴근 기록이 아니라 이 달 시간표로 채운다 ──
  const activityOpen = ref(false)
  /** 근무표에 가장 많이 잡힌 시간. 근무 기록이 아직 없는 달은 배정 시간(없으면 09:30~10:30) */
  function rosterTime() {
    const count = new Map<string, number>()
    const add = (k: string) => count.set(k, (count.get(k) ?? 0) + 1)
    for (const s of shifts.value) add(`${s.planned_start.slice(0, 5)}~${s.planned_end.slice(0, 5)}`)
    if (!count.size) for (const ps of Object.values(assignedPeriods.value)) for (const a of ps) add(`${a.start}~${a.end}`)
    const top = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
    const [start, end] = (top ?? '09:30~10:30').split('~') as [string, string]
    return { start, end }
  }
  function freshActivity(keep?: ActivityPlan | null): ActivityPlan {
    const site = worksite.value?.name ?? ''
    const preset = month.value === '2026-12' && orgName.value.includes('찾아가는도시락')
    return {
      days: preset ? december2026(site) : defaultActivityDays(month.value, rules.value.holidays, rosterTime()),
      content: keep?.content ?? (preset ? '도시락 배달' : ''),
      place: keep?.place ?? (preset ? '재가대상 가정' : ''),
      client: keep?.client ?? '',
      manager: keep?.manager ?? '',
      managerTel: keep?.managerTel ?? '',
    }
  }
  const activityLoading = ref(false)
  async function loadRosterNames() {
    const site = worksiteId.value
    const names: Record<string, string> = {}
    for (let page = 1; ; page++) {
      const res = await api.listDirectory({ role: 'senior', status: 'active', worksiteId: site, page, size: 100, sort: 'name' })
      for (const d of res.items) names[d.id] = d.name
      if (page * 100 >= res.total || !res.items.length) break
    }
    if (site === worksiteId.value) rosterNames.value = names
  }
  async function openActivity() {
    // 지난 달 계획·이름을 그대로 가져오면 틀리므로, 같은 근무지의 앞 달 담당자·활동내용만 이어받는다
    activity.value ??= freshActivity(previousActivity())
    activityOpen.value = true
    activityLoading.value = true
    try {
      if (!Object.keys(rosterNames.value).length) await loadRosterNames()
    } catch {
      /* 명부를 못 읽으면 근무 기록이 있는 사람만 나온다 */
    } finally {
      activityLoading.value = false
    }
  }
  /** 같은 근무지의 바로 앞 달에 넣어 둔 활동내용·담당자(이 브라우저) */
  function previousActivity(): ActivityPlan | null {
    try {
      const [y, m] = month.value.split('-').map(Number) as [number, number]
      const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
      return JSON.parse(localStorage.getItem(`timesheet:${worksiteId.value}:${prev}`) ?? 'null')?.activity ?? null
    } catch {
      return null
    }
  }
  function resetActivityDays() {
    if (activity.value) activity.value = freshActivity(activity.value)
  }
  watch(worksiteId, () => (rosterNames.value = {}))
  /**
   * 활동일지에 나올 사람 — 근무 기록이 있는 달은 출근부와 같은 사람(근무가 잡힌 사람).
   * 아직 시작하지 않은 달은 근무 기록이 없으므로, 그 달에 배정된 사람(명부에서 활동 중인 사람)으로 미리 뽑는다.
   */
  const activityPeople = computed(() => {
    const out = new Map(sheets.value.map((p) => [p.directoryId, p.name]))
    if (!out.size) for (const id of Object.keys(assignedPeriods.value)) if (rosterNames.value[id]) out.set(id, rosterNames.value[id]!)
    return [...out.entries()].map(([directoryId, name]) => ({ directoryId, name })).sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  })
  /**
   * 활동 기간 — 손으로 정한 값이 먼저. 없으면 배정이 이 달 안에서 끝나는 경우 그 종료일을 마지막 활동일로 본다.
   * 배정 시작일은 자동으로 쓰지 않는다: 근무표를 앱에 올린 날일 뿐 활동을 시작한 날이 아닐 수 있다(12월은 다수가 12/3).
   */
  function activitySpanOf(id: string): ActivitySpan {
    const ps = assignedPeriods.value[id] ?? []
    const auto: ActivitySpan = {}
    if (ps.length && ps.every((a) => a.to)) {
      const to = ps.map((a) => a.to!).sort().at(-1)!
      if (to.startsWith(month.value)) auto.to = to
    }
    const mine = activitySpans.value[id]
    return mine ? { from: mine.from ?? auto.from, to: mine.to ?? auto.to } : auto
  }
  function setActivitySpan(id: string, key: 'from' | 'to', v: string) {
    // 빈 값('')도 적어 둔다 — 「제한 없음」으로 고친 것이라 배정 날짜로 되돌아가지 않게
    activitySpans.value[id] = { ...activitySpans.value[id], [key]: v }
  }
  const activitySheets = computed(() => {
    const plan = activity.value
    if (!plan) return []
    return activityPeople.value.map((p) => {
      const sp = activitySpanOf(p.directoryId)
      return buildActivitySheet(p, plan, { from: sp.from || undefined, to: sp.to || undefined })
    })
  })
  async function printActivity() {
    activityOpen.value = false
    printKind.value = 'activity'
    await nextTick()
    window.print()
  }

  function toggleWeekday(p: PersonSheet, w: number) {
    const cur = new Set(ov(p.directoryId).weekdays ?? p.weekdays)
    cur.has(w) ? cur.delete(w) : cur.add(w)
    ov(p.directoryId).weekdays = [...cur].sort()
  }
  function setNum(id: string, key: keyof Override, v: string) {
    const n = Number(String(v).replace(/[^\d]/g, ''))
    ;(ov(id) as any)[key] = Number.isFinite(n) ? n : 0
  }
  const MONEY_FIELDS = [
    { key: 'educationMinutes', label: '교육·간담회', unit: '분' },
    { key: 'holidayPay', label: '노동절 수당', unit: '원' },
    { key: 'nightPay', label: '야간수당', unit: '원' },
    { key: 'health', label: '건강보험', unit: '원' },
    { key: 'employment', label: '고용보험', unit: '원' },
    { key: 'other', label: '기타공제', unit: '원' },
  ] as const

  /** 출근부 한글 파일(.hwpx) — 기관 원본 서식에 칸만 채워 내려받는다 */
  const hwpxBusy = ref(false)
  function saveBytes(bytes: Uint8Array, type: string, name: string) {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type }))
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  async function exportHwpx(only?: PersonSheet) {
    hwpxBusy.value = true
    try {
      const targets = only ? [only] : sheets.value
      const bytes = await buildTimesheetHwpx({
        sheets: targets,
        month: month.value,
        orgName: orgName.value,
        workContent: workContent.value,
        plannedAfter: plannedAfter.value,
      })
      saveBytes(bytes, 'application/hwp+zip', `${Number(month.value.slice(5))}월 출근부_${orgName.value}${only ? `_${only.name}` : ''}.hwpx`)
    } catch (e) {
      toast.add({ title: '한글 파일을 만들지 못했습니다', description: e instanceof Error ? e.message : String(e), color: 'error' })
    } finally {
      hwpxBusy.value = false
    }
  }

  /** 활동일지 한글 파일 — 시간표 창에서 정한 내용 그대로 1인 1쪽 */
  async function exportActivityHwpx() {
    if (!activity.value) return
    hwpxBusy.value = true
    try {
      const bytes = await buildActivityHwpx({ sheets: activitySheets.value, month: month.value, orgName: orgName.value, siteName: worksite.value?.name ?? '', plan: activity.value })
      saveBytes(bytes, 'application/hwp+zip', `${Number(month.value.slice(5))}월 활동일지_${worksite.value?.name ?? orgName.value}.hwpx`)
    } catch (e) {
      toast.add({ title: '한글 파일을 만들지 못했습니다', description: e instanceof Error ? e.message : String(e), color: 'error' })
    } finally {
      hwpxBusy.value = false
    }
  }

  /** 임금명세서 엑셀 — 기관 「급여명세서」 시트 모양으로 1인 1장 */
  const payslipBusy = ref(false)
  async function exportPayslipXlsx(only?: PersonSheet) {
    payslipBusy.value = true
    try {
      const targets = only ? [only] : sheets.value
      const bytes = await buildPayslipXlsx({
        sheets: targets,
        month: month.value,
        orgName: orgName.value,
        hourlyWage: rules.value.hourlyWage,
        payDate: payDate.value,
        births: births.value,
      })
      saveBytes(bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', `${Number(month.value.slice(5))}월 임금명세서_${orgName.value}${only ? `_${only.name}` : ''}.xlsx`)
    } catch (e) {
      toast.add({ title: '명세서 엑셀을 만들지 못했습니다', description: e instanceof Error ? e.message : String(e), color: 'error' })
    } finally {
      payslipBusy.value = false
    }
  }

  function exportLedger() {
    const rows = sheets.value.map((p, i) => ({
      no: i + 1,
      name: p.name,
      team: p.teamName,
      days: p.workedDays + p.plannedDays,
      plannedDays: p.plannedDays,
      hours: hoursNum(p.minutes + p.plannedMinutes),
      base: p.pay.base,
      eduHours: hoursNum(p.educationMinutes),
      edu: p.pay.education,
      holiday: p.pay.holiday,
      night: p.pay.night,
      gross: p.pay.gross,
      subsidy: Math.min(p.pay.gross, 250000),
      income: Math.max(0, p.pay.gross - 250000),
      health: p.pay.health,
      employment: p.pay.employment,
      other: p.pay.other,
      net: p.pay.net,
      payDate: payDate.value,
      issues: p.issueCount,
    }))
    const cols: ExcelColumn[] = [
      { key: 'no', label: '연번' },
      { key: 'name', label: '성명' },
      { key: 'team', label: '조' },
      { key: 'days', label: '근무일수(예정 포함)' },
      { key: 'plannedDays', label: '그중 예정일수' },
      { key: 'hours', label: '근무시간(가)' },
      { key: 'base', label: '근무수당(가)' },
      { key: 'eduHours', label: '교육시간' },
      { key: 'edu', label: '교육수당' },
      { key: 'holiday', label: '노동절 수당' },
      { key: 'night', label: '야간수당' },
      { key: 'gross', label: '지급합계' },
      { key: 'subsidy', label: '보조금(상한 250,000)' },
      { key: 'income', label: '수익금' },
      { key: 'health', label: '건강보험' },
      { key: 'employment', label: '고용보험' },
      { key: 'other', label: '기타공제' },
      { key: 'net', label: '실수령액' },
      { key: 'payDate', label: '지급일' },
      { key: 'issues', label: '확인 필요 건수' },
    ]
    downloadExcel(`임금지급대장_${worksite.value?.name ?? ''}_${month.value}`, rows, cols)
  }

  return {
    notStarted,
    siteRate,
    twoTeams,
    api,
    toast,
    todayStr,
    worksites,
    programs,
    worksiteId,
    month,
    cutoffDate,
    payDate,
    orgNameOverride,
    rules,
    workContent,
    worksite,
    orgName,
    monthLabel,
    shiftMonth,
    overrides,
    storageKey,
    restore,
    persist,
    ov,
    shifts,
    loading,
    error,
    loadedAt,
    LAST_WORKSITE_KEY,
    loadMeta,
    load,
    toRecord,
    sheetsFor,
    sheets,
    roundingDiff,
    signedWon,
    rounding,
    plannedAfter,
    totals,
    isConfirmed,
    confirmedCount,
    toggleConfirmed,
    confirmAllClean,
    confirmedIds,
    days,
    won,
    md,
    rulesItems,
    tab,
    ISSUE_KIND,
    issueFilter,
    issueRows,
    issueCounts,
    shownIssues,
    copyAskList,
    askText,
    shiftById,
    editing,
    editForm,
    editSaving,
    editError,
    editWindow,
    issueQueue,
    queuePos,
    openEditor,
    stepIssue,
    markOffDay,
    restoreOffDay,
    isoAt,
    saveEdit,
    undoSave,
    panelId,
    panelPerson,
    panelChanges,
    panelChangesError,
    loadPanelChanges,
    openPanel,
    panelEdit,
    weekdaysOpen,
    weekdayDraft,
    openWeekdays,
    toggleDraft,
    setRowDraft,
    saveWeekdays,
    resetWeekdaysToGuess,
    plannedEditing,
    openPlanned,
    savePlannedTime,
    resetPlannedTime,
    plannedOff,
    rowKey,
    selected,
    selectableRows,
    selectedRows,
    allSelected,
    toggleRow,
    toggleAll,
    bulkOffDay,
    bulkConfirm,
    bulkRunning,
    bulkDone,
    askBulk,
    runBulk,
    exportSettings,
    importInput,
    importSettings,
    rulesOpen,
    holidaysText,
    openRules,
    closeRules,
    docKind,
    focusId,
    focused,
    births,
    printTargets,
    printKind,
    precheck,
    precheckNotes,
    doPrint,
    confirmPrint,
    toggleWeekday,
    setNum,
    MONEY_FIELDS,
    hwpxBusy,
    saveBytes,
    exportHwpx,
    payslipBusy,
    exportPayslipXlsx,
    exportLedger,
    activity,
    activitySpans,
    activityOpen,
    activityLoading,
    openActivity,
    resetActivityDays,
    activityPeople,
    activitySpanOf,
    setActivitySpan,
    activitySheets,
    printActivity,
    exportActivityHwpx,
  }
}
