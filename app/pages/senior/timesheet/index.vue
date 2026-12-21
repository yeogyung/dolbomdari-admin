<!--
  출근부·임금명세서 만들기(MVP, 2026-12-20) — 출결 기록을 읽어 공동체사업단 양식의 출근부(1인 1장)·임금명세서(1인 1장)·
  임금지급대장(엑셀)을 채운다. 한 달 표·확인 필요에서 출결을 바로 고칠 수 있다(기존 「기록 수정」과 같은 저장, 수정 이력 남음).
  손으로 넣는 값(수당·공제·생년월일·근무 요일·계산 기준)은 이 브라우저에만 저장한다.
  설계: 서대문시니어클럽/출근부·명세서_MVP_설계_v0.1.md · 부품은 app/features/timesheet/ (전역 이름 없이 직접 불러 씀)
-->
<script setup lang="ts">
import type { AttendanceShift, Program, Worksite } from '~/types/dbo'
import { downloadExcel, type ExcelColumn } from '~/utils/excel'
import { attendanceVersion, isAttendanceConflict } from '~/utils/attendanceState'
import {
  buildPersonSheet,
  datesOfMonth,
  defaultRules,
  hmText,
  hoursNum,
  ISSUE_LABELS,
  recordsUntil,
  seoulMinutes,
  WEEKDAY_KO,
  weekdayOf,
  weekdaysText,
  windowFor,
  type DayLine,
  type DayRecord,
  type EditForm,
  type Issue,
  type PersonSheet,
  type TimesheetRules,
} from '~/features/timesheet/calc'
import TsMonthGrid from '~/features/timesheet/TsMonthGrid.vue'
import TsEditDialog from '~/features/timesheet/TsEditDialog.vue'
import TsDocuments from '~/features/timesheet/TsDocuments.vue'
import TsHelp from '~/features/timesheet/TsHelp.vue'
import TsPersonPanel from '~/features/timesheet/TsPersonPanel.vue'
import { buildTimesheetHwpx } from '~/features/timesheet/hwpx'
import { buildPayslipXlsx } from '~/features/timesheet/xlsx'
import type { AttendanceChange } from '~/types/dbo'

useAdminHeader().setHeader('출근부·명세서 만들기')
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
interface Override {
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
const overrides = ref<Record<string, Override>>({})
const storageKey = computed(() => `timesheet:${worksiteId.value}:${month.value}`)
let restoring = false
function restore() {
  restoring = true
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey.value) ?? 'null')
    overrides.value = saved?.overrides ?? {}
    rules.value = saved?.rules ?? defaultRules(month.value, cutoffDate.value)
    workContent.value = saved?.workContent ?? { am: '오전조 근무', pm: '오후조 근무' }
    if (saved?.payDate) payDate.value = saved.payDate
    if (saved?.cutoffDate) cutoffDate.value = saved.cutoffDate
    orgNameOverride.value = saved?.orgName ?? ''
  } catch {
    overrides.value = {}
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
      rules: rules.value,
      workContent: workContent.value,
      payDate: payDate.value,
      cutoffDate: cutoffDate.value,
      orgName: orgNameOverride.value,
    }),
  )
}
watch([overrides, rules, workContent, payDate, cutoffDate, orgNameOverride], persist, { deep: true })
const ov = (id: string) => (overrides.value[id] ??= {})

// ── 불러오기(바꾸면 자동) ─────────────────────────────────
const shifts = ref<AttendanceShift[]>([])
const loading = ref(false)
const error = ref('')
const loadedAt = ref('')
let seq = 0
const LAST_WORKSITE_KEY = 'timesheet:lastWorksite'

