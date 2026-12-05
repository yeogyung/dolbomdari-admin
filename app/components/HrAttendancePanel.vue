<!-- HR 출결 대조 탭 — QR 출결과 종이 출근부를 대조해 인정 시간을 남긴다. 한 건씩 또는 고른 근무를 QR 기록대로 한꺼번에 (/dbo/hr/attendance/review) -->
<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import type { Column } from '~/types/table'
import type { HrOutcome, HrShift, HrWorksiteMonth } from '~/types/hr'
import type { ReviewState } from '~/utils/hrAttendance'

const props = defineProps<{ data: HrWorksiteMonth; today: string }>()
const emit = defineEmits<{ changed: [] }>()

const api = useHrApi()
const toast = useToast()

const names = computed(() => new Map(props.data.roster.map((p) => [p.id, p.name])))
type Row = HrShift & { name: string; review: ReviewState }
const all = computed<Row[]>(() =>
  props.data.shifts
    .map((s) => ({ ...s, name: names.value.get(s.directoryId) ?? '—', review: reviewState(s, props.data.schedule, props.today) }))
    .sort((a, b) => a.workDate.localeCompare(b.workDate) || a.name.localeCompare(b.name, 'ko')),
)

const counts = computed(() => {
  const c: Record<ReviewState, number> = { future: 0, cancelled: 0, unreviewed: 0, stale: 0, mismatch: 0, done: 0 }
  for (const r of all.value) c[r.review]++
  return c
})

/** 처음에는 대조할 것만 — 다 했으면 전체 */
const filter = ref<'todo' | 'done' | ''>(counts.value.unreviewed + counts.value.stale + counts.value.mismatch > 0 ? 'todo' : '')
const person = ref('')
const rows = computed(() =>
  all.value.filter(
    (r) =>
      (!person.value || r.directoryId === person.value) &&
      (filter.value === '' || (filter.value === 'todo' ? needsReview(r.review) : r.review === 'done')),
  ),
)
const selected = ref<string[]>([])
watch(rows, (list) => {
  const ids = new Set(list.map((r) => r.id))
  selected.value = selected.value.filter((id) => ids.has(id))
})

const columns: Column[] = [
  { key: 'workDate', label: '날짜' },
  { key: 'name', label: '이름', strong: true },
  { key: 'qr', label: 'QR 출퇴근' },
  { key: 'review', label: '대조' },
]

function qrLine(s: HrShift): string {
  if (!s.startedAt && !s.endedAt) return '기록 없음'
  const minutes = minutesBetween(s.startedAt, s.endedAt)
  return `${fmtClock(s.startedAt)} – ${s.endedAt ? fmtClock(s.endedAt) : '퇴근 없음'}${minutes !== null ? ` (${minutesText(minutes)})` : ''}`
}
function reviewLine(s: HrShift): string | null {
  const r = s.latestReview
  if (!r) return null
  return `${HR_OUTCOME_LABELS[r.outcome]} · ${minutesText(r.worked_minutes)}${r.break_minutes ? ` · 휴게 ${minutesText(r.break_minutes)}` : ''}`
}

const outcomeOptions = (Object.keys(HR_OUTCOME_LABELS) as HrOutcome[]).map((o) => ({ label: HR_OUTCOME_LABELS[o], value: o }))
/** 숫자 칸 — 비우면 null(type=number 의 v-model 은 빈칸을 '' 로 준다) */
const toInt = (v: unknown): number | null => (v === '' || v === null || v === undefined ? null : Number(v))

/* ── 한 건 대조 */
const single = ref<Row | null>(null)
const singleOpen = computed({
  get: () => !!single.value,
  set: (v: boolean) => {
    if (!v) single.value = null
  },
})
const form = ref({ outcome: null as HrOutcome | null, workedMinutes: null as number | null, breakMinutes: 0 as number | null, reason: '', evidenceRef: '' })
const formError = ref('')
const saving = ref(false)
/** 같은 화면에서 이어 대조할 때 사유·증빙을 다시 쓰지 않게 남겨 둔다 */
const lastText = ref({ reason: 'QR 기록과 출근부 대조', evidenceRef: '' })

function openSingle(row: Row) {
  const d = row.latestReview && row.review !== 'stale' && row.review !== 'mismatch'
    ? { outcome: row.latestReview.outcome, workedMinutes: row.latestReview.worked_minutes, breakMinutes: row.latestReview.break_minutes }
    : reviewDefault(row, props.data.schedule)
  form.value = { ...d, reason: lastText.value.reason, evidenceRef: lastText.value.evidenceRef }
  formError.value = ''
  single.value = row
}

