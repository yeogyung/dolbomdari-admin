<!-- HR 출결 확인 탭 — 확인이 필요한 기록을 먼저 보이고 [검토] 창에서 실제 시각으로 보완한다. 누락 근무일 추가 (/dbo/hr/attendance/*) -->
<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import type { Column } from '~/types/table'
import type { HrDay, HrWorksiteMonth } from '~/types/hr'

const props = defineProps<{ data: HrWorksiteMonth; worksiteId: string; month: string }>()
const emit = defineEmits<{ changed: [] }>()

const names = computed(() => new Map(props.data.roster.map((p) => [p.id, p.name])))
type Row = HrDay & { name: string }
const all = computed<Row[]>(() =>
  props.data.shifts
    .map((s) => ({ ...s, name: names.value.get(s.directoryId) ?? '—' }))
    .sort((a, b) => a.workDate.localeCompare(b.workDate) || a.name.localeCompare(b.name, 'ko')),
)

/** 지금 검토할 기록 수 — 아직 오지 않은 날(예정)은 [검토]가 없어 세지 않는다(`needsReviewNow`) */
const checkCount = computed(() => all.value.filter((r) => needsReviewNow(r.hrState)).length)

/** 처음에는 확인이 필요한 기록만 — 없으면 전체 */
const filter = ref<'todo' | ''>(checkCount.value > 0 ? 'todo' : '')
const date = ref('')
const search = ref('')
const dates = computed(() => [...new Set(all.value.map((r) => r.workDate))])
watch(dates, (list) => {
  if (date.value && !list.includes(date.value)) date.value = ''
})

const rows = computed(() => {
  const q = search.value.trim()
  return all.value.filter(
    (r) =>
      (!date.value || r.workDate === date.value) &&
      (filter.value === '' || needsReviewNow(r.hrState)) &&
      (!q || r.name.includes(q)),
  )
})

/* 확인할 기록이 한 달에 90건을 넘기도 한다(HR QA 2026-12-14 69행). 조건을 바꾸면 첫 쪽으로 가고, 검토해서 목록이 줄면 보던 쪽에 머문다 */
const page = ref(1)
const pageSize = ref(20)
const paged = computed(() => pageSlice(rows.value, page.value, pageSize.value))
watch([date, filter, search], () => (page.value = 1))

const columns: Column[] = [
  { key: 'name', label: '대상', strong: true },
  { key: 'plan', label: '예정 근무' },
  { key: 'clock', label: '출근/퇴근' },
  { key: 'state', label: '확인 상태' },
]

/** 본인 원본 시각이 지금 기록과 다르면 작은 글씨로 보일 문구 */
function selfNote(d: HrDay): string | null {
  const s = d.selfRecord
  if (!s) return null
  const start = s.startedAt ? fmtClock(s.startedAt) : '—'
  const end = s.endedAt ? fmtClock(s.endedAt) : '—'
  const nowStart = d.startedAt ? fmtClock(d.startedAt) : '—'
  const nowEnd = d.endedAt ? fmtClock(d.endedAt) : '—'
  if (start === nowStart && end === nowEnd) return null
  return `본인 ${start} – ${end}`
}
/** 확인 상태 밑에 붙일 사유 — 담당 입력은 출결 메모, 보완은 보완 사유 */
function reasonOf(d: HrDay): string | null {
  if (d.hrState === 'auto_staff') return d.memo
  if (d.hrState === 'reviewed') return d.latestReview?.reason ?? null
  return null
}

/* ── 검토 창 */
const reviewing = ref<Row | null>(null)
const reviewOpen = computed({
  get: () => !!reviewing.value,
  set: (v: boolean) => {
    if (!v) reviewing.value = null
  },
})

const addOpen = ref(false)
</script>

<template>
  <div class="flex flex-col gap-4">
    <p class="text-sm text-muted">
      출근한 날은 예정 근무시간에서 무급 휴게를 뺀 시간으로 자동 인정됩니다(출근부와 같은 시간). 지각은 시간을 줄이지 않고, 30분 이상 일찍 퇴근하면 확인이 필요합니다. 기록이 빠졌거나 고쳐야 할 근무만 [검토]로 열어 실제 시각을 보완하세요. 원본 체크 기록은 그대로 남습니다.
      아직 오지 않은 날은 검토할 수 없습니다.
    </p>
    <div class="flex flex-wrap gap-2 text-sm">
      <StatusBadge :tone="checkCount ? 'amber' : 'green'">확인이 필요한 기록 {{ checkCount }}</StatusBadge>
    </div>

    <DataTable
      :columns="columns"
      :rows="paged.rows"
      :total="rows.length"
      :page="paged.page"
      :page-size="pageSize"
      empty-text="조건에 맞는 기록이 없습니다."
      @update:page="(p) => (page = p)"
      @update:page-size="(s) => { pageSize = s; page = 1 }"
    >
      <template #toolbar>
        <PillSelect v-model="date" :options="[{ label: '전체', value: '' }, ...dates.map((d) => ({ label: dayLabel(d), value: d }))]" />
        <PillSelect
          v-model="filter"
          :options="[
            { label: '확인이 필요한 기록', value: 'todo' },
            { label: '전체', value: '' },
          ]"
        />
        <PillSearch v-model="search" placeholder="이름 검색" width="max-w-[220px]" />
      </template>
      <template #toolbar-end>
        <AppButton size="sm" variant="outline" icon="i-lucide-plus" @click="addOpen = true">누락 근무일 추가</AppButton>
      </template>

      <template #cell-plan="{ row }">
        <span class="font-medium text-ink tabular-nums">{{ dayLabel(row.workDate) }}</span>
        <span class="block text-xs text-muted tabular-nums">{{ hhmm(row.plannedStart) }} – {{ hhmm(row.plannedEnd) }}</span>
      </template>
      <template #cell-clock="{ row }">
        <span class="tabular-nums">{{ fmtClock(row.startedAt) }} / {{ row.endedAt ? fmtClock(row.endedAt) : '—' }}</span>
        <span v-if="selfNote(row as Row)" class="block text-xs text-muted tabular-nums">{{ selfNote(row as Row) }}</span>
      </template>
      <template #cell-state="{ row }">
        <StatusBadge :tone="hrStateTone(row.hrState)">{{ HR_STATE_LABELS[row.hrState as HrDay['hrState']] }}</StatusBadge>
        <span v-if="reasonOf(row as Row)" class="mt-1 block max-w-xs truncate text-xs text-body" :title="reasonOf(row as Row)!">
          사유: {{ reasonOf(row as Row) }}
        </span>
        <span v-if="row.minutes !== null" class="mt-1 block text-xs text-muted tabular-nums">인정 {{ minutesText(row.minutes) }}</span>
      </template>
      <template #actions="{ row }">
        <button
          v-if="row.hrState !== 'future'"
          type="button"
          class="text-sm font-medium text-brand-500 hover:underline"
          @click="reviewing = row as Row"
        >
          검토
        </button>
      </template>
    </DataTable>

    <HrReviewModal
      v-if="reviewing"
      :key="reviewing.id"
      v-model:open="reviewOpen"
      :day="reviewing"
      :person-name="reviewing.name"
      @saved="emit('changed')"
    />
    <HrAddDayModal v-model:open="addOpen" :worksite-id="worksiteId" :month="month" :roster="data.roster" @saved="emit('changed')" />
  </div>
</template>