async function loadMeta() {
  try {
    const [ws, ps] = await Promise.all([api.listAllWorksites(), api.listPrograms()])
    worksites.value = ws
    programs.value = ps.items
    // 마지막으로 고른 근무지를 기억한다(이 브라우저). 없거나 사라졌으면 청춘식당
    const last = localStorage.getItem(LAST_WORKSITE_KEY)
    worksiteId.value ||=
      (last && ws.some((w) => w.id === last) ? last : '') || ws.find((w) => w.name.includes('청춘식당'))?.id || ''
  } catch (e) {
    error.value = dboErrorMessage(e)
  }
}
async function load({ keepSettings = false } = {}) {
  if (!worksiteId.value) return
  const my = ++seq
  loading.value = true
  error.value = ''
  if (!keepSettings) restore()
  rules.value.cutoffDate = cutoffDate.value
  rules.value.today = todayStr()
  rules.value.nowMinutes = seoulMinutes(new Date().toISOString())
  try {
    const all: AttendanceShift[] = []
    const last = datesOfMonth(month.value).at(-1)!
    const until = recordsUntil(rules.value)
    const to = until < last ? until : last
    for (let page = 1; ; page++) {
      const res = await api.listAttendance({ page, size: 100, from: `${month.value}-01`, to, worksiteId: worksiteId.value })
      all.push(...res.items)
      if (all.length >= res.total || !res.items.length) break
    }
    if (my !== seq) return
    shifts.value = all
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
watch(worksiteId, (id) => id && localStorage.setItem(LAST_WORKSITE_KEY, id))
watch(cutoffDate, (v) => {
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
  return [...byPerson.entries()]
    .map(([id, p]) => {
      const o = overrides.value[id] ?? {}
      return buildPersonSheet(
        {
          directoryId: id,
          name: p.name,
          records: p.records,
          weekdays: o.weekdays,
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
    .sort((a, b) => (a.team ?? '').localeCompare(b.team ?? '') || a.name.localeCompare(b.name, 'ko'))
}
const sheets = computed<PersonSheet[]>(() => sheetsFor(rules.value))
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
const editForm = ref<EditForm>({ status: 'present', start: '', end: '', memo: '' })
const editSaving = ref(false)
const editError = ref('')
const editWindow = computed(() =>
  editing.value?.line.team ? windowFor(rules.value, editing.value.line.team, editing.value.line.date) : null,
)
const issueQueue = computed(() => issueRows.value.filter((r) => r.line.shiftId && r.line.date <= todayStr()))
const queuePos = computed(() => {
  if (!editing.value || !issueQueue.value.length) return null
  const i = issueQueue.value.findIndex((r) => r.line.shiftId === editing.value!.line.shiftId)
  return i < 0 ? null : { index: i, total: issueQueue.value.length }
})
function openEditor(person: PersonSheet, line: DayLine) {
  if (line.kind === 'planned') return openPlanned(person, line)
  if (!line.shiftId || line.date > todayStr()) return
  const st = shiftById.value.get(line.shiftId)?.attendance?.status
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
      memo: f.memo.trim() || null,
      expectedUpdatedAt: shift ? attendanceVersion(shift) : undefined,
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
      editError.value = '다른 곳에서 먼저 고친 기록입니다. 새로 불러왔으니 다시 확인해 주세요.'
      await load({ keepSettings: true })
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
  for (const [id, ws] of Object.entries(weekdayDraft.value)) ov(id).weekdays = ws
  weekdaysOpen.value = false
  toast.add({ title: '근무 요일 저장함', color: 'success' })
}
function resetWeekdaysToGuess() {
  for (const id of Object.keys(weekdayDraft.value)) delete ov(id).weekdays
  weekdaysOpen.value = false
  toast.add({ title: '근무 요일을 출근 기록 추정값으로 되돌림', color: 'neutral' })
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
    const w = r.line.team ? windowFor(rules.value, r.line.team, r.line.date) : null
    try {
      if (!r.line.shiftId) throw new Error('기록 없음')
      await api.patchAttendance(r.line.shiftId, {
        status: job.action,
        startedAt: job.action === 'present' && w ? isoAt(r.line.date, w.start) : null,
        endedAt: job.action === 'present' && w ? isoAt(r.line.date, w.end) : null,
        method: 'manual',
        memo: null,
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
    restore()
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
const printKind = ref<'timesheet' | 'payslip'>('timesheet')
/** 출력 전 점검(Toast: 열린 기록이 있으면 승인 막음 · Homebase: 급여 전 점검) — 막지는 않고 남은 일을 보여 준다 */
const precheck = ref<{ kind: 'timesheet' | 'payslip'; only?: PersonSheet } | null>(null)
const precheckNotes = computed(() => {
  const targets = precheck.value?.only ? [precheck.value.only] : sheets.value
  const issues = targets.reduce((a, p) => a + p.issueCount, 0)
  const unconfirmed = targets.filter((p) => !isConfirmed(p)).length
  const planned = targets.reduce((a, p) => a + p.plannedDays, 0)
  const notes: string[] = []
  if (issues) notes.push(`정리 안 된 기록 ${issues}건은 출근부에 「확인 필요」로 찍힙니다.`)
  if (unconfirmed) notes.push(`${targets.length}명 중 ${unconfirmed}명은 아직 검토 전입니다.`)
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
    team: p.team === 'am' ? '오전반' : '오후반',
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
</script>

<template>
  <div class="flex flex-col gap-5 print:hidden">
    <!-- 도구줄 -->
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex flex-wrap items-center gap-2">
        <label class="relative">
          <span class="sr-only">근무지</span>
          <select v-model="worksiteId" class="h-10 appearance-none rounded-full border border-slate-200 bg-white pl-4 pr-9 text-sm font-semibold text-slate-800">
            <option value="" disabled>근무지 선택</option>
            <option v-for="w in worksites" :key="w.id" :value="w.id">{{ w.name }}</option>
          </select>
          <span class="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">▼</span>
        </label>
        <div class="flex items-center rounded-full border border-slate-200 bg-white">
          <button type="button" class="grid size-10 place-items-center text-slate-500 hover:text-slate-900" aria-label="이전 달" @click="shiftMonth(-1)">‹</button>
          <span class="min-w-24 text-center text-sm font-semibold text-slate-900">{{ monthLabel }}</span>
          <button type="button" class="grid size-10 place-items-center text-slate-500 hover:text-slate-900" aria-label="다음 달" @click="shiftMonth(1)">›</button>
        </div>
        <label class="flex h-10 items-center gap-1 rounded-full border border-slate-200 bg-white pl-4 pr-2 text-sm" title="이 날 다음부터는 근무 예정으로 채웁니다">
          <span class="text-slate-500">출근부 마감</span>
          <input v-model="cutoffDate" type="date" class="h-8 border-0 bg-transparent px-1 font-semibold text-slate-900" />
        </label>
        <button type="button" class="flex h-10 items-center rounded-full border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50" :disabled="!sheets.length" @click="openWeekdays">근무 요일</button>
        <button type="button" class="flex h-10 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50" @click="openRules">
          계산 기준 <span class="size-1.5 rounded-full bg-amber-400" title="기관 확인 전" />
        </button>
      </div>
      <div class="flex items-center gap-3 text-xs text-slate-400">
        <span v-if="loading">불러오는 중…</span>
        <span v-else-if="loadedAt">{{ loadedAt }} 기준</span>
        <button v-if="loadedAt" type="button" class="text-slate-500 hover:text-slate-900 hover:underline" :disabled="loading" @click="load({ keepSettings: true })">새로고침</button>
      </div>
    </div>
    <p v-if="error" class="rounded-xl bg-rose-50 px-4 py-2 text-sm text-rose-700">{{ error }}</p>

    <template v-if="sheets.length">
      <!-- 단계(Gusto 급여 처리 · Deputy 승인 화면 참고) — 정리 → 검토 → 출력 -->
      <nav class="grid grid-cols-2 gap-2 lg:grid-cols-4" aria-label="출근부 만들기 단계">
        <button
          type="button"
          class="flex items-center justify-between rounded-2xl px-5 py-4 text-left transition"
          :class="tab === 'grid' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'"
          @click="tab = 'grid'"
        >
          <span class="font-semibold">한 달 표</span>
          <span class="text-sm opacity-70">{{ totals.people }}명</span>
        </button>
        <button
          type="button"
          class="flex items-center justify-between rounded-2xl px-5 py-4 text-left transition"
          :class="tab === 'issues' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'"
          @click="tab = 'issues'"
        >
          <span><span class="mr-1.5 opacity-60">1</span><span class="font-semibold">기록 정리</span></span>
          <span v-if="totals.issues" class="rounded-full bg-rose-500 px-2 py-0.5 text-sm font-semibold text-white">{{ totals.issues }}건</span>
          <span v-else class="text-sm font-semibold text-emerald-500">끝</span>
        </button>
        <button
          type="button"
          class="flex items-center justify-between rounded-2xl px-5 py-4 text-left transition"
          :class="tab === 'output' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'"
          @click="tab = 'output'"
        >
          <span><span class="mr-1.5 opacity-60">2</span><span class="font-semibold">사람별 검토</span></span>
          <span class="text-sm tabular-nums" :class="confirmedCount === totals.people ? 'font-semibold text-emerald-500' : 'opacity-70'">{{ confirmedCount }} / {{ totals.people }}명</span>
        </button>
        <button
          type="button"
          class="flex items-center justify-between rounded-2xl bg-blue-600 px-5 py-4 text-left text-white transition hover:bg-blue-700"
          @click="doPrint('timesheet')"
        >
          <span class="whitespace-nowrap"><span class="mr-1.5 opacity-70">3</span><span class="font-semibold">출근부 출력</span></span>
          <span class="text-sm opacity-80">{{ totals.people }}명</span>
        </button>
      </nav>

      <TsMonthGrid
        v-if="tab === 'grid'"
        :sheets="sheets"
        :days="days"
        :rules="rules"
        :today="todayStr()"
        :planned-after="plannedAfter"
        :confirmed-ids="confirmedIds"
        @edit="openEditor"
        @person="openPanel"
      />

      <!-- 확인 필요 -->
      <section v-else-if="tab === 'issues'" class="rounded-3xl bg-white">
        <div class="flex flex-wrap items-center gap-2 px-5 py-4">
          <button
            v-for="f in ([['', `전체 ${issueRows.length}`], ...Object.entries(ISSUE_KIND).map(([k, v]) => [k, `${v.label} ${issueCounts[k]}`])] as [string, string][])"
            :key="f[0]"
            type="button"
            class="rounded-full px-3 py-1 text-sm"
            :class="issueFilter === f[0] ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'"
            @click="issueFilter = f[0] as typeof issueFilter"
          >
            {{ f[1] }}
          </button>
          <span class="ml-auto flex items-center gap-1.5">
            <AppButton size="sm" variant="outline" color="neutral" @click="copyAskList">담당자에게 물어볼 목록 복사</AppButton>
            <TsHelp align="right">이름과 날짜를 카톡에 붙여 넣기 좋게 복사합니다.</TsHelp>
          </span>
        </div>
        <div v-if="selected.size" class="flex flex-wrap items-center gap-2 border-t border-slate-100 bg-blue-50 px-5 py-2.5 text-sm">
          <span class="font-semibold text-slate-800">{{ selected.size }}건 선택</span>
          <AppButton size="sm" variant="outline" color="neutral" @click="bulkOffDay">쉬는 날</AppButton>
          <AppButton size="sm" variant="outline" color="neutral" @click="askBulk('present')">예정 시간으로 출근</AppButton>
          <AppButton size="sm" variant="outline" color="neutral" @click="askBulk('absent')">결석</AppButton>
          <button type="button" class="ml-auto text-xs text-slate-500 hover:underline" @click="selected = new Set()">선택 해제</button>
        </div>
        <p v-if="!shownIssues.length" class="px-5 pb-10 pt-4 text-center text-sm text-slate-500">정리할 기록이 없습니다.</p>
        <table v-else class="w-full text-sm">
          <thead class="border-y border-slate-100 text-left text-xs text-slate-500">
            <tr><th class="w-10 pl-5"><input type="checkbox" class="size-4" :checked="allSelected" aria-label="모두 선택" @change="toggleAll" /></th><th class="px-2 py-2 font-medium">이름</th><th class="font-medium">날짜</th><th class="font-medium">기록</th><th class="font-medium">내용</th><th class="font-medium">메모</th><th /></tr>
          </thead>
          <tbody>
            <tr
              v-for="r in shownIssues"
              :key="r.person.directoryId + r.line.date"
              class="border-b border-slate-100 last:border-0 hover:bg-slate-50"
              :class="r.line.shiftId && r.line.date <= todayStr() ? 'cursor-pointer' : ''"
              @click="r.line.shiftId && r.line.date <= todayStr() && openEditor(r.person, r.line)"
            >
              <td class="pl-5" @click.stop><input v-if="r.line.shiftId && r.line.date <= todayStr()" type="checkbox" class="size-4" :checked="selected.has(rowKey(r))" :aria-label="`${r.person.name} ${md(r.line.date)} 선택`" @change="toggleRow(r)" /></td>
              <td class="px-2 py-2.5 font-semibold text-slate-900"><button type="button" class="hover:text-blue-600 hover:underline" @click.stop="openPanel(r.person)">{{ r.person.name }}</button> <span class="ml-1 text-xs font-normal text-slate-400">{{ r.person.team === 'am' ? '오전' : '오후' }}</span></td>
              <td class="tabular-nums">{{ md(r.line.date) }}</td>
              <td class="tabular-nums text-slate-500">{{ r.line.rawIn || r.line.rawOut ? `${r.line.rawIn ?? ''} ~ ${r.line.rawOut ?? ''}` : '' }}</td>
              <td class="text-rose-600">{{ r.line.issues.filter((i) => i !== 'edited').map((i) => ISSUE_LABELS[i]).join(', ') }}</td>
              <td class="text-slate-500">{{ r.line.memo }}</td>
              <td class="whitespace-nowrap pr-5 text-right">
                <span v-if="r.line.shiftId && r.line.date <= todayStr()" class="text-xs font-semibold text-slate-400">고치기 ›</span>
              </td>
            </tr>
          </tbody>
        </table>
      </section>

      <!-- 출력 -->
      <section v-else class="grid gap-4 lg:grid-cols-[300px_1fr]">
        <aside class="h-fit overflow-hidden rounded-3xl bg-white">
          <div class="border-b border-slate-100 px-5 py-3">
            <p class="text-sm text-slate-500">근무시간 {{ hmText(totals.minutes) }} · 지급 {{ won(totals.gross) }}원<span v-if="totals.plannedDays" class="text-slate-400"> (근무 예정 {{ totals.plannedDays }}일 포함)</span></p>
            <button type="button" class="mt-1 text-xs text-blue-600 hover:underline" @click="confirmAllClean">정리할 기록 없는 사람 모두 검토 끝</button>
          </div>
          <div class="border-b border-slate-100 px-5 py-3">
            <p class="mb-2 text-xs font-semibold text-slate-500">{{ sheets.length }}명 전체</p>
            <div class="grid grid-cols-2 gap-1.5 text-sm">
              <button type="button" class="rounded-lg border border-slate-200 px-2 py-1.5 text-left hover:bg-slate-50" :disabled="hwpxBusy" @click="exportHwpx()">출근부 <span class="text-xs text-slate-400">한글</span></button>
              <button type="button" class="rounded-lg border border-slate-200 px-2 py-1.5 text-left hover:bg-slate-50" :disabled="payslipBusy" @click="exportPayslipXlsx()">명세서 <span class="text-xs text-slate-400">엑셀</span></button>
              <button type="button" class="rounded-lg border border-slate-200 px-2 py-1.5 text-left hover:bg-slate-50" @click="doPrint('payslip')">명세서 <span class="text-xs text-slate-400">인쇄</span></button>
              <button type="button" class="rounded-lg border border-slate-200 px-2 py-1.5 text-left hover:bg-slate-50" @click="exportLedger">임금지급대장 <span class="text-xs text-slate-400">엑셀</span></button>
            </div>
          </div>
          <ul class="max-h-[70vh] overflow-y-auto">
            <li v-for="p in sheets" :key="p.directoryId">
              <button
                type="button"
                class="flex w-full items-center justify-between gap-2 border-b border-slate-100 px-5 py-2.5 text-left last:border-0"
                :class="focused?.directoryId === p.directoryId ? 'bg-blue-50' : 'hover:bg-slate-50'"
                @click="focusId = p.directoryId"
              >
                <span class="min-w-0">
                  <span class="font-semibold text-slate-900">{{ p.name }}</span>
                  <span v-if="p.issueCount" class="ml-1.5 text-xs font-semibold text-rose-600">정리 {{ p.issueCount }}</span>
                  <span v-else-if="isConfirmed(p)" class="ml-1.5 text-xs font-semibold text-emerald-600">검토 끝</span>
                </span>
                <span class="text-sm tabular-nums text-slate-700">{{ won(p.pay.net) }}</span>
              </button>
            </li>
          </ul>
        </aside>

        <div v-if="focused" class="flex flex-col gap-3">
          <div class="rounded-3xl bg-white p-5">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <p class="text-base font-bold text-slate-900">{{ focused.name }} <span class="ml-1 text-sm font-normal text-slate-400">{{ focused.team === 'am' ? '오전반' : '오후반' }} · {{ focused.workedDays }}일<template v-if="focused.plannedDays"> + 근무 예정 {{ focused.plannedDays }}일</template></span></p>
              <label class="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" class="size-4" :checked="isConfirmed(focused)" @change="toggleConfirmed(focused)" /> 검토 끝
              </label>
            </div>
            <div class="mt-4 flex flex-wrap items-center gap-1.5 text-sm">
              <span class="mr-1 text-slate-500">근무 요일</span>
              <span class="font-semibold text-slate-800">{{ weekdaysText(focused.weekdays) }}</span>
              <button type="button" class="ml-1 text-xs text-blue-600 hover:underline" @click="openWeekdays">바꾸기</button>
              <template v-if="overrides[focused.directoryId]?.offDates?.length">
                <span class="ml-4 text-slate-500">쉬는 날로 뺀 날</span>
                <span v-for="d in overrides[focused.directoryId]!.offDates" :key="d" class="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
                  {{ md(d) }}<button type="button" class="text-slate-400 hover:text-slate-700" :aria-label="`${md(d)} 다시 근무일로`" @click="restoreOffDay(focused, d)">×</button>
                </span>
              </template>
            </div>
            <div class="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <label class="flex flex-col gap-1 text-xs text-slate-500">생년월일
                <input :value="ov(focused.directoryId).birth ?? ''" placeholder="1950-01-01" class="h-9 rounded-lg border border-slate-200 px-2 text-sm text-slate-900" @input="ov(focused.directoryId).birth = ($event.target as HTMLInputElement).value" />
              </label>
              <label v-for="f in MONEY_FIELDS" :key="f.key" class="flex flex-col gap-1 text-xs text-slate-500">{{ f.label }}<template v-if="f.unit === '분'"> (분)</template>
                <input :value="ov(focused.directoryId)[f.key] ?? ''" inputmode="numeric" placeholder="0" class="h-9 rounded-lg border border-slate-200 px-2 text-right text-sm tabular-nums text-slate-900" @input="setNum(focused.directoryId, f.key, ($event.target as HTMLInputElement).value)" />
              </label>
            </div>
          </div>

          <div class="rounded-3xl bg-slate-100 p-4">
            <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div class="flex gap-2">
                <AppButton v-for="k in ([['timesheet', '출근부'], ['payslip', '임금명세서']] as const)" :key="k[0]" size="sm" :variant="docKind === k[0] ? 'solid' : 'outline'" :color="docKind === k[0] ? 'primary' : 'neutral'" @click="docKind = k[0]">{{ k[1] }}</AppButton>
              </div>
              <AppButton size="sm" variant="outline" color="neutral" @click="doPrint(docKind, focused)">{{ focused.name }} {{ docKind === 'timesheet' ? '출근부' : '명세서' }} 출력</AppButton>
            </div>
            <div class="overflow-x-auto">
              <div class="mx-auto w-fit rounded bg-white p-[10mm] shadow">
                <TsDocuments
                  :kind="docKind"
                  :sheets="[focused]"
                  :month="month"
                  :org-name="orgName"
                  :hourly-wage="rules.hourlyWage"
                  :work-content="workContent"
                  :planned-after="plannedAfter"
                  :pay-date="payDate"
                  :births="births"
                />
              </div>
            </div>
          </div>
        </div>
      </section>
    </template>

    <p v-else-if="!loading && loadedAt" class="rounded-3xl bg-white px-4 py-12 text-center text-sm text-slate-500">이 달 출결 기록이 없습니다.</p>
  </div>

  <TsPersonPanel
    v-if="panelPerson"
    :person="panelPerson"
    :today="todayStr()"
    :confirmed="isConfirmed(panelPerson)"
    :changes="panelChanges"
    :changes-error="panelChangesError"
    @close="panelId = ''"
    @edit="panelEdit"
    @confirm="toggleConfirmed(panelPerson)"
    @print="(k) => doPrint(k, panelPerson!)"
  />

  <TsEditDialog
    v-if="editing"
    v-model="editForm"
    :name="editing.person.name"
    :line="editing.line"
    :planned-start="editWindow?.start ?? null"
    :planned-end="editWindow?.end ?? null"
    :saving="editSaving"
    :error="editError"
    :queue-pos="queuePos"
    @close="editing = null"
    @save="saveEdit"
    @step="stepIssue"
    @offday="markOffDay"
  />

  <!-- 출력 전 확인 -->
  <div v-if="precheck" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 print:hidden" @click.self="precheck = null">
    <section class="w-[400px] max-w-full rounded-3xl bg-white p-6 shadow-2xl" role="dialog" aria-modal="true" aria-label="출력 전 확인">
      <h2 class="text-lg font-bold text-slate-900">{{ precheck.kind === 'timesheet' ? '출근부' : '임금명세서' }} 출력 <span class="text-sm font-normal text-slate-400">{{ precheck.only ? precheck.only.name : `${sheets.length}명` }}</span></h2>
      <div class="mt-3 space-y-1.5 text-sm leading-relaxed text-slate-700">
        <p v-for="(t, i) in precheckNotes" :key="i">{{ t }}</p>
        <p v-if="!precheckNotes.length">바로 출력할 수 있습니다.</p>
      </div>
      <div class="mt-6 flex justify-end gap-2">
        <AppButton variant="outline" color="neutral" @click="precheck = null">취소</AppButton>
        <AppButton @click="confirmPrint">출력</AppButton>
      </div>
    </section>
  </div>

  <!-- 복사가 막혔을 때 -->
  <div v-if="askText" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 print:hidden" @click.self="askText = ''">
    <section class="w-[520px] max-w-full rounded-3xl bg-white p-6 shadow-2xl">
      <h2 class="text-lg font-bold text-slate-900">물어볼 목록</h2>
      <textarea :value="askText" readonly rows="12" class="mt-3 w-full rounded-xl border border-slate-200 p-3 text-sm" @focus="($event.target as HTMLTextAreaElement).select()" />
      <div class="mt-4 flex justify-end"><AppButton @click="askText = ''">닫기</AppButton></div>
    </section>
  </div>

  <!-- 계산 기준 -->
  <div v-if="rulesOpen" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 print:hidden" @click.self="closeRules">
    <section class="w-[720px] max-w-full rounded-3xl bg-white p-6 shadow-2xl">
      <div class="flex items-center gap-2">
        <h2 class="text-lg font-bold text-slate-900">계산 기준</h2>
        <TsHelp align="left">일찍 출근하거나 늦게 퇴근해도 예정 시각까지만 셉니다. 지각·조퇴는 실제 시각대로 셉니다.</TsHelp>
      </div>
      <div class="mt-4 space-y-2">
        <p class="text-xs font-semibold text-slate-500">근무시간</p>
        <div v-for="(w, i) in rules.windows" :key="i" class="flex flex-wrap items-center gap-2 text-sm">
          <span class="w-12 font-semibold">{{ w.team === 'am' ? '오전반' : '오후반' }}</span>
          <input v-model="w.from" type="date" class="h-9 rounded-lg border border-slate-200 px-2" />
          <span class="text-slate-400">~</span>
          <input v-model="w.to" type="date" class="h-9 rounded-lg border border-slate-200 px-2" />
          <input v-model="w.start" type="time" class="h-9 rounded-lg border border-slate-200 px-2" />
          <span class="text-slate-400">–</span>
          <input v-model="w.end" type="time" class="h-9 rounded-lg border border-slate-200 px-2" />
        </div>
      </div>
      <div class="mt-5">
        <p class="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-500">시간 단위
          <TsHelp align="left">30분 단위로 바꾸면 4시간을 채운 날이 늘어 휴게 30분이 빠지는 날도 늘어납니다. 그래서 합계가 줄 수 있습니다.</TsHelp>
        </p>
        <div class="flex flex-wrap items-center gap-2">
          <AppButton v-for="o in ([['none', '분 단위'], ['favor30', '30분 단위']] as const)" :key="o[0]" size="sm" :variant="rounding === o[0] ? 'solid' : 'outline'" :color="rounding === o[0] ? 'primary' : 'neutral'" @click="rounding = o[0]">{{ o[1] }}</AppButton>
          <span v-if="sheets.length" class="text-xs text-slate-500">{{ rounding === 'favor30' ? '분 단위' : '30분 단위' }}로 바꾸면 지급액 {{ signedWon(-roundingDiff) }}</span>
        </div>
      </div>
      <div class="mt-5 grid grid-cols-2 gap-3 text-sm">
        <label v-for="(b, i) in rules.breaks" :key="i" class="flex flex-col gap-1 text-xs font-semibold text-slate-500">휴게
          <span class="flex items-center gap-1 font-normal text-slate-900">
            <input v-model.number="b.minWorkMinutes" type="number" class="h-9 w-16 rounded-lg border border-slate-200 px-2" />분 이상 근무 시
            <input v-model.number="b.breakMinutes" type="number" class="h-9 w-14 rounded-lg border border-slate-200 px-2" />분
          </span>
        </label>
        <label class="flex flex-col gap-1 text-xs font-semibold text-slate-500">시급(원)
          <input v-model.number="rules.hourlyWage" type="number" class="h-9 rounded-lg border border-slate-200 px-2 font-normal text-slate-900" />
        </label>
        <label class="flex flex-col gap-1 text-xs font-semibold text-slate-500">공휴일
          <input v-model="holidaysText" placeholder="2026-12-25" class="h-9 rounded-lg border border-slate-200 px-2 font-normal text-slate-900" />
        </label>
        <label class="flex flex-col gap-1 text-xs font-semibold text-slate-500">지급일
          <input v-model="payDate" type="date" class="h-9 rounded-lg border border-slate-200 px-2 font-normal text-slate-900" />
        </label>
        <label class="flex flex-col gap-1 text-xs font-semibold text-slate-500">사업단명
          <input v-model="orgNameOverride" :placeholder="orgName" class="h-9 rounded-lg border border-slate-200 px-2 font-normal text-slate-900" />
        </label>
        <label class="flex flex-col gap-1 text-xs font-semibold text-slate-500">근무내용(오전 / 오후)
          <span class="flex gap-1"><input v-model="workContent.am" class="h-9 w-full rounded-lg border border-slate-200 px-2 font-normal text-slate-900" /><input v-model="workContent.pm" class="h-9 w-full rounded-lg border border-slate-200 px-2 font-normal text-slate-900" /></span>
        </label>
      </div>
      <div class="mt-6 flex items-center justify-between gap-2">
        <span class="flex items-center gap-2 text-xs">
          <button type="button" class="text-slate-500 hover:underline" @click="exportSettings">설정 내보내기</button>
          <button type="button" class="text-slate-500 hover:underline" @click="importInput?.click()">가져오기</button>
          <input ref="importInput" type="file" accept="application/json,.json" class="hidden" @change="importSettings" />
          <TsHelp align="left">근무 요일, 쉬는 날, 검토 끝, 수당, 생년월일, 계산 기준은 이 컴퓨터에만 저장됩니다. 다른 컴퓨터에서 이어 하려면 내보낸 파일을 가져오세요. 파일에 생년월일이 들어 있습니다.</TsHelp>
        </span>
        <AppButton @click="closeRules">적용</AppButton>
      </div>
    </section>
  </div>

  <!-- A. 근무 요일 -->
  <div v-if="weekdaysOpen" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 print:hidden" @click.self="weekdaysOpen = false">
    <section class="flex max-h-[90vh] w-[560px] max-w-full flex-col rounded-3xl bg-white shadow-2xl" role="dialog" aria-modal="true" aria-label="근무 요일">
      <div class="flex items-center justify-between px-6 pt-5">
        <h2 class="text-lg font-bold text-slate-900">근무 요일</h2>
        <button type="button" class="text-xs text-slate-500 hover:underline" @click="resetWeekdaysToGuess">출근 기록 추정값으로</button>
      </div>
      <div class="mt-3 overflow-y-auto px-6">
        <table class="w-full text-sm">
          <thead class="sticky top-0 bg-white text-xs text-slate-500">
            <tr><th class="py-2 text-left font-medium">이름</th><th v-for="w in [1, 2, 3, 4, 5]" :key="w" class="w-11 font-medium">{{ WEEKDAY_KO[w] }}</th><th class="w-28" /></tr>
          </thead>
          <tbody>
            <tr v-for="p in sheets" :key="p.directoryId" class="border-t border-slate-100">
              <td class="py-2 font-semibold text-slate-900">{{ p.name }} <span class="ml-1 text-xs font-normal text-slate-400">{{ p.team === 'am' ? '오전' : '오후' }}</span></td>
              <td v-for="w in [1, 2, 3, 4, 5]" :key="w" class="text-center">
                <input type="checkbox" class="size-4" :checked="weekdayDraft[p.directoryId]?.includes(w)" :aria-label="`${p.name} ${WEEKDAY_KO[w]}`" @change="toggleDraft(p.directoryId, w)" />
              </td>
              <td class="text-right text-xs">
                <button type="button" class="text-slate-500 hover:text-blue-600" @click="setRowDraft(p.directoryId, [1, 3, 5])">월수금</button>
                <span class="mx-1 text-slate-300">·</span>
                <button type="button" class="text-slate-500 hover:text-blue-600" @click="setRowDraft(p.directoryId, [2, 4])">화목</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="flex justify-end gap-2 px-6 py-5">
        <AppButton variant="outline" color="neutral" @click="weekdaysOpen = false">취소</AppButton>
        <AppButton @click="saveWeekdays">저장</AppButton>
      </div>
    </section>
  </div>

  <!-- E. 예정 칸 -->
  <div v-if="plannedEditing" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 print:hidden" @click.self="plannedEditing = null">
    <section class="w-[380px] max-w-full rounded-3xl bg-white p-6 shadow-2xl" role="dialog" aria-modal="true" aria-label="예정 고치기">
      <p class="text-xs font-medium text-slate-500">근무 예정 · {{ plannedEditing.line.team === 'am' ? '오전반' : '오후반' }}</p>
      <h2 class="text-xl font-bold text-slate-900">{{ plannedEditing.person.name }}</h2>
      <p class="text-sm text-slate-600">{{ md(plannedEditing.line.date) }}</p>
      <div class="mt-4 flex items-end gap-2">
        <label class="flex flex-1 flex-col gap-1 text-xs font-semibold text-slate-500">출근<input v-model="plannedEditing.start" type="time" class="h-10 rounded-xl border border-slate-200 px-3 text-base font-normal text-slate-900" /></label>
        <label class="flex flex-1 flex-col gap-1 text-xs font-semibold text-slate-500">퇴근<input v-model="plannedEditing.end" type="time" class="h-10 rounded-xl border border-slate-200 px-3 text-base font-normal text-slate-900" /></label>
      </div>
      <div class="mt-5 flex items-center justify-between gap-2">
        <span class="flex items-center gap-2">
          <button type="button" class="text-sm font-semibold text-rose-600 hover:underline" @click="plannedOff">안 나옴</button>
          <button v-if="overrides[plannedEditing.person.directoryId]?.plannedTimes?.[plannedEditing.line.date]" type="button" class="text-sm text-slate-500 hover:underline" @click="resetPlannedTime">기본 시간으로</button>
        </span>
        <span class="flex gap-2">
          <AppButton variant="outline" color="neutral" @click="plannedEditing = null">취소</AppButton>
          <AppButton @click="savePlannedTime">저장</AppButton>
        </span>
      </div>
    </section>
  </div>

  <!-- B. 일괄 처리 확인(DB 저장) -->
  <div v-if="bulkConfirm" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 print:hidden" @click.self="!bulkRunning && (bulkConfirm = null)">
    <section class="w-[420px] max-w-full rounded-3xl bg-white p-6 shadow-2xl" role="dialog" aria-modal="true" aria-label="일괄 처리">
      <h2 class="text-lg font-bold text-slate-900">{{ bulkConfirm.rows.length }}건 {{ bulkConfirm.action === 'present' ? '예정 시간으로 출근' : '결석' }} 처리</h2>
      <p class="mt-1 text-sm text-slate-500">출결 기록이 바뀌고 수정 이력이 남습니다.</p>
      <ul class="mt-3 max-h-48 overflow-y-auto rounded-xl bg-slate-50 px-4 py-2 text-sm text-slate-700">
        <li v-for="r in bulkConfirm.rows" :key="rowKey(r)" class="py-0.5">{{ r.person.name }} · {{ md(r.line.date) }}</li>
      </ul>
      <div class="mt-5 flex items-center justify-end gap-2">
        <span v-if="bulkRunning" class="mr-auto text-sm tabular-nums text-slate-500">{{ bulkDone }} / {{ bulkConfirm.rows.length }}</span>
        <AppButton variant="outline" color="neutral" :disabled="bulkRunning" @click="bulkConfirm = null">취소</AppButton>
        <AppButton :loading="bulkRunning" @click="runBulk">처리</AppButton>
      </div>
    </section>
  </div>

  <!-- 인쇄 영역 -->
  <div id="ts-print" class="hidden print:block">
    <TsDocuments
      :kind="printKind"
      :sheets="printTargets"
      :month="month"
      :org-name="orgName"
      :hourly-wage="rules.hourlyWage"
      :work-content="workContent"
      :planned-after="plannedAfter"
      :pay-date="payDate"
      :births="births"
    />
  </div>
</template>

<style>
.ts-tab-on { box-shadow: inset 0 -2px 0 #2563eb; }
@media print {
  @page { size: A4 portrait; margin: 12mm; }
  body * { visibility: hidden !important; }
  #ts-print, #ts-print * { visibility: visible !important; }
  #ts-print { position: absolute; left: 0; top: 0; width: 100%; display: block !important; }
}
</style>
