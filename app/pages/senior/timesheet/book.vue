<!--
  출근부(새 화면, 2026-12-21) — 「대장 한 장」. 표 하나가 전부이고, 위에는 지금 할 일 한 줄과 버튼 하나만 둔다.
  · 정리할 기록이 남았으면 「정리하기」(옆에서 목록이 열림), 없으면 「출근부 출력」 — Gusto 의 「다음 할 일 하나」
  · 칸을 누르면 고치기, 이름을 누르면 그 사람 서랍(기록 / 출근부·명세서) — 시프티 달력형, Jibble
  · 출력은 「출력」 하나, 가끔 바꾸는 것은 「설정」 하나에 모았다
  상태·계산·저장은 features/timesheet/usePage.ts 에 있다.
-->
<script setup lang="ts">
import { WEEKDAY_KO, ISSUE_LABELS } from '~/features/timesheet/calc'
import { useTimesheetPage } from '~/features/timesheet/usePage'
import TsLedger from '~/features/timesheet/TsLedger.vue'
import TsEditDialog from '~/features/timesheet/TsEditDialog.vue'
import TsDocuments from '~/features/timesheet/TsDocuments.vue'
import TsActivityLog from '~/features/timesheet/TsActivityLog.vue'
import { dayMinutes, hoursLabel, planMinutes, planProblems } from '~/features/timesheet/activityLog'
import TsPersonDrawer from '~/features/timesheet/TsPersonDrawer.vue'

useAdminHeader().setHeader('출근부')
const t = reactive(useTimesheetPage())

const showHours = ref(false)
/** 담당자가 고친 기록의 파란 점 — 기본은 숨긴다(점이 많으면 표가 산만해서) */
const showEdited = ref(false)
const fixOpen = ref(false)
/** 표에서 여러 칸 고르기 — 고른 칸은 「정리하기」 목록의 선택과 같은 것을 쓴다(한꺼번에 처리도 같은 동작) */
const selecting = ref(false)
function toggleKeys(keys: string[]) {
  const next = new Set(t.selected)
  const allIn = keys.length > 0 && keys.every((k) => next.has(k))
  for (const k of keys) allIn ? next.delete(k) : next.add(k)
  t.selected = next
}
function stopSelecting() {
  selecting.value = false
  t.selected = new Set()
}
const menuOpen = ref(false)
const settingsOpen = ref(false)
const drawerTab = ref<'records' | 'docs'>('records')

const issueSummary = computed(() =>
  (
    [
      ['no_record', '기록 없음'],
      ['missing', '출근·퇴근 누락'],
      ['odd', '시간 확인'],
    ] as const
  )
    .filter(([k]) => t.issueCounts[k])
    .map(([k, label]) => `${label} ${t.issueCounts[k]}`)
    .join(' · '),
)
/** 근무 요일 창의 요일 칸 — 월~금. 토·일은 그 요일에 근무가 있는 사람이 있을 때만 보인다 */
const weekdayCols = computed(() => [1, 2, 3, 4, 5, ...[6, 0].filter((w) => t.sheets.some((p) => p.weekdays.includes(w)))])
const FILTERS = [
  ['', '전체'],
  ['no_record', '기록 없음'],
  ['missing', '출근·퇴근 누락'],
  ['odd', '시간 확인'],
] as const