async function submitSingle() {
  const row = single.value
  if (!row || saving.value) return
  const f = { ...form.value, workedMinutes: toInt(form.value.workedMinutes), breakMinutes: toInt(form.value.breakMinutes) }
  formError.value = reviewFormError(f) ?? ''
  if (formError.value) return
  saving.value = true
  try {
    await api.reviewAttendance({
      shiftId: row.id,
      outcome: f.outcome!,
      workedMinutes: f.workedMinutes!,
      breakMinutes: f.breakMinutes!,
      reason: f.reason.trim(),
      evidenceRef: f.evidenceRef.trim(),
    })
    lastText.value = { reason: f.reason.trim(), evidenceRef: f.evidenceRef.trim() }
    toast.add({ title: `${row.name} ${dayLabel(row.workDate)} 대조를 남겼습니다.`, color: 'success' })
    single.value = null
    emit('changed')
  } catch (e) {
    formError.value = hrFail('attendance.review', e)
    // 그사이 근무가 취소되거나 승인이 바뀌었을 수 있다 — 표를 지금 상태로
    emit('changed')
  } finally {
    saving.value = false
  }
}

/* ── 여러 건 대조 — 고른 근무를 기본값(중단·옮김·QR 출퇴근 분·결근)으로. 휴게는 근무에만 빼고, QR 퇴근이 없는 근무는 뺀다 */
const bulkOpen = ref(false)
const bulk = ref({ breakMinutes: 0 as number | null, reason: '', evidenceRef: '' })
const bulkError = ref('')
const bulkRunning = ref(false)
const bulkProgress = ref<{ done: number; total: number } | null>(null)
const bulkFailures = ref<{ name: string; reason: string }[]>([])

type Plan = { row: Row; outcome: HrOutcome; workedMinutes: number; breakMinutes: number }
const plan = computed(() => {
  const breakMinutes = toInt(bulk.value.breakMinutes) ?? 0
  const ready: Plan[] = []
  const skipped: { row: Row; why: string }[] = []
  for (const row of all.value.filter((r) => selected.value.includes(r.id))) {
    if (!needsReview(row.review)) {
      skipped.push({ row, why: REVIEW_STATE_LABELS[row.review] })
      continue
    }
    const d = reviewDefault(row, props.data.schedule)
    if (d.workedMinutes === null) {
      skipped.push({ row, why: 'QR 퇴근이 없어 인정 시간을 정할 수 없음' })
      continue
    }
    const working = d.outcome === 'worked'
    const worked = working ? d.workedMinutes - breakMinutes : 0
    if (working && worked <= 0) {
      skipped.push({ row, why: '휴게를 빼면 인정 시간이 없음' })
      continue
    }
    ready.push({ row, outcome: d.outcome, workedMinutes: worked, breakMinutes: working ? breakMinutes : 0 })
  }
  return { ready, skipped }
})

function openBulk() {
  bulk.value = { breakMinutes: 0, reason: lastText.value.reason, evidenceRef: lastText.value.evidenceRef }
  bulkError.value = ''
  bulkFailures.value = []
  bulkProgress.value = null
  bulkOpen.value = true
}

