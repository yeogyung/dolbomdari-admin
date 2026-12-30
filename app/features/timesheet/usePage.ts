/*
  출근부 화면(pages/senior/timesheet/book.vue)의 상태·동작 모음 — 불러오기·계산·고치기·일괄 처리·출력.
  화면 모양은 book.vue 와 features/timesheet 의 부품이 맡는다.
*/
import type { AttendanceShift, Program, Worksite } from '~/types/dbo'
import { downloadExcel, type ExcelColumn } from '~/utils/excel'
import { attendanceVersion, isAttendanceConflict } from '~/utils/attendanceState'
import {
  adjustBase,
  adjustError,
  buildPersonSheet,
  canAdjustLine,
  datesOfMonth,
  dayLine,
  defaultPayDate,
  fixedHolidays,
  hoursNum,
  isBulkable,
  ISSUE_LABELS,
  plannedLine,
  problemsOf,
  seoulMinutes,
  signed,
  WEEKDAY_KO,
  weekdayOf,
  withTeamNames,
  type DayLine,
  type EditForm,
  type Issue,
  type PersonSheet,
} from '~/features/timesheet/calc'
import { draftChanged, draftError, draftOf, type SettingsDraft, type TimesheetSettings } from '~/features/timesheet/settings'
import { buildTimesheetHwpx } from '~/features/timesheet/hwpx'
import { buildPayslipXlsx } from '~/features/timesheet/xlsx'
import { buildActivityHwpx } from '~/features/timesheet/activityHwpx'
import { buildActivitySheet, december2026, defaultActivityDays, type ActivityPlan, type ActivitySpan } from '~/features/timesheet/activityLog'
import type { AttendanceChange } from '~/types/dbo'
import type { HrDay } from '~/types/hr'
import type { PlannedRosterRow } from '~/utils/roster'

export interface Override {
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
}