const MENU = computed(() => ALL_MENU.value.filter((m) => t.sheets.length || m.label === '활동일지'))
const ALL_MENU = computed(() => [
  { label: '출근부', how: '인쇄', run: () => t.doPrint('timesheet') },
  { label: '출근부', how: '한글 파일', run: () => t.exportHwpx() },
  { label: '임금명세서', how: '인쇄', run: () => t.doPrint('payslip') },
  { label: '임금명세서', how: '엑셀 파일', run: () => t.exportPayslipXlsx() },
  { label: '임금지급대장', how: '엑셀 파일', run: () => t.exportLedger() },
  { label: '활동일지', how: '인쇄·한글 파일', run: () => t.openActivity() },
])
const md2 = (d: string) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8))}(${'일월화수목금토'[new Date(`${d}T00:00:00`).getDay()]})` : '')
function addActivityDay() {
  const days = t.activity!.days
  const last = [...days].sort((a, b) => a.date.localeCompare(b.date)).at(-1)
  days.push({ date: '', start: last?.start ?? '09:30', end: last?.end ?? '10:30' })
}
/** 달 중간에 시작하거나 그만둔 사람 — 활동 기간이 잡힌 사람만 줄로 보여 준다 */
const activityPartial = computed(() => t.activityPeople.filter((p) => t.activitySpanOf(p.directoryId).from || t.activitySpanOf(p.directoryId).to))
const partialPick = ref('')
function addPartial() {
  if (!partialPick.value) return
  t.setActivitySpan(partialPick.value, 'to', [...t.activity!.days].map((d) => d.date).filter(Boolean).sort().at(-1) ?? '')
  partialPick.value = ''
}
const activityProblems = computed(() => (t.activity ? planProblems(t.activity, t.month) : []))
const monthLast = computed(() => {
  const [y, m] = t.month.split('-').map(Number) as [number, number]
  return `${t.month}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`
})
const canPrintActivity = computed(() => !!t.activityPeople.length && !!t.activity?.days.length && !activityProblems.value.length)
function pick(run: () => void) {
  menuOpen.value = false
  run()
}
function openPerson(p: Parameters<typeof t.openPanel>[0]) {
  drawerTab.value = 'records'
  t.openPanel(p)
}
function openSettings() {
  t.openRules()
  settingsOpen.value = true
}
function closeSettings() {
  t.closeRules()
  settingsOpen.value = false
}
// 저장 전 확인 — 실제 출결 기록이 바뀌는 저장이라 한 번 묻는다. 「다시 묻지 않기」는 이 컴퓨터에 기억(설정에서 되돌림)
const SKIP_KEY = 'timesheet:skipSaveConfirm'
const skipConfirm = ref(false)
onMounted(() => (skipConfirm.value = localStorage.getItem(SKIP_KEY) === '1'))
const askBeforeSave = computed({
  get: () => !skipConfirm.value,
  set: (v: boolean) => {
    skipConfirm.value = !v
    v ? localStorage.removeItem(SKIP_KEY) : localStorage.setItem(SKIP_KEY, '1')
  },
})
const pendingSave = ref<{ next: boolean } | null>(null)
const dontAsk = ref(false)
const STATUS_KO: Record<string, string> = { present: '출근', late: '지각·조퇴', absent: '결석', excused: '인정 결석' }
const saveSummary = computed(() => {
  const e = t.editing
  if (!e) return { before: '', after: '' }
  const l = e.line
  const f = t.editForm
  const working = f.status === 'present' || f.status === 'late'
  return {
    before: l.rawIn || l.rawOut ? `${l.rawIn ?? '출근 없음'} ~ ${l.rawOut ?? '퇴근 없음'}` : l.kind === 'absent' ? '결석' : l.kind === 'excused' ? '인정 결석' : '찍힌 기록 없음',
    after: working ? `${STATUS_KO[f.status]} ${f.start} ~ ${f.end || '퇴근 없음'}` : (STATUS_KO[f.status] ?? ''),
  }
})
function requestSave(next: boolean) {
  const f = t.editForm
  const working = f.status === 'present' || f.status === 'late'
  // 시각이 빠졌거나 뒤바뀐 건 저장 쪽에서 바로 알려 준다(확인 창을 거치지 않음)
  if (skipConfirm.value || (working && (!f.start || (!!f.end && f.end <= f.start)))) return t.saveEdit(next)
  dontAsk.value = false
  pendingSave.value = { next }
}
function confirmSave() {
  const p = pendingSave.value
  if (!p) return
  if (dontAsk.value) askBeforeSave.value = false
  pendingSave.value = null
  t.saveEdit(p.next)
}
watch(
  () => t.editing,
  (e) => !e && (pendingSave.value = null),
)

const canFix = (r: { line: { shiftId: string | null; date: string } }) => !!r.line.shiftId && r.line.date <= t.todayStr()

const BTN = 'inline-flex h-10 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-4 text-[15px] font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50'
const BTN_PRIMARY = 'inline-flex h-10 items-center rounded-md bg-blue-600 px-5 text-[15px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50'
const INPUT = 'h-10 rounded-md border border-slate-300 bg-white px-2.5 text-[15px] text-slate-900'
const LABEL = 'flex flex-col gap-1 text-sm text-slate-600'
const OVERLAY = 'fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 print:hidden'
const DIALOG = 'max-w-full rounded-lg bg-white p-6 shadow-xl'
</script>

<template>
  <div class="flex flex-col gap-4 text-[15px] print:hidden">
    <!-- 무엇을 보고 있는지 · 출력 · 설정 -->
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex flex-wrap items-center gap-2">
        <span class="relative">
          <select v-model="t.worksiteId" aria-label="근무지" class="h-10 appearance-none rounded-md border border-slate-300 bg-white pl-3 pr-9 text-[15px] font-semibold text-slate-900">
            <option value="" disabled>근무지 선택</option>
            <option v-for="w in t.worksites" :key="w.id" :value="w.id">{{ w.name }}</option>
          </select>
          <span class="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-500">▾</span>
        </span>
        <div class="flex h-10 items-center rounded-md border border-slate-300 bg-white">
          <button type="button" class="h-full px-3 text-slate-500 hover:text-slate-900" aria-label="이전 달" @click="t.shiftMonth(-1)">‹</button>
          <span class="min-w-24 text-center font-semibold text-slate-900">{{ t.monthLabel }}</span>
          <button type="button" class="h-full px-3 text-slate-500 hover:text-slate-900" aria-label="다음 달" @click="t.shiftMonth(1)">›</button>
        </div>
      </div>
      <div class="flex items-center gap-2">
        <button type="button" :class="BTN" @click="openSettings">설정</button>
        <div class="relative">
          <button type="button" :class="BTN" :disabled="!t.sheets.length && !t.notStarted" :aria-expanded="menuOpen" @click="menuOpen = !menuOpen">출력 <span class="text-xs text-slate-400">▾</span></button>
          <template v-if="menuOpen">
            <div class="fixed inset-0 z-30" @click="menuOpen = false" />
            <ul class="absolute right-0 top-11 z-40 w-56 rounded-md border border-slate-300 bg-white py-1 shadow-lg">
              <li v-for="(m, i) in MENU" :key="i">
                <button type="button" class="flex w-full items-baseline justify-between px-4 py-2 text-left hover:bg-slate-50" @click="pick(m.run)">
                  <span class="text-slate-900">{{ m.label }}</span><span class="text-sm text-slate-500">{{ m.how }}</span>
                </button>
              </li>
            </ul>
          </template>
        </div>
      </div>
    </div>
    <p v-if="t.error" class="text-rose-700">{{ t.error }}</p>

    <template v-if="t.sheets.length">
      <!-- 지금 할 일 한 줄 -->
      <div class="flex flex-wrap items-center justify-between gap-3 border-y border-slate-300 py-3">
        <p v-if="t.totals.issues" class="text-slate-900">
          <b class="text-rose-700">정리할 기록 {{ t.totals.issues }}건</b>
          <span class="ml-3 text-slate-500">{{ issueSummary }}</span>
        </p>
        <p v-else class="text-slate-900">
          <b>정리할 기록이 없습니다.</b>
          <span class="ml-3 text-slate-500">{{ t.md(t.cutoffDate) }} 마감<template v-if="t.totals.plannedDays"> · 남은 날은 근무 예정으로 들어갑니다</template></span>
        </p>
        <span v-if="t.totals.issues" class="flex gap-2">
          <button type="button" :class="BTN" @click="selecting ? stopSelecting() : (selecting = true)">{{ selecting ? '고르기 끝' : '표에서 여러 칸 고르기' }}</button>
          <button type="button" :class="BTN_PRIMARY" @click="fixOpen = true">정리하기</button>
        </span>
        <button v-else type="button" :class="BTN_PRIMARY" @click="t.doPrint('timesheet')">출근부 출력</button>
      </div>

      <p v-if="!t.rules.hourlyWage" class="text-slate-700">
        이 근무지는 시급이 정해지지 않아 지급액을 계산하지 않았습니다.
        <button type="button" class="text-blue-700 hover:underline" @click="openSettings">설정에서 시급 넣기</button>
      </p>

      <!-- 여러 칸 고르기 -->
      <div v-if="selecting" class="flex flex-wrap items-center gap-2 border border-blue-200 bg-blue-50 px-4 py-2.5">
        <template v-if="t.selectedRows.length">
          <b class="mr-1 text-slate-900">{{ t.selectedRows.length }}칸을</b>
          <button type="button" :class="BTN" @click="t.askBulk('present')">예정 시간대로 출근</button>
          <button type="button" :class="BTN" @click="t.askBulk('absent')">결석</button>
          <button type="button" :class="BTN" title="출결 기록은 그대로 두고 출근부에서만 뺍니다" @click="t.bulkOffDay">쉬는 날</button>
          <button type="button" class="ml-2 text-sm text-slate-600 hover:underline" @click="t.selected = new Set()">선택 풀기</button>
        </template>
        <p v-else class="text-slate-700">붉은 칸을 눌러 고르세요. 이름을 누르면 그 사람의 붉은 칸 전부, 날짜를 누르면 그날의 붉은 칸 전부를 고릅니다.</p>
      </div>

      <TsLedger
        :sheets="t.sheets"
        :days="t.days"
        :rules="t.rules"
        :today="t.todayStr()"
        :planned-after="t.plannedAfter"
        :show-hours="showHours"
        :show-edited="showEdited"
        :no-wage="!t.rules.hourlyWage"
        :selecting="selecting"
        :selected="t.selected"
        @edit="t.openEditor"
        @person="openPerson"
        @select="toggleKeys"
      />

      <div class="flex flex-wrap items-center justify-between gap-3 text-sm text-slate-500">
        <p>
          ✓ 출근 &nbsp; / 결석 &nbsp; ○ 근무 예정 &nbsp; <span class="bg-rose-50 px-1.5 text-rose-400">–</span> 기록 없음 &nbsp;
          <span class="bg-rose-50 px-1 font-semibold text-rose-700">붉은 칸</span> 정리할 기록 &nbsp; <span class="text-slate-400">+숫자</span> 근무 예정분
          <template v-if="showEdited"> &nbsp; <i class="mb-0.5 inline-block size-1.5 rounded-full bg-blue-500 align-middle" /> 담당자가 고친 기록</template>
        </p>
        <p class="flex items-center gap-4">
          <label class="flex cursor-pointer items-center gap-1.5"><input v-model="showHours" type="checkbox" class="size-4" /> 칸에 근무시간 보기</label>
          <label class="flex cursor-pointer items-center gap-1.5"><input v-model="showEdited" type="checkbox" class="size-4" /> 고친 기록 표시</label>
          <span>{{ t.loading ? '불러오는 중' : `${t.loadedAt} 기준` }}</span>
          <button type="button" class="text-blue-700 hover:underline" :disabled="t.loading" @click="t.load({ keepSettings: true })">새로고침</button>
        </p>
      </div>
    </template>
    <p v-else-if="t.loading" class="py-16 text-center text-slate-500">불러오는 중</p>
    <p v-else-if="t.loadedAt && t.notStarted" class="border-y border-slate-300 py-16 text-center text-slate-500">아직 시작하지 않은 달입니다. 그 달이 되면 출결 기록이 여기에 나옵니다.</p>
    <p v-else-if="t.loadedAt && !t.error" class="border-y border-slate-300 py-16 text-center text-slate-500">이 달 출결 기록이 없습니다.</p>
  </div>

  <!-- 정리하기: 옆에서 열리는 목록 -->
  <div v-if="fixOpen" class="fixed inset-0 z-40 flex justify-end bg-slate-900/30 print:hidden" @click.self="fixOpen = false">
    <aside class="flex h-full w-[720px] max-w-full flex-col bg-white text-[15px] shadow-xl" role="dialog" aria-modal="true" aria-label="정리할 기록">
      <header class="border-b border-slate-200 px-6 pt-5">
        <div class="flex items-start justify-between gap-3">
          <h2 class="text-xl font-bold text-slate-900">정리할 기록 {{ t.issueRows.length }}건</h2>
          <button type="button" class="grid size-8 place-items-center text-lg text-slate-400 hover:text-slate-900" aria-label="닫기" @click="fixOpen = false">✕</button>
        </div>
        <div class="mt-4 flex items-end justify-between gap-3">
          <nav class="flex gap-5 text-sm">
            <button
              v-for="f in FILTERS"
              :key="f[0]"
              type="button"
              class="pb-2.5"
              :class="t.issueFilter === f[0] ? 'tb-on font-semibold text-slate-900' : 'text-slate-500 hover:text-slate-900'"
              @click="t.issueFilter = f[0]"
            >
              {{ f[1] }} {{ f[0] ? t.issueCounts[f[0]] : t.issueRows.length }}
            </button>
          </nav>
          <button type="button" class="pb-2.5 text-sm text-blue-700 hover:underline" title="이름과 날짜를 카톡에 붙여 넣기 좋게 복사합니다" @click="t.copyAskList">현장에 물어볼 목록 복사</button>
        </div>
      </header>

      <div v-if="t.selectedRows.length" class="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-6 py-2.5 text-sm">
        <b class="mr-1 text-slate-900">{{ t.selectedRows.length }}건을</b>
        <button type="button" :class="BTN" @click="t.askBulk('present')">예정 시간대로 출근</button>
        <button type="button" :class="BTN" @click="t.askBulk('absent')">결석</button>
        <button type="button" :class="BTN" @click="t.bulkOffDay">쉬는 날</button>
        <button type="button" class="ml-auto text-slate-500 hover:underline" @click="t.selected = new Set()">선택 풀기</button>
      </div>

      <div class="flex-1 overflow-y-auto">
        <p v-if="!t.shownIssues.length" class="px-6 py-16 text-center text-slate-500">정리할 기록이 없습니다.</p>
        <table v-else class="w-full tabular-nums">
          <thead class="sticky top-0 bg-white text-left text-sm text-slate-500">
            <tr class="border-b border-slate-200">
              <th class="w-12 py-2.5 pl-6"><input type="checkbox" class="size-4" :checked="t.allSelected" aria-label="모두 선택" @change="t.toggleAll" /></th>
              <th class="font-normal">이름</th>
              <th class="font-normal">날짜</th>
              <th class="font-normal">찍힌 기록</th>
              <th class="pr-6 font-normal">문제</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="r in t.shownIssues"
              :key="t.rowKey(r)"
              class="border-b border-slate-100"
              :class="canFix(r) ? 'cursor-pointer hover:bg-slate-50' : ''"
              @click="canFix(r) && t.openEditor(r.person, r.line)"
            >
              <td class="py-2.5 pl-6" @click.stop><input v-if="canFix(r)" type="checkbox" class="size-4" :checked="t.selected.has(t.rowKey(r))" :aria-label="`${r.person.name} ${t.md(r.line.date)} 선택`" @change="t.toggleRow(r)" /></td>
              <td class="font-semibold text-slate-900">{{ r.person.name }} <span class="ml-1 text-sm font-normal text-slate-400">{{ r.person.teamName.replace('반', '') }}</span></td>
              <td>{{ t.md(r.line.date) }}</td>
              <td class="text-slate-500">{{ r.line.rawIn || r.line.rawOut ? `${r.line.rawIn ?? ''} ~ ${r.line.rawOut ?? ''}` : '' }}</td>
              <td class="pr-6 text-rose-700">{{ r.line.issues.filter((i) => i !== 'edited').map((i) => ISSUE_LABELS[i]).join(', ') }}<template v-if="r.line.memo"> <span class="text-slate-500">· {{ r.line.memo }}</span></template></td>
            </tr>
          </tbody>
        </table>
      </div>
    </aside>
  </div>

  <!-- 한 사람 서랍 -->
  <TsPersonDrawer
    v-if="t.panelPerson"
    v-model:tab="drawerTab"
    :person="t.panelPerson"
    :today="t.todayStr()"
    :changes="t.panelChanges"
    :changes-error="t.panelChangesError"
    :off-dates="t.overrides[t.panelPerson.directoryId]?.offDates ?? []"
    @close="t.panelId = ''"
    @edit="t.panelEdit"
    @restore="(d) => t.restoreOffDay(t.panelPerson!, d)"
  >
    <template #docs>
      <div class="p-5 text-[15px]">
        <div class="flex items-center justify-between gap-3">
          <div class="flex rounded-md border border-slate-300 bg-white p-0.5 text-sm">
            <button
              v-for="k in ([['timesheet', '출근부'], ['payslip', '임금명세서']] as const)"
              :key="k[0]"
              type="button"
              class="rounded px-3 py-1.5"
              :class="t.docKind === k[0] ? 'bg-slate-900 font-semibold text-white' : 'text-slate-600 hover:text-slate-900'"
              @click="t.docKind = k[0]"
            >
              {{ k[1] }}
            </button>
          </div>
          <button type="button" :class="BTN" @click="t.doPrint(t.docKind, t.panelPerson!)">이 사람만 인쇄</button>
        </div>
        <details v-if="t.docKind === 'payslip'" class="mt-4 border border-slate-300 bg-white">
          <summary class="cursor-pointer px-4 py-2.5 text-slate-700">생년월일, 수당, 공제 넣기</summary>
          <div class="grid grid-cols-4 gap-3 px-4 pb-4">
          <label :class="LABEL">생년월일
            <input :value="t.overrides[t.panelPerson.directoryId]?.birth ?? ''" placeholder="1950-01-01" :class="INPUT" @input="t.ov(t.panelPerson!.directoryId).birth = ($event.target as HTMLInputElement).value" />
          </label>
          <label v-for="f in t.MONEY_FIELDS" :key="f.key" :class="LABEL">{{ f.label }} ({{ f.unit }})
            <input :value="t.overrides[t.panelPerson.directoryId]?.[f.key] ?? ''" inputmode="numeric" :class="[INPUT, 'text-right tabular-nums']" @input="t.setNum(t.panelPerson!.directoryId, f.key, ($event.target as HTMLInputElement).value)" />
          </label>
          </div>
        </details>
        <div class="mx-auto mt-4 w-fit bg-white p-[6mm] shadow">
          <TsDocuments
            :kind="t.docKind"
            :sheets="[t.panelPerson]"
            :month="t.month"
            :org-name="t.orgName"
            :hourly-wage="t.rules.hourlyWage"
            :work-content="t.workContent"
            :planned-after="t.plannedAfter"
            :pay-date="t.payDate"
            :births="t.births"
          />
        </div>
      </div>
    </template>
  </TsPersonDrawer>

  <TsEditDialog
    v-if="t.editing"
    v-model="t.editForm"
    :name="t.editing.person.name"
    :team-name="t.editing.person.teamName"
    :line="t.editing.line"
    :planned-start="t.editWindow?.start ?? null"
    :planned-end="t.editWindow?.end ?? null"
    :saving="t.editSaving"
    :error="t.editError"
    :queue-pos="t.queuePos"
    @close="t.editing = null"
    @save="requestSave"
    @step="t.stepIssue"
    @offday="t.markOffDay"
  />

  <!-- 저장 전 확인 -->
  <div v-if="pendingSave && t.editing" class="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/40 p-4 print:hidden" @click.self="pendingSave = null">
    <section :class="[DIALOG, 'w-[440px] text-[15px]']" role="dialog" aria-modal="true" aria-label="저장 전 확인">
      <h2 class="text-lg font-bold text-slate-900">실제 출결 기록이 바뀝니다</h2>
      <p class="mt-1 text-slate-600">어드민 출퇴근 기록과 앱에도 바뀐 값으로 보입니다.</p>
      <dl class="mt-4 border-y border-slate-200 py-3">
        <div class="flex justify-between gap-3"><dt class="text-slate-500">{{ t.editing.person.name }} · {{ t.md(t.editing.line.date) }}</dt></div>
        <div class="mt-1.5 flex justify-between gap-3"><dt class="text-slate-500">지금</dt><dd class="tabular-nums text-slate-900">{{ saveSummary.before }}</dd></div>
        <div class="mt-1 flex justify-between gap-3"><dt class="text-slate-500">바꾼 뒤</dt><dd class="font-semibold tabular-nums text-slate-900">{{ saveSummary.after }}</dd></div>
      </dl>
      <div class="mt-5 flex items-center justify-between gap-2">
        <label class="flex cursor-pointer items-center gap-2 text-sm text-slate-600"><input v-model="dontAsk" type="checkbox" class="size-4" /> 다시 묻지 않기</label>
        <span class="flex gap-2">
          <button type="button" :class="BTN" @click="pendingSave = null">취소</button>
          <button type="button" :class="BTN_PRIMARY" @click="confirmSave">저장</button>
        </span>
      </div>
    </section>
  </div>

  <!-- 활동일지 시간표 — 이 달 날짜별 활동시간을 정하고 인쇄한다 -->
  <div v-if="t.activityOpen && t.activity" :class="OVERLAY" @click.self="t.activityOpen = false">
    <section :class="[DIALOG, 'flex max-h-full w-[760px] flex-col']" role="dialog" aria-modal="true" aria-label="활동일지">
      <div class="flex items-start justify-between gap-3">
        <div>
          <h2 class="text-lg font-bold text-slate-900">활동일지 · {{ t.activityLoading ? '사람 불러오는 중' : `${t.activityPeople.length}명` }}</h2>
          <p class="mt-1 text-sm text-slate-600">출퇴근 기록이 아니라 아래 시간표대로 모든 사람에게 같은 내용이 들어갑니다.</p>
        </div>
        <button type="button" class="grid size-8 place-items-center text-lg text-slate-400 hover:text-slate-900" aria-label="닫기" @click="t.activityOpen = false">✕</button>
      </div>
      <div class="mt-4 flex-1 space-y-5 overflow-y-auto pr-1">
        <div class="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
          <label class="block">활동내용<input v-model="t.activity.content" placeholder="도시락 배달" :class="[INPUT, 'mt-1 w-full']" /></label>
          <label class="block">활동장소<input v-model="t.activity.place" placeholder="재가대상 가정" :class="[INPUT, 'mt-1 w-full']" /></label>
          <label class="block">수요처 담당자<input v-model="t.activity.client" placeholder="이름과 직함" :class="[INPUT, 'mt-1 w-full']" /></label>
          <div class="grid grid-cols-2 gap-2">
            <label class="block">담당자<input v-model="t.activity.manager" placeholder="사회복지사 이름" :class="[INPUT, 'mt-1 w-full']" /></label>
            <label class="block">연락처<input v-model="t.activity.managerTel" :class="[INPUT, 'mt-1 w-full']" /></label>
          </div>
        </div>

        <div>
          <div class="flex items-baseline justify-between">
            <h3 class="font-semibold text-slate-900">이 달 시간표 <span class="ml-1 font-normal tabular-nums text-slate-600">{{ t.activity.days.length }}일 · {{ hoursLabel(planMinutes(t.activity)) }}시간</span></h3>
            <button type="button" class="text-sm text-slate-500 hover:text-blue-700 hover:underline" @click="t.resetActivityDays">처음 값으로</button>
          </div>
          <table class="mt-2 w-full text-sm tabular-nums">
            <thead class="text-left text-slate-500">
              <tr class="border-b border-slate-200"><th class="py-2 font-normal">날짜</th><th class="font-normal">시작</th><th class="font-normal">종료</th><th class="font-normal">시간</th><th class="font-normal">교육·행사 이름 (배달이 아닌 날만)</th><th /></tr>
            </thead>
            <tbody>
              <tr v-for="(d, i) in t.activity.days" :key="i" class="border-b border-slate-100">
                <td class="py-1.5"><input v-model="d.date" type="date" :min="`${t.month}-01`" :max="monthLast" :class="[INPUT, 'h-9 w-40']" /></td>
                <td><input v-model="d.start" type="time" :class="[INPUT, 'h-9']" /></td>
                <td><input v-model="d.end" type="time" :class="[INPUT, 'h-9']" /></td>
                <td class="w-12">{{ hoursLabel(dayMinutes(d)) }}</td>
                <td><input v-model="d.label" placeholder="" :class="[INPUT, 'h-9 w-full']" /></td>
                <td class="w-8 text-right"><button type="button" class="text-slate-400 hover:text-rose-700" :aria-label="`${md2(d.date)} 빼기`" @click="t.activity.days.splice(i, 1)">✕</button></td>
              </tr>
            </tbody>
          </table>
          <button type="button" class="mt-2 text-sm text-blue-700 hover:underline" @click="addActivityDay">날짜 추가</button>
        </div>

        <div>
          <h3 class="font-semibold text-slate-900">달 중간에 시작하거나 그만둔 사람</h3>
          <p class="mt-1 text-sm text-slate-600">활동 기간 밖의 줄은 비우고 시간에서 뺍니다. 근무표 배정에 종료일이 있으면 마지막 활동일로 미리 들어옵니다.</p>
          <div v-for="p in activityPartial" :key="p.directoryId" class="mt-2 flex items-center gap-2 text-sm">
            <span class="w-24 font-medium text-slate-900">{{ p.name }}</span>
            <input :value="t.activitySpanOf(p.directoryId).from ?? ''" type="date" :min="`${t.month}-01`" :max="monthLast" :class="[INPUT, 'h-9 w-40']" :aria-label="`${p.name} 시작일`" @input="t.setActivitySpan(p.directoryId, 'from', ($event.target as HTMLInputElement).value)" />
            <span class="text-slate-500">부터</span>
            <input :value="t.activitySpanOf(p.directoryId).to ?? ''" type="date" :min="`${t.month}-01`" :max="monthLast" :class="[INPUT, 'h-9 w-40']" :aria-label="`${p.name} 마지막 활동일`" @input="t.setActivitySpan(p.directoryId, 'to', ($event.target as HTMLInputElement).value)" />
            <span class="text-slate-500">까지</span>
            <button type="button" class="ml-1 text-slate-500 hover:text-blue-700 hover:underline" @click="t.activitySpans[p.directoryId] = { from: '', to: '' }">한 달 전체로</button>
          </div>
          <div class="mt-2 flex items-center gap-2 text-sm">
            <select v-model="partialPick" :class="[INPUT, 'h-9 w-44']" aria-label="사람 고르기">
              <option value="">사람 고르기</option>
              <option v-for="p in t.activityPeople.filter((x) => !activityPartial.includes(x))" :key="p.directoryId" :value="p.directoryId">{{ p.name }}</option>
            </select>
            <button type="button" :class="[BTN, 'h-9']" :disabled="!partialPick" @click="addPartial">추가</button>
          </div>
        </div>
      </div>
      <div v-if="activityProblems.length" class="mt-4 space-y-0.5 text-sm text-rose-700">
        <p v-for="(m, i) in activityProblems" :key="i">{{ m }}</p>
      </div>
      <div class="mt-5 flex justify-end gap-2">
        <button type="button" :class="BTN" @click="t.activityOpen = false">닫기</button>
        <button type="button" :class="BTN" :disabled="!canPrintActivity || t.hwpxBusy" @click="t.exportActivityHwpx">한글 파일</button>
        <button type="button" :class="BTN_PRIMARY" :disabled="!canPrintActivity" @click="t.printActivity">인쇄</button>
      </div>
    </section>
  </div>

  <!-- 출력 전에 알려 줄 것 -->
  <div v-if="t.precheck" :class="OVERLAY" @click.self="t.precheck = null">
    <section :class="[DIALOG, 'w-[440px]']" role="dialog" aria-modal="true" aria-label="인쇄 전 확인">
      <h2 class="text-lg font-bold text-slate-900">{{ t.precheck.kind === 'timesheet' ? '출근부' : '임금명세서' }} 인쇄 · {{ t.precheck.only ? t.precheck.only.name : `${t.sheets.length}명` }}</h2>
      <div class="mt-3 space-y-1.5 leading-relaxed text-slate-700">
        <p v-for="(n, i) in t.precheckNotes" :key="i">{{ n }}</p>
        <p v-if="!t.rules.hourlyWage && t.precheck.kind === 'payslip'">시급이 정해지지 않아 금액이 0원으로 나옵니다.</p>
        <p v-if="!t.precheckNotes.length">바로 인쇄할 수 있습니다.</p>
      </div>
      <div class="mt-6 flex justify-end gap-2">
        <button type="button" :class="BTN" @click="t.precheck = null">취소</button>
        <button type="button" :class="BTN_PRIMARY" @click="t.confirmPrint">인쇄</button>
      </div>
    </section>
  </div>

  <!-- 복사가 막힌 브라우저 -->
  <div v-if="t.askText" :class="OVERLAY" @click.self="t.askText = ''">
    <section :class="[DIALOG, 'w-[520px]']">
      <h2 class="text-lg font-bold text-slate-900">현장에 물어볼 목록</h2>
      <textarea :value="t.askText" readonly rows="12" class="mt-3 w-full rounded-md border border-slate-300 p-3 text-sm" @focus="($event.target as HTMLTextAreaElement).select()" />
      <div class="mt-4 flex justify-end"><button type="button" :class="BTN" @click="t.askText = ''">닫기</button></div>
    </section>
  </div>

  <!-- 설정 -->
  <div v-if="settingsOpen" :class="OVERLAY" @click.self="closeSettings">
    <section :class="[DIALOG, 'max-h-[92vh] w-[840px] overflow-y-auto text-[15px]']" role="dialog" aria-modal="true" aria-label="설정">
      <div class="flex items-start justify-between">
        <h2 class="text-xl font-bold text-slate-900">설정</h2>
        <button type="button" class="grid size-8 place-items-center text-lg text-slate-400 hover:text-slate-900" aria-label="닫기" @click="closeSettings">✕</button>
      </div>

      <h3 class="mt-5 border-b border-slate-200 pb-1.5 font-semibold text-slate-900">날짜</h3>
      <div class="mt-3 grid grid-cols-3 gap-3">
        <label :class="LABEL">출근부 마감일
          <input v-model="t.cutoffDate" type="date" :class="INPUT" />
        </label>
        <label :class="LABEL">임금 지급일
          <input v-model="t.payDate" type="date" :class="INPUT" />
        </label>
        <label :class="LABEL">쉬는 공휴일
          <input v-model="t.holidaysText" placeholder="2026-12-25" :class="INPUT" />
        </label>
      </div>
      <p class="mt-2 text-sm text-slate-500">마감일까지 아직 오지 않은 날은 근무 요일대로 「근무 예정」으로 채웁니다.</p>

      <h3 class="mt-6 flex items-baseline justify-between border-b border-slate-200 pb-1.5 font-semibold text-slate-900">
        근무 요일
        <button type="button" class="text-sm font-normal text-blue-700 hover:underline" @click="t.openWeekdays">사람별로 정하기</button>
      </h3>

      <h3 class="mt-6 flex items-baseline justify-between border-b border-slate-200 pb-1.5 font-semibold text-slate-900">
        근무시간
        <button type="button" class="text-sm font-normal text-blue-700 hover:underline" @click="t.rules.windows.push({ team: t.sheets[0]?.team ?? 'am', from: `${t.month}-01`, start: '', end: '' })">근무표와 다른 시간 추가</button>
      </h3>
      <p class="mt-2 text-slate-700">근무표에 배정된 시간으로 계산합니다.</p>
      <div class="mt-3 space-y-2">
        <div v-if="t.rules.windows.length" class="flex items-center gap-2 text-sm text-slate-600">
          <span class="w-24 shrink-0">{{ t.twoTeams ? '반' : '' }}</span>
          <span class="w-[17.5rem] shrink-0">실제 출근 ~ 퇴근</span>
          <span>이 시간을 쓰는 기간 (끝을 비우면 계속)</span>
        </div>
        <div v-for="(w, i) in t.rules.windows" :key="i" class="flex items-center gap-2">
          <span v-if="!t.twoTeams" class="w-24 shrink-0 text-slate-700">전체</span>
          <select v-else v-model="w.team" :class="[INPUT, 'w-24 shrink-0']" aria-label="반">
            <option value="am">오전반</option>
            <option value="pm">오후반</option>
          </select>
          <input v-model="w.start" type="time" :class="[INPUT, 'w-32']" />
          <span class="text-slate-400">~</span>
          <input v-model="w.end" type="time" :class="[INPUT, 'w-32']" />
          <span class="w-2 shrink-0" />
          <input v-model="w.from" type="date" :class="[INPUT, 'w-36']" />
          <span class="text-slate-400">~</span>
          <input v-model="w.to" type="date" :class="[INPUT, 'w-36']" />
          <button type="button" class="px-1 text-slate-400 hover:text-rose-700" :aria-label="`${w.team === 'am' ? '오전반' : '오후반'} 다른 시간 지우기`" @click="t.rules.windows.splice(i, 1)">✕</button>
        </div>
      </div>
      <p class="mt-2 text-sm text-slate-500">일찍 출근하거나 늦게 퇴근해도 예정 시간까지만 셉니다. 지각·조퇴는 실제 시각대로 셉니다.</p>

      <h3 class="mt-6 border-b border-slate-200 pb-1.5 font-semibold text-slate-900">임금 계산</h3>
      <div class="mt-3 grid grid-cols-3 gap-3">
        <label :class="LABEL">시급 (원)
          <input :value="t.rules.hourlyWage || ''" type="number" min="0" placeholder="정하지 않음" :class="INPUT" @input="t.rules.hourlyWage = Math.max(0, Number(($event.target as HTMLInputElement).value) || 0)" />
        </label>
        <label v-for="(b, i) in t.rules.breaks" :key="i" :class="[LABEL, 'col-span-2']">휴게 (근로기준법 기준이 기본값입니다)
          <span class="flex items-center gap-2 text-slate-900">
            <input v-model.number="b.minWorkMinutes" type="number" :class="[INPUT, 'w-20']" />분 이상 일하면
            <input v-model.number="b.breakMinutes" type="number" :class="[INPUT, 'w-20']" />분 뺌
          </span>
        </label>
      </div>
      <p v-if="t.siteRate && t.siteRate !== t.rules.hourlyWage" class="mt-2 text-sm text-slate-600">
        급여 화면에 정해진 이 근무지의 월 시급은 {{ t.won(t.siteRate) }}원입니다.
        <button type="button" class="text-blue-700 hover:underline" @click="t.rules.hourlyWage = t.siteRate">이 값 쓰기</button>
      </p>
      <p v-else-if="t.siteRate" class="mt-2 text-sm text-slate-500">급여 화면에 정해진 이 근무지의 월 시급과 같습니다.</p>
      <p v-else-if="!t.rules.hourlyWage" class="mt-2 text-sm text-slate-600">이 근무지는 급여 화면에 월 시급이 없습니다. 시급을 직접 넣어 주세요.</p>
      <div class="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1">
        <span class="text-sm text-slate-600">시간 단위</span>
        <label v-for="o in ([['none', '1분'], ['favor30', '30분']] as const)" :key="o[0]" class="flex cursor-pointer items-center gap-1.5">
          <input v-model="t.rounding" type="radio" :value="o[0]" class="size-4" /> {{ o[1] }}
        </label>
        <span class="text-sm text-slate-500">{{ t.rounding === 'favor30' ? '1분' : '30분' }} 단위로 바꾸면 지급액 합계 {{ t.signedWon(-t.roundingDiff) }}</span>
      </div>

      <h3 class="mt-6 border-b border-slate-200 pb-1.5 font-semibold text-slate-900">서류에 들어갈 말</h3>
      <div class="mt-3 grid grid-cols-3 gap-3">
        <label :class="LABEL">사업단명
          <input v-model="t.orgNameOverride" :placeholder="t.orgName" :class="INPUT" />
        </label>
        <template v-if="t.twoTeams">
          <label :class="LABEL">근무내용 (오전반)
            <input v-model="t.workContent.am" :class="INPUT" />
          </label>
          <label :class="LABEL">근무내용 (오후반)
            <input v-model="t.workContent.pm" :class="INPUT" />
          </label>
        </template>
        <label v-else :class="[LABEL, 'col-span-2']">근무내용
          <input :value="t.workContent.am || t.workContent.pm" placeholder="출근부의 근무내용 칸에 들어갈 말" :class="INPUT" @input="t.workContent = { am: ($event.target as HTMLInputElement).value, pm: ($event.target as HTMLInputElement).value }" />
        </label>
      </div>

      <h3 class="mt-6 border-b border-slate-200 pb-1.5 font-semibold text-slate-900">저장</h3>
      <label class="mt-3 flex cursor-pointer items-center gap-2 text-slate-800"><input v-model="askBeforeSave" type="checkbox" class="size-4" /> 출결을 고쳐 저장하기 전에 한 번 묻기</label>

      <div class="mt-7 flex items-center justify-between gap-3 border-t border-slate-200 pt-4">
        <p class="text-sm text-slate-500">
          설정은 이 컴퓨터에만 저장됩니다.
          <button type="button" class="text-blue-700 hover:underline" @click="t.exportSettings">파일로 내보내기</button> ·
          <button type="button" class="text-blue-700 hover:underline" @click="($refs.importEl as HTMLInputElement).click()">가져오기</button>
          <input ref="importEl" type="file" accept="application/json,.json" class="hidden" @change="t.importSettings" />
        </p>
        <button type="button" :class="BTN_PRIMARY" @click="closeSettings">닫기</button>
      </div>
    </section>
  </div>

  <!-- 근무 요일 -->
  <div v-if="t.weekdaysOpen" class="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/40 p-4 print:hidden" @click.self="t.weekdaysOpen = false">
    <section class="flex max-h-[90vh] w-[480px] max-w-full flex-col rounded-lg bg-white text-[15px] shadow-xl" role="dialog" aria-modal="true" aria-label="근무 요일">
      <div class="flex items-baseline justify-between px-6 pt-5">
        <h2 class="text-lg font-bold text-slate-900">근무 요일</h2>
        <button type="button" class="text-sm text-blue-700 hover:underline" @click="t.resetWeekdaysToGuess">근무표 배정대로 되돌리기</button>
      </div>
      <p class="px-6 pt-1 text-sm text-slate-500">기본은 근무표에 배정된 요일입니다. 여기서 바꾸면 출근부에만 적용됩니다.</p>
      <div class="mt-3 overflow-y-auto px-6">
        <table class="w-full">
          <thead class="sticky top-0 bg-white text-sm text-slate-500">
            <tr class="border-b border-slate-200"><th class="py-2 text-left font-normal">이름</th><th v-for="w in weekdayCols" :key="w" class="w-14 font-normal">{{ WEEKDAY_KO[w] }}</th></tr>
          </thead>
          <tbody>
            <tr v-for="p in t.sheets" :key="p.directoryId" class="border-b border-slate-100">
              <td class="py-2 font-semibold text-slate-900">{{ p.name }} <span class="ml-1 text-sm font-normal text-slate-400">{{ p.teamName.replace('반', '') }}</span></td>
              <td v-for="w in weekdayCols" :key="w" class="text-center">
                <input type="checkbox" class="size-4" :checked="t.weekdayDraft[p.directoryId]?.includes(w)" :aria-label="`${p.name} ${WEEKDAY_KO[w]}`" @change="t.toggleDraft(p.directoryId, w)" />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="flex justify-end gap-2 px-6 py-5">
        <button type="button" :class="BTN" @click="t.weekdaysOpen = false">취소</button>
        <button type="button" :class="BTN_PRIMARY" @click="t.saveWeekdays">저장</button>
      </div>
    </section>
  </div>

  <!-- 근무 예정 칸 -->
  <div v-if="t.plannedEditing" :class="OVERLAY" @click.self="t.plannedEditing = null">
    <section :class="[DIALOG, 'w-[400px] text-[15px]']" role="dialog" aria-modal="true" aria-label="근무 예정 고치기">
      <h2 class="text-xl font-bold text-slate-900">{{ t.plannedEditing.person.name }}</h2>
      <p class="text-slate-600">{{ t.md(t.plannedEditing.line.date) }} · 근무 예정</p>
      <div class="mt-4 flex items-end gap-2">
        <label :class="[LABEL, 'flex-1']">출근<input v-model="t.plannedEditing.start" type="time" :class="INPUT" /></label>
        <label :class="[LABEL, 'flex-1']">퇴근<input v-model="t.plannedEditing.end" type="time" :class="INPUT" /></label>
      </div>
      <div class="mt-5 flex items-center justify-between gap-2">
        <span class="flex items-center gap-3 text-sm">
          <button type="button" class="font-semibold text-rose-700 hover:underline" @click="t.plannedOff">이 날은 안 나옴</button>
          <button v-if="t.overrides[t.plannedEditing.person.directoryId]?.plannedTimes?.[t.plannedEditing.line.date]" type="button" class="text-slate-500 hover:underline" @click="t.resetPlannedTime">원래 시간으로</button>
        </span>
        <span class="flex gap-2">
          <button type="button" :class="BTN" @click="t.plannedEditing = null">취소</button>
          <button type="button" :class="BTN_PRIMARY" @click="t.savePlannedTime">저장</button>
        </span>
      </div>
    </section>
  </div>

  <!-- 여러 건 한꺼번에(출결 기록에 저장됨) -->
  <div v-if="t.bulkConfirm" :class="OVERLAY" @click.self="!t.bulkRunning && (t.bulkConfirm = null)">
    <section :class="[DIALOG, 'w-[440px] text-[15px]']" role="dialog" aria-modal="true" aria-label="여러 건 처리">
      <h2 class="text-lg font-bold text-slate-900">{{ t.bulkConfirm.rows.length }}건을 {{ t.bulkConfirm.action === 'present' ? '예정 시간대로 출근' : '결석' }}으로 바꿉니다</h2>
      <p class="mt-1 text-slate-600">출결 기록이 바뀌고, 누가 고쳤는지 남습니다.</p>
      <ul class="mt-3 max-h-48 overflow-y-auto border border-slate-200 px-4 py-2 text-slate-700">
        <li v-for="r in t.bulkConfirm.rows" :key="t.rowKey(r)" class="py-0.5">{{ r.person.name }} · {{ t.md(r.line.date) }}</li>
      </ul>
      <div class="mt-5 flex items-center justify-end gap-2">
        <span v-if="t.bulkRunning" class="mr-auto tabular-nums text-slate-500">{{ t.bulkDone }} / {{ t.bulkConfirm.rows.length }}</span>
        <button type="button" :class="BTN" :disabled="t.bulkRunning" @click="t.bulkConfirm = null">취소</button>
        <button type="button" :class="BTN_PRIMARY" :disabled="t.bulkRunning" @click="t.runBulk">바꾸기</button>
      </div>
    </section>
  </div>

  <!-- 인쇄 영역 -->
  <div id="ts-print" class="hidden print:block">
    <TsActivityLog
      v-if="t.printKind === 'activity' && t.activity"
      :sheets="t.activitySheets"
      :month="t.month"
      :org-name="t.orgName"
      :site-name="t.worksite?.name ?? ''"
      :plan="t.activity"
    />
    <TsDocuments
      v-else
      :kind="t.printKind === 'payslip' ? 'payslip' : 'timesheet'"
      :sheets="t.printTargets"
      :month="t.month"
      :org-name="t.orgName"
      :hourly-wage="t.rules.hourlyWage"
      :work-content="t.workContent"
      :planned-after="t.plannedAfter"
      :pay-date="t.payDate"
      :births="t.births"
    />
  </div>
</template>

<style>
.tb-on { box-shadow: inset 0 -2px 0 #0f172a; }
@media print {
  @page { size: A4 portrait; margin: 12mm; }
  body * { visibility: hidden !important; }
  #ts-print, #ts-print * { visibility: visible !important; }
  #ts-print { position: absolute; left: 0; top: 0; width: 100%; display: block !important; }
}
</style>