async function runBulk() {
  if (bulkRunning.value) return
  const reason = bulk.value.reason.trim()
  const evidenceRef = bulk.value.evidenceRef.trim()
  const breakMinutes = toInt(bulk.value.breakMinutes)
  if (breakMinutes === null || !Number.isInteger(breakMinutes) || breakMinutes < 0 || breakMinutes > 1440) bulkError.value = '휴게는 0~1440분 사이 정수로 적어 주세요.'
  else if (!reason) bulkError.value = '대조 사유를 적어 주세요.'
  else if (!evidenceRef) bulkError.value = '증빙(출근부 등)을 적어 주세요.'
  else if (plan.value.ready.length === 0) bulkError.value = '대조할 수 있는 근무가 없습니다.'
  else bulkError.value = ''
  if (bulkError.value) return
  bulkRunning.value = true
  bulkProgress.value = { done: 0, total: plan.value.ready.length }
  try {
    const result = await runSequential(
      plan.value.ready,
      (p) =>
        api.reviewAttendance({
          shiftId: p.row.id,
          outcome: p.outcome,
          workedMinutes: p.workedMinutes,
          breakMinutes: p.breakMinutes,
          reason,
          evidenceRef,
        }),
      (done, total) => (bulkProgress.value = { done, total }),
    )
    lastText.value = { reason, evidenceRef }
    bulkFailures.value = failureLines(result.failed, (p) => `${p.row.name} ${dayLabel(p.row.workDate)}`, (e) => hrFail('attendance.bulk', e))
    toast.add({
      title: `${result.done.length}건 대조했습니다.${result.failed.length ? ` ${result.failed.length}건은 실패했습니다.` : ''}`,
      color: result.failed.length ? 'warning' : 'success',
    })
    // 실패한 근무만 고른 채로 둔다 — 창의 계획 표가 그 근무로 남아, 다시 누르면 실패한 것만 한 번 더 보낸다
    selected.value = result.failed.map((f) => f.item.row.id)
    if (result.failed.length === 0) bulkOpen.value = false
  } finally {
    bulkRunning.value = false
    emit('changed')
  }
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <p class="text-sm text-muted">
      급여는 대조한 시간으로 계산합니다. 달의 모든 근무(취소된 근무 빼고)를 대조해야 급여를 검토할 수 있고, 대조한 뒤 QR 출결이 바뀌면 다시 대조해야 합니다.
      아직 오지 않은 날은 대조할 수 없습니다.
    </p>
    <div class="flex flex-wrap gap-2 text-sm">
      <StatusBadge tone="amber">대조 전 {{ counts.unreviewed }}</StatusBadge>
      <StatusBadge tone="red">출결이 바뀜 {{ counts.stale }}</StatusBadge>
      <StatusBadge tone="red">다시 대조 {{ counts.mismatch }}</StatusBadge>
      <StatusBadge tone="green">대조함 {{ counts.done }}</StatusBadge>
      <StatusBadge tone="gray">예정 {{ counts.future }}</StatusBadge>
    </div>

    <DataTable
      v-model:selected="selected"
      selectable
      :columns="columns"
      :rows="rows"
      :total="rows.length"
      :paginated="false"
      empty-text="조건에 맞는 근무가 없습니다."
    >
      <template #toolbar>
        <PillSelect
          v-model="filter"
          :options="[
            { label: '대조할 것', value: 'todo' },
            { label: '대조함', value: 'done' },
            { label: '전체', value: '' },
          ]"
        />
        <PillSelect v-model="person" :options="[{ label: '시니어 전체', value: '' }, ...data.roster.map((p) => ({ label: p.name, value: p.id }))]" />
      </template>
      <template #toolbar-end>
        <AppButton size="sm" variant="outline" :disabled="selected.length === 0" @click="openBulk">
          고른 근무 대조 {{ selected.length ? `(${selected.length})` : '' }}
        </AppButton>
      </template>

      <template #cell-workDate="{ row }">
        <span class="font-medium text-ink tabular-nums">{{ dayLabel(row.workDate) }}</span>
        <span class="block text-xs text-muted tabular-nums">예정 {{ hhmm(row.plannedStart) }} – {{ hhmm(row.plannedEnd) }}</span>
      </template>
      <template #cell-qr="{ row }">
        <span class="tabular-nums">{{ qrLine(row as Row) }}</span>
        <span v-if="row.state === 'rescheduled'" class="block text-xs text-muted">근무일 변경으로 옮겨진 날</span>
        <span v-else-if="suspensionOn(data.schedule, row.directoryId, row.workDate)" class="block text-xs text-muted">승인된 출근 중단 기간</span>
      </template>
      <template #cell-review="{ row }">
        <StatusBadge :tone="reviewStateTone(row.review)">{{ REVIEW_STATE_LABELS[row.review as ReviewState] }}</StatusBadge>
        <span v-if="reviewLine(row as Row)" class="mt-1 block text-xs text-body tabular-nums">{{ reviewLine(row as Row) }}</span>
      </template>
      <template #actions="{ row }">
        <button
          v-if="row.review !== 'future' && row.review !== 'cancelled'"
          type="button"
          class="text-sm font-medium text-brand-500 hover:underline"
          @click="openSingle(row as Row)"
        >
          {{ row.latestReview ? '다시 대조' : '대조' }}
        </button>
      </template>
    </DataTable>

    <AppModal v-model:open="singleOpen" title="출결 대조" width="max-w-lg" :before-close="() => !saving">
      <div v-if="single" class="space-y-4">
        <p v-if="formError" role="alert" class="text-sm text-red-600">{{ formError }}</p>
        <div class="rounded-lg border border-hairline bg-surface-soft px-4 py-3 text-sm">
          <p class="font-semibold text-ink">{{ single.name }} · {{ dayLabel(single.workDate) }}</p>
          <p class="mt-0.5 text-body tabular-nums">예정 {{ hhmm(single.plannedStart) }} – {{ hhmm(single.plannedEnd) }} · QR {{ qrLine(single) }}</p>
          <p v-if="suspensionOn(data.schedule, single.directoryId, single.workDate)" class="mt-1 font-medium text-accent">
            승인된 출근 중단 기간입니다 — 「출근 중단」으로 대조해야 급여에 들어갑니다.
          </p>
          <p v-else-if="approvedChange(data.schedule, single.id)" class="mt-1 font-medium text-accent">
            근무일 변경으로 옮겨진 날입니다 — 「옮김」으로 대조해야 급여에 들어갑니다.
          </p>
        </div>
        <FormField label="대조 결과" required>
          <SelectField v-model="form.outcome" :options="outcomeOptions" placeholder="결과 고르기" />
        </FormField>
        <div class="grid grid-cols-2 gap-3">
          <FormField label="인정 시간(분)" required hint="근무·조퇴만 0보다 큽니다">
            <TextField v-model="form.workedMinutes" type="number" />
          </FormField>
          <FormField label="휴게 시간(분)" required><TextField v-model="form.breakMinutes" type="number" /></FormField>
        </div>
        <FormField label="대조 사유" required><AppTextarea v-model="form.reason" :rows="2" :maxlength="1000" /></FormField>
        <FormField label="증빙" required hint="종이 출근부 쪽수나 보관 위치(예: 11월 출근부 3쪽)"><TextField v-model="form.evidenceRef" /></FormField>
      </div>
      <template #footer>
        <AppButton variant="outline" color="neutral" size="sm" :disabled="saving" @click="single = null">닫기</AppButton>
        <AppButton size="sm" :loading="saving" @click="submitSingle">대조 남기기</AppButton>
      </template>
    </AppModal>

    <AppModal v-model:open="bulkOpen" title="고른 근무 대조" width="max-w-2xl" :before-close="() => !bulkRunning">
      <div class="space-y-4">
        <p class="text-sm text-body">
          승인된 출근 중단은 「출근 중단」, 옮겨진 날은 「옮김」, QR 출퇴근이 있으면 그 시간에서 휴게를 뺀 「근무」, 기록이 없으면 「결근」으로 남깁니다.
          종이 출근부와 다른 근무는 고르지 말고 한 건씩 대조하세요.
        </p>
        <p v-if="bulkError" role="alert" class="text-sm text-red-600">{{ bulkError }}</p>
        <div class="grid grid-cols-3 gap-3">
          <FormField label="휴게(분)" hint="근무에만 뺍니다"><TextField v-model="bulk.breakMinutes" type="number" /></FormField>
          <div class="col-span-2">
            <FormField label="증빙" required><TextField v-model="bulk.evidenceRef" placeholder="예: 11월 출근부" /></FormField>
          </div>
        </div>
        <FormField label="대조 사유" required><TextField v-model="bulk.reason" /></FormField>

        <div class="max-h-72 overflow-y-auto rounded-lg border border-hairline">
          <table class="w-full text-sm">
            <tbody>
              <tr v-for="p in plan.ready" :key="p.row.id" class="border-b border-hairline last:border-0">
                <td class="px-3 py-2 tabular-nums">{{ dayLabel(p.row.workDate) }}</td>
                <td class="px-3 py-2 font-medium text-ink">{{ p.row.name }}</td>
                <td class="px-3 py-2">{{ HR_OUTCOME_LABELS[p.outcome] }}</td>
                <td class="px-3 py-2 text-right tabular-nums">{{ minutesText(p.workedMinutes) }}</td>
              </tr>
              <tr v-for="s in plan.skipped" :key="s.row.id" class="border-b border-hairline text-muted last:border-0">
                <td class="px-3 py-2 tabular-nums">{{ dayLabel(s.row.workDate) }}</td>
                <td class="px-3 py-2">{{ s.row.name }}</td>
                <td class="px-3 py-2" colspan="2">빼고 함 — {{ s.why }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="bulkProgress" class="text-sm text-muted tabular-nums">{{ bulkProgress.done }} / {{ bulkProgress.total }}건 처리</p>
        <ul v-if="bulkFailures.length" class="space-y-1 text-sm text-down">
          <li v-for="(f, i) in bulkFailures" :key="i">{{ f.name }} — {{ f.reason }}</li>
        </ul>
      </div>
      <template #footer>
        <AppButton variant="outline" color="neutral" size="sm" :disabled="bulkRunning" @click="bulkOpen = false">닫기</AppButton>
        <AppButton size="sm" :loading="bulkRunning" :disabled="plan.ready.length === 0" @click="runBulk">{{ plan.ready.length }}건 대조</AppButton>
      </template>
    </AppModal>
  </div>
</template>