export function useTimesheetPage() {
  const api = useDboAdmin()
  const toast = useToast()
  const todayStr = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date())

  // ── 조건 ───────────────────────────────────────────────
  const worksites = ref<Worksite[]>([])
  const programs = ref<Program[]>([])
  const worksiteId = ref('')
  const month = ref(todayStr().slice(0, 7))
  const payDate = ref(defaultPayDate(month.value))
  const orgNameOverride = ref('')
  /** 이 컴퓨터에 넣은 시급. 급여 화면의 월 시급을 읽을 수 없는 근무지에만 쓴다 */
  const localWage = ref(0)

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
  /** 이 컴퓨터에 저장된 값 전체. 옛 화면이 쓰던 칸(근무내용·계산 기준)도 지우지 않고 그대로 둔다 */
  let saved: any = null
  /** 옛 화면이 이 컴퓨터에만 저장해 둔 근무내용 — 설정 창에서 눌렀을 때만 입력 칸에 넣는다 */
  const localWorkContent = ref<{ am: string; pm: string } | null>(null)
  function restore() {
    restoring = true
    try {
      saved = JSON.parse(localStorage.getItem(storageKey.value) ?? 'null')
    } catch {
      // 저장값이 깨졌으면 전부 기본값으로 — 앞 근무지·달의 설정이 남아 새 열쇠로 저장되지 않게
      saved = null
    }
    const isCheongchun = (worksite.value?.name ?? '').includes('청춘식당')
    overrides.value = saved?.overrides ?? {}
    payDate.value = saved?.payDate || defaultPayDate(month.value)
    orgNameOverride.value = saved?.orgName ?? ''
    activity.value = saved?.activity ?? null
    activitySpans.value = saved?.activitySpans ?? {}
    // 옛 저장값(v3 전)의 10,500원은 모든 근무지의 기본값이었다 → 청춘식당이 아니면 「정하지 않음」으로 본다
    const old = saved?.rules
    const oldWage = old && !(old.v !== 3 && old.hourlyWage === 10500 && !isCheongchun) ? old.hourlyWage : undefined
    localWage.value = saved?.hourlyWage ?? oldWage ?? (isCheongchun ? 10500 : 0)
    const wc = saved?.workContent
    localWorkContent.value = wc?.am || wc?.pm ? { am: wc.am ?? '', pm: wc.pm ?? '' } : null
    nextTick(() => (restoring = false))
  }
  function persist() {
    if (!worksiteId.value || restoring) return
    saved = {
      ...saved,
      overrides: overrides.value,
      activity: activity.value ?? undefined,
      activitySpans: activitySpans.value,
      hourlyWage: localWage.value,
      payDate: payDate.value,
      orgName: orgNameOverride.value,
    }
    localStorage.setItem(storageKey.value, JSON.stringify(saved))
  }
  watch([overrides, localWage, payDate, orgNameOverride, activity, activitySpans], persist, { deep: true })
  const ov = (id: string) => (overrides.value[id] ??= {})

  // ── 불러오기(바꾸면 자동) ─────────────────────────────────
  /** 출결 목록 — 이름과, 고칠 때 동시 수정을 막는 버전(updated_at)을 여기서 읽는다 */
  const shifts = ref<AttendanceShift[]>([])
  /** 근무별 인정시간·상태 — 급여와 같은 서버 계산 */
  const serverDays = ref<HrDay[]>([])
  /** 내일부터 이달 말까지의 예정 근무(근무표) */
  const plannedRows = ref<PlannedRosterRow[]>([])
  /** 예정 근무를 못 읽은 까닭. 있으면 합계에 예정이 빠져 있다 */
  const plannedError = ref('')
  /** 휴무 관리에 등록한 날 */
  const siteHolidays = ref<string[]>([])
  const now = ref({ today: todayStr(), nowMinutes: seoulMinutes(new Date().toISOString()) })
  const settings = ref<TimesheetSettings | null>(null)
  const workContent = computed(() => ({ am: settings.value?.workContentAm ?? '', pm: settings.value?.workContentPm ?? '' }))
  /** 급여 화면(HR)의 이 근무지·이 달 월 시급. 없으면 null(급여 관리 근무지가 아니거나 권한이 없음) — 그때만 localWage 를 쓴다 */
  const siteRate = ref<number | null>(null)
  /** 시급 조회 상태. 끝나기 전이나 실패했을 때는 이 컴퓨터의 시급이 섞이므로 금액을 보이거나 출력하지 않는다 */
  const rateState = ref<'loading' | 'ready' | 'failed'>('loading')
  const wageReady = computed(() => rateState.value === 'ready')
  const hrApi = useHrApi()
  async function loadRate(my: number) {
    // 이미 읽은 시급이 있으면 다시 읽는 동안 그 값을 그대로 쓴다
    if (rateState.value !== 'ready') rateState.value = 'loading'
    try {
      const access = await hrApi.access()
      let rate: number | null = null
      for (const inst of institutionsWith(access, 'payroll_manager')) {
        const site = (await hrApi.rates(inst.value, payrollMonth(month.value))).find((w) => w.worksiteId === worksiteId.value)
        if (!site) continue
        rate = site.current?.hourlyRateWon ?? null
        break
      }
      if (my !== seq) return
      siteRate.value = rate
      rateState.value = 'ready'
    } catch (e: any) {
      if (my !== seq) return
      console.error('[timesheet] HR 시급 조회 실패', e)
      // 권한이 없는 사람은 원래 이 컴퓨터에 넣은 시급을 쓴다. 그 밖의 실패는 맞는 시급을 알 수 없다
      if (rateState.value !== 'ready') rateState.value = e?.statusCode === 403 ? 'ready' : 'failed'
    }
  }
  const retryRate = () => loadRate(seq)
  const hourlyWage = computed(() => siteRate.value ?? localWage.value)
  /** 사람별 배정(근무표) — 활동일지의 사람·활동 기간에 쓴다 */
  const assignedPeriods = ref<Record<string, { weekdays: number[]; from: string | null; to: string | null; start: string; end: string }[]>>({})
  /** 아직 시작하지 않은 달(1일이 오늘보다 뒤) — 읽을 기록이 없다 */
  const notStarted = ref(false)
  /** 이 근무지에 배정된 사람의 이름(명부) — 아직 시작하지 않은 달의 활동일지에 쓴다 */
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
      serverDays.value = []
      plannedRows.value = []
      plannedError.value = ''
      siteHolidays.value = []
      assignedPeriods.value = {}
      settings.value = null
      siteRate.value = null
      rateState.value = 'loading'
      // 앞 근무지·달에서 인쇄한 서류를 비운다 — 브라우저에서 바로 인쇄(Ctrl+P)해도 옛 기록이 나오지 않게
      printIds.value = []
      printKind.value = 'timesheet'
      restore()
    }
    const site = worksiteId.value
    const mon = month.value
    const today = todayStr()
    const first = `${mon}-01`
    const last = datesOfMonth(mon).at(-1)!
    now.value = { today, nowMinutes: seoulMinutes(new Date().toISOString()) }
    notStarted.value = first > today
    try {
      const [sheet, all, planned, periods] = await Promise.all([
        api.timesheet(site, mon),
        notStarted.value ? [] : loadShifts(site, first, today < last ? today : last),
        loadPlanned(site, first, last),
        // 배정을 못 읽어도 출근부는 뜬다
        loadAssignments(site, first, last).catch(() => ({})),
      ])
      if (my !== seq) return
      applySettings(sheet.settings)
      serverDays.value = sheet.days
      shifts.value = all
      plannedRows.value = planned.rows
      plannedError.value = planned.error
      siteHolidays.value = planned.holidays
      assignedPeriods.value = periods
      loadRate(my)
      loadedAt.value = new Intl.DateTimeFormat('ko-KR', { timeStyle: 'short', timeZone: 'Asia/Seoul' }).format(new Date())
    } catch (e: any) {
      if (my === seq) error.value = e?.data?.error === 'forbidden' ? '맡은 근무지의 출근부만 볼 수 있습니다.' : dboErrorMessage(e)
    } finally {
      if (my === seq) loading.value = false
    }
  }
  async function loadShifts(site: string, from: string, to: string) {
    const all: AttendanceShift[] = []
    for (let page = 1; ; page++) {
      const res = await api.listAttendance({ page, size: 100, from, to, worksiteId: site })
      all.push(...res.items)
      if (all.length >= res.total || !res.items.length) return all
    }
  }
  /** 근무표의 예정 근무. 못 읽어도 오늘까지의 기록은 보여 주되 합계에 예정이 없다는 것을 알린다 */
  async function loadPlanned(site: string, from: string, to: string): Promise<{ rows: PlannedRosterRow[]; holidays: string[]; error: string }> {
    try {
      const r = await api.roster(site, from, to, { includePlanned: '1' })
      if (!r.plannedRows) throw new Error('예정 근무가 없는 응답')
      return { rows: r.plannedRows, holidays: r.holidays, error: '' }
    } catch (e: any) {
      console.error('[timesheet] 예정 근무 조회 실패', e)
      const code = e?.data?.error
      const why =
        code === 'planned_overlap'
          ? '근무표에 시간이 겹치는 근무가 있습니다.'
          : code === 'schedule_changed'
            ? '근무일 변경이 처리되는 중이거나 근무표와 맞지 않습니다.'
            : '근무표를 불러오지 못했습니다.'
      return { rows: [], holidays: [], error: why }
    }
  }
  type Period = { weekdays: number[]; from: string | null; to: string | null; start: string; end: string }
  async function loadAssignments(site: string, first: string, last: string) {
    const periods: Record<string, Period[]> = {}
    for (let page = 1; ; page++) {
      const res = await api.listAssignments({ page, size: 100, worksiteId: site })
      for (const a of res.items) {
        if ((a.period_start && a.period_start > last) || (a.period_end && a.period_end < first)) continue
        ;(periods[a.directory_id] ??= []).push({
          weekdays: a.weekdays.map((w) => w % 7),
          from: a.period_start,
          to: a.period_end,
          start: a.start_time.slice(0, 5),
          end: a.end_time.slice(0, 5),
        })
      }
      if (page * 100 >= res.total || !res.items.length) return periods
    }
  }
  onMounted(async () => {
    await loadMeta()
    await load()
  })
  /** 불러오기 실패 뒤 다시 시도 — 고른 근무지와 달은 그대로 둔다. 근무지 목록부터 실패했으면 목록도 다시 읽는다 */
  async function retry() {
    error.value = ''
    if (!worksites.value.length) await loadMeta()
    if (!error.value) await load({ keepSettings: !!settings.value })
  }
  watch([worksiteId, month], () => load())
  // 화면을 오래 켜 두었다가 돌아오면 「오늘」과 지금 시각을 새로 잡는다(어제의 빈 기록이 근무 예정으로 남지 않게)
  let lastLoad = Date.now()
  function onVisible() {
    if (document.visibilityState !== 'visible' || loading.value || editing.value || settingsOpen.value) return
    if (todayStr() !== now.value.today || Date.now() - lastLoad > 30 * 60 * 1000) load({ keepSettings: true })
  }
  onMounted(() => document.addEventListener('visibilitychange', onVisible))
  onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisible))
  watch(worksiteId, (id) => id && localStorage.setItem(LAST_WORKSITE_KEY, id))
  // ── 계산 ───────────────────────────────────────────────
  const sheets = computed<PersonSheet[]>(() => {
    const byPerson = new Map<string, { name: string; lines: DayLine[] }>()
    const add = (id: string, name: string | undefined, line: DayLine) => {
      const p = byPerson.get(id) ?? { name: '', lines: [] }
      p.name ||= name ?? ''
      p.lines.push(line)
      byPerson.set(id, p)
    }
    const names = new Map(shifts.value.map((x) => [x.directory_id, x.directory?.name]))
    // 내일부터는 근무표의 예정 근무로 채운다. 미리 만들어진 근무 행은 하루 쉼·변경이 늦게 반영될 수 있어 쓰지 않는다
    for (const d of serverDays.value) if (d.workDate <= now.value.today) add(d.directoryId, names.get(d.directoryId), dayLine(d, now.value))
    for (const r of plannedRows.value) add(r.directoryId, r.name, plannedLine(r, settings.value?.unpaidBreakMinutes ?? 0))
    return withTeamNames(
      [...byPerson.entries()]
        .map(([id, p]) => {
          const o = overrides.value[id] ?? {}
          return buildPersonSheet(
            {
              directoryId: id,
              name: p.name || '(이름 없음)',
              lines: p.lines,
              offDates: o.offDates,
              educationMinutes: o.educationMinutes,
              holidayPay: o.holidayPay,
              nightPay: o.nightPay,
              deductions: { health: o.health, employment: o.employment, other: o.other },
            },
            hourlyWage.value,
          )
        })
        .sort((a, b) => a.team.localeCompare(b.team) || a.name.localeCompare(b.name, 'ko')),
    )
  })
  /** 날짜 줄에 붉게 보일 날 — 날짜가 고정된 공휴일과 휴무 관리에 등록한 날 */
  const holidays = computed(() => [...new Set([...fixedHolidays(month.value), ...siteHolidays.value])].sort())
  /** 반이 둘인 근무지인가(오전반·오후반으로 나눠 부른다) */
  const twoTeams = computed(() => new Set(sheets.value.map((p) => p.team).filter(Boolean)).size > 1)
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

  // ── 확인 필요 ───────────────────────────────────────────
  type IssueKind = 'early' | 'missing' | 'no_record' | 'odd'
  const ISSUE_KIND: Record<IssueKind, { label: string; match: (i: Issue[]) => boolean }> = {
    early: { label: '조퇴 확인', match: (i) => i.includes('early_leave') },
    missing: { label: '출근·퇴근 누락', match: (i) => i.includes('missing_checkin') || i.includes('missing_checkout') },
    no_record: { label: '기록 없음', match: (i) => i.includes('no_record') },
    odd: { label: '그 밖의 확인', match: (i) => i.some((x) => x === 'odd_time' || x === 'no_memo' || x === 'recheck' || x === 'multiple') },
  }
  const issueFilter = ref<IssueKind | ''>('')
  const issueRows = computed(() =>
    sheets.value.flatMap((p) => p.lines.filter((l) => problemsOf(l).length).map((l) => ({ person: p, line: l }))),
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
            : l.issues.includes('early_leave')
              ? `기록 ${l.rawIn}~${l.rawOut} — 예정(${l.planEnd})보다 ${l.earlyBy}분 일찍 퇴근하셨는데 맞나요?`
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
  const editTab = ref<'minutes' | 'times'>('times')
  const adjustForm = ref({ delta: 0, reason: '' })
  const issueQueue = computed(() => issueRows.value.filter((r) => r.line.shiftId && r.line.date <= todayStr()))
  const queuePos = computed(() => {
    if (!editing.value || !issueQueue.value.length) return null
    const i = issueQueue.value.findIndex((r) => r.line.shiftId === editing.value!.line.shiftId)
    return i < 0 ? null : { index: i, total: issueQueue.value.length }
  })
  function openEditor(person: PersonSheet, line: DayLine) {
    // 아직 오지 않은 날은 근무표에서 바꾼다. 오늘까지는 출결 고치기 창
    if (line.kind === 'planned') return void (plannedInfo.value = { person, line })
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
    adjustForm.value = { delta: 0, reason: '' }
    // 시각이 다 찍힌 날은 인정시간부터, 빠진 날은 시각부터 연다
    editTab.value = canAdjustLine(line) ? 'minutes' : 'times'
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
    // 이유 없이 고친 기록은 급여가 인정하지 않는다(서버 no_memo) — 저장한 뒤 다시 확인할 기록이 되지 않게 먼저 받는다
    if (working && !f.memo.trim() && !shift?.attendance?.memo?.trim()) return void (editError.value = '고친 이유를 적어 주세요.')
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
        editError.value = '다른 곳에서 먼저 고친 기록입니다. 확인 후 다시 저장해 주세요.'
      } else {
        editError.value = dboErrorMessage(e)
      }
    } finally {
      editSaving.value = false
    }
  }

  /** 인정시간 조정 — 찍힌 시각은 그대로 두고 급여와 함께 쓰는 인정 분만 바꾼다. 조정한 사람과 이유가 서버에 쌓인다 */
  async function saveAdjust(goNext: boolean) {
    const cur = editing.value
    if (!cur?.line.shiftId) return
    const { delta, reason } = adjustForm.value
    const problem = adjustError(cur.line, delta, reason)
    if (problem) return void (editError.value = problem)
    const shiftId = cur.line.shiftId
    editSaving.value = true
    editError.value = ''
    /** 다시 읽은 값으로 창을 채우되 적던 이유는 남긴다. 조정할 분은 바뀐 시간을 보고 다시 고르게 비운다 */
    const reopen = async (message: string) => {
      await load({ keepSettings: true })
      const fresh = sheets.value.flatMap((p) => p.lines.map((l) => ({ p, l }))).find((x) => x.l.shiftId === shiftId)
      if (fresh) {
        openEditor(fresh.p, fresh.l)
        adjustForm.value.reason = reason
      }
      editError.value = message
    }
    try {
      await api.adjustMinutes({ shiftId, adjustMinutes: delta, expectedMinutes: adjustBase(cur.line)!, reason: reason.trim() })
      toast.add({ title: `${cur.person.name} ${md(cur.line.date)} ${delta ? `인정시간 ${signed(delta)}분 조정함` : '예정 시간대로 인정함'}`, color: 'success' })
      await load({ keepSettings: true })
      const next = goNext ? issueQueue.value.find((r) => r.line.shiftId !== shiftId) : null
      if (next) openEditor(next.person, next.line)
      else editing.value = null
    } catch (e: any) {
      const message = hrFail('timesheet.adjust', e)
      if (e?.data?.error === 'hr_minutes_changed') await reopen(message)
      // 응답을 잃었으면 저장됐는지 모른다 — 다시 누르면 30분이 두 번 들어갈 수 있어 지금 값을 먼저 보여 준다
      else if (isMaybeSaved(e)) await reopen('저장 여부를 확인하지 못했습니다. 시간이 그대로면 다시 저장해 주세요.')
      else editError.value = message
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
      if (!now) return void toast.add({ title: '되돌리지 못했습니다', description: '해당 칸에서 직접 고쳐 주세요.', color: 'warning' })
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

  /** 예정 칸을 눌렀을 때 — 여기서 고치지 않고 근무표로 안내한다(근무표가 예정 근무의 유일한 기준) */
  const plannedInfo = ref<{ person: PersonSheet; line: DayLine } | null>(null)

  // ── B. 확인 필요 여러 건 한꺼번에(Clockify·Deputy 일괄 승인 참고) ─────────────
  const rowKey = (r: { person: PersonSheet; line: DayLine }) => `${r.person.directoryId}|${r.line.shiftId ?? r.line.date}`
  const selected = ref<Set<string>>(new Set())
  const selectableRows = computed(() => shownIssues.value.filter((r) => isBulkable(r.line)))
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
  /** 출근으로 바꿀 때 적는 이유 — 이유가 없으면 급여가 인정하지 않는다 */
  const bulkMemo = ref('')
  function askBulk(action: 'present' | 'absent') {
    bulkConfirm.value = { action, rows: selectedRows.value }
    bulkDone.value = 0
    bulkMemo.value = ''
  }
  async function runBulk() {
    const job = bulkConfirm.value
    if (!job || (job.action === 'present' && !bulkMemo.value.trim())) return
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
          memo: bulkMemo.value.trim() || had?.memo || null,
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

  // ── 설정(서버 저장) — 근무내용·무급 휴게 ────────────────────────────
  const settingsOpen = ref(false)
  const settingsDraft = ref<SettingsDraft>(draftOf(null))
  const settingsSaving = ref(false)
  const settingsError = ref('')
  /** 다른 사람이 먼저 저장한 값 — 덮어쓰지 않고 보여 준 뒤 어느 쪽을 쓸지 고르게 한다 */
  const settingsConflict = ref<TimesheetSettings | null>(null)
  const settingsDirty = computed(() => draftChanged(settingsDraft.value, settings.value))
  function resetSettingsDraft() {
    settingsDraft.value = draftOf(settings.value)
    settingsError.value = ''
    settingsConflict.value = null
  }
  /** 새로 읽은 설정을 넣는다. 설정 창이 열려 있으면 입력 칸도 읽은 값으로 채운다 */
  function applySettings(next: TimesheetSettings) {
    // 고치던 중이면 그대로 둔다 — 저장 번호가 옛것이라 그사이 다른 사람이 저장했으면 서버가 충돌로 알려 준다
    if (settings.value && settingsOpen.value && settingsDirty.value) return
    settings.value = next
    if (settingsOpen.value) resetSettingsDraft()
  }
  function fillLocalWorkContent() {
    if (localWorkContent.value) settingsDraft.value = { ...settingsDraft.value, ...localWorkContent.value }
  }
  async function saveSettings() {
    const cur = settings.value
    if (!cur || settingsSaving.value) return
    settingsError.value = draftError(settingsDraft.value) ?? ''
    if (settingsError.value) return
    const site = worksiteId.value
    const mon = month.value
    settingsSaving.value = true
    try {
      const d = settingsDraft.value
      const res = await api.saveTimesheetSettings({
        worksiteId: site,
        month: mon,
        workContentAm: d.am.trim(),
        workContentPm: d.pm.trim(),
        unpaidBreakMinutes: Number(d.breakMinutes),
        version: cur.version,
      })
      settings.value = res.settings
      resetSettingsDraft()
      toast.add({ title: '설정 저장함', color: 'success' })
      // 휴게가 바뀌면 지난 날의 인정시간도 서버에서 다시 계산된다
      await load({ keepSettings: true })
    } catch (e: any) {
      const code = e?.data?.error
      if (code === 'settings_conflict') {
        try {
          settingsConflict.value = (await api.timesheet(site, mon)).settings
        } catch {
          settingsError.value = '다른 사람이 먼저 저장했습니다. 잠시 뒤 다시 시도해 주세요.'
        }
      } else if (code === 'month_confirmed') settingsError.value = '급여를 확정한 달이 있어 무급 휴게는 바꿀 수 없습니다. 근무내용만 저장할 수 있습니다.'
      else {
        console.error('[timesheet] 설정 저장 실패', e)
        settingsError.value = '저장하지 못했습니다. 다시 저장해 주세요.'
      }
    } finally {
      settingsSaving.value = false
    }
  }
  /** 충돌 뒤 — 저장된 내용을 쓰거나, 내 입력을 남기고 최신 번호로 다시 저장할 준비를 한다 */
  function resolveConflict(use: 'theirs' | 'mine') {
    const latest = settingsConflict.value
    if (!latest) return
    settings.value = latest
    settingsConflict.value = null
    if (use === 'mine') return saveSettings()
    resetSettingsDraft()
    return load({ keepSettings: true })
  }

  // ── 출력 ───────────────────────────────────────────────
  const docKind = ref<'timesheet' | 'payslip'>('timesheet')
  const focusId = ref('')
  const focused = computed(() => sheets.value.find((p) => p.directoryId === focusId.value) ?? sheets.value[0] ?? null)
  const births = computed(() => Object.fromEntries(Object.entries(overrides.value).map(([id, o]) => [id, o.birth])))
  /** 인쇄할 사람. 기록은 지금 화면의 것을 쓴다 */
  const printIds = ref<string[]>([])
  const printTargets = computed(() => sheets.value.filter((p) => printIds.value.includes(p.directoryId)))
  const printKind = ref<'timesheet' | 'payslip' | 'activity'>('timesheet')
  /** 출력 전 점검(Toast: 열린 기록이 있으면 승인 막음 · Homebase: 급여 전 점검) — 막지는 않고 남은 일을 보여 준다 */
  const precheck = ref<{ kind: 'timesheet' | 'payslip'; only?: PersonSheet } | null>(null)
  /** 여러 명 인쇄에서 고른 사람. 창을 열 때 전원으로 시작한다 */
  const printPicked = ref<Set<string>>(new Set())
  const printPeople = computed(() => (precheck.value?.only ? [precheck.value.only] : sheets.value.filter((p) => printPicked.value.has(p.directoryId))))
  function togglePrintPick(ids: string[], on: boolean) {
    const next = new Set(printPicked.value)
    for (const id of ids) on ? next.add(id) : next.delete(id)
    printPicked.value = next
  }
  const precheckNotes = computed(() => {
    const targets = printPeople.value
    const issues = targets.reduce((a, p) => a + p.issueCount, 0)
    const planned = targets.reduce((a, p) => a + p.plannedDays, 0)
    const notes: string[] = []
    if (issues) notes.push(`정리 안 된 기록이 ${issues}건 있습니다. 확인해 주세요.`)
    if (planned) notes.push('예정 근무 시간이 포함되어 있을 수 있습니다. 확인해 주세요.')
    if (plannedError.value) notes.push(`${plannedError.value} 예정 근무가 빠져 있습니다.`)
    return notes
  })
  function doPrint(kind: 'timesheet' | 'payslip', only?: PersonSheet) {
    if (kind === 'payslip' && !wageReady.value) return
    printPicked.value = new Set(sheets.value.map((s) => s.directoryId))
    precheck.value = { kind, only }
  }
  async function confirmPrint() {
    const p = precheck.value
    const people = printPeople.value
    if (!p || !people.length) return
    printKind.value = p.kind
    printIds.value = people.map((x) => x.directoryId)
    precheck.value = null
    await nextTick()
    // 서식의 기관 로고가 다 읽힌 뒤 인쇄 창을 연다
    await Promise.all([...document.querySelectorAll<HTMLImageElement>('#ts-print img')].map((i) => i.decode().catch(() => {})))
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
      days: preset ? december2026(site) : defaultActivityDays(month.value, holidays.value, rosterTime()),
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
    if (!wageReady.value) return
    payslipBusy.value = true
    try {
      const targets = only ? [only] : sheets.value
      const bytes = await buildPayslipXlsx({
        sheets: targets,
        month: month.value,
        orgName: orgName.value,
        hourlyWage: hourlyWage.value,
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
    if (!wageReady.value) return
    const rows = sheets.value.map((p, i) => ({
      no: i + 1,
      name: p.name,
      team: p.teamName,
      days: p.workedDays + p.plannedDays,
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
    }))
    const cols: ExcelColumn[] = [
      { key: 'no', label: '연번' },
      { key: 'name', label: '성명' },
      { key: 'team', label: '조' },
      { key: 'days', label: '근무일수' },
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
    ]
    downloadExcel(`임금지급대장_${worksite.value?.name ?? ''}_${month.value}`, rows, cols)
  }

  return {
    notStarted,
    now,
    holidays,
    plannedError,
    localWage,
    hourlyWage,
    rateState,
    wageReady,
    retryRate,
    editTab,
    adjustForm,
    saveAdjust,
    plannedInfo,
    bulkMemo,
    settings,
    settingsOpen,
    settingsDraft,
    settingsDirty,
    settingsSaving,
    settingsError,
    settingsConflict,
    localWorkContent,
    resetSettingsDraft,
    fillLocalWorkContent,
    saveSettings,
    resolveConflict,
    siteRate,
    twoTeams,
    api,
    toast,
    todayStr,
    worksites,
    programs,
    worksiteId,
    month,
    payDate,
    orgNameOverride,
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
    retry,
    loadedAt,
    LAST_WORKSITE_KEY,
    loadMeta,
    load,
    sheets,
    totals,
    isConfirmed,
    confirmedCount,
    toggleConfirmed,
    confirmAllClean,
    confirmedIds,
    days,
    won,
    md,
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
    docKind,
    focusId,
    focused,
    births,
    printTargets,
    printKind,
    precheck,
    precheckNotes,
    printPicked,
    printPeople,
    togglePrintPick,
    doPrint,
    confirmPrint,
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
