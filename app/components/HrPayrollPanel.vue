<!-- HR 급여 탭 — 근무지 한 달 급여 차수 열기·사람별 검토·명단 밖 빼기·제출·버리기, 반려·승인 뒤 정정 차수 (/dbo/hr/payroll) -->
<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import type { Column } from '~/types/table'
import type { HrBatchDetail, HrRounding, HrWorksiteMonth } from '~/types/hr'
import type { HrRosterRow } from '~/utils/hrPayroll'

const props = defineProps<{ data: HrWorksiteMonth; worksiteId: string; month: string; today: string }>()
const emit = defineEmits<{ changed: []; goTab: [tab: 'schedule' | 'attendance'] }>()

const api = useHrApi()
const toast = useToast()

const latest = computed(() => latestBatch(props.data.batches))
const openRule = computed(() => openBatchRule(latest.value))
const pendingSchedule = computed(() => props.data.schedule.filter((r) => r.status === 'pending').length)
const monthOpen = computed(() => monthEnd(props.month) >= props.today)

/* ── 차수의 사람별 검토 */
const detail = ref<HrBatchDetail | null>(null)
const detailError = ref('')
const detailLoading = ref(false)
let sequence = 0
/**
 * 같은 차수를 다시 읽는 동안에는 앞 내용을 둔다. 비우면 모두 「검토 전」으로 보이고, 그때 연 검토 창이 빈 값(교육 0·항목 없음)으로
 * 기존 검토를 덮어쓴다(서버는 on conflict 로 바꾼다). 읽지 못하면 표를 그리지 않는다 — 명단만 보고 검토하면 같은 일이 난다
 */
async function loadDetail() {
  const batch = latest.value
  const current = ++sequence
  if (!batch) {
    detail.value = null
    return
  }
  if (detail.value?.batch.id !== batch.id) detail.value = null
  detailError.value = ''
  detailLoading.value = true
  try {
    const res = await api.operatorBatch(batch.id)
    if (current === sequence) detail.value = res
  } catch (e) {
    if (current !== sequence) return
    detail.value = null
    detailError.value = hrFail('payroll.batch', e, '급여 차수를 불러오지 못했습니다.')
  } finally {
    if (current === sequence) detailLoading.value = false
  }
}
// 화면이 다시 읽으면(`data` 가 바뀌면) 차수도 다시 읽는다 — 상태·검토가 함께 바뀐다
watch(() => props.data, loadDetail, { immediate: true })

type Row = HrRosterRow & { minutes: number; gaps: number; stale: boolean }
const rows = computed<Row[]>(() => {
  const rounding = latest.value?.rounding_scope ?? 'daily'
  return rosterRows(props.data.roster, detail.value?.entries ?? []).map((r) => ({
    ...r,
    minutes: recognizedMinutes(props.data.shifts, r.directoryId, rounding),
    gaps: personReviewGaps(props.data.shifts, props.data.schedule, r.directoryId, props.today),
    stale: !!r.entry && !r.outsideRoster && entryStale(r.entry, props.data.shifts, r.directoryId, rounding),
  }))
})
const draft = computed(() => latest.value?.status === 'draft')

const columns: Column[] = [
  { key: 'name', label: '이름', strong: true },
  { key: 'attendance', label: '출결 대조' },
  { key: 'state', label: '검토' },
  // 오른쪽 정렬 숫자 열은 끝에 둔다 — 뒤에 왼쪽 정렬 열이 오면 칸 여백(12px)뿐이라 두 값이 붙어 보인다
  { key: 'minutes', label: '인정 시간', align: 'right' },
  { key: 'gross', label: '총액', align: 'right' },
  { key: 'net', label: '실지급', align: 'right' },
]

/** 제출을 막는 것(화면이 아는 것만 — 서버가 한 번 더 본다) */
const blockers = computed(() => {
  const out: string[] = []
  if (pendingSchedule.value) out.push(`처리하지 않은 근무일 변경 신청 ${pendingSchedule.value}건`)
  const missing = rows.value.filter((r) => !r.outsideRoster && !r.entry).length
  if (missing) out.push(`검토하지 않은 분 ${missing}명`)
  const outside = rows.value.filter((r) => r.outsideRoster).length
  if (outside) out.push(`이 달 명단에 없는 검토 ${outside}건(빼야 합니다)`)
  const gaps = rows.value.filter((r) => !r.outsideRoster && r.gaps > 0).length
  if (gaps) out.push(`출결 대조가 끝나지 않은 분 ${gaps}명`)
  const stale = rows.value.filter((r) => r.stale).length
  if (stale) out.push(`검토한 뒤 출결 대조가 바뀌어 다시 검토해야 하는 분 ${stale}명`)
  return out
})

/* ── 사람별 검토 창 */
const entryOpen = ref(false)
const entryFor = ref('')
/** 창이 열린 동안 화면을 다시 읽어도 지금 값(인정 시간·남은 대조)을 보이게 명단에서 다시 찾는다 */
const entryRow = computed(() => rows.value.find((r) => r.directoryId === entryFor.value) ?? null)
function openEntry(row: Row) {
  entryFor.value = row.directoryId
  entryOpen.value = true
}

async function removeEntry(row: Row) {
  if (!latest.value || !confirm(`${row.name}의 검토를 빼시겠습니까? 이 달 명단에 없는 분입니다.`)) return
  try {
    await api.removeEntry(latest.value.id, row.directoryId)
    toast.add({ title: `${row.name}의 검토를 뺐습니다.`, color: 'success' })
  } catch (e) {
    toast.add({ title: hrFail('payroll.removeEntry', e), color: 'error' })
  } finally {
    emit('changed')
  }
}

/* ── 차수 열기(처음·정정) */
const openOpen = ref(false)
const openForm = ref({ hourlyRateWon: null as number | null, submissionDueDate: '', roundingScope: 'daily' as HrRounding, reason: '' })
const openError = ref('')
const opening = ref(false)
function startOpen() {
  const b = latest.value
  openForm.value = {
    hourlyRateWon: b?.hourly_rate_won ?? null,
    submissionDueDate: b?.submission_due_date ?? '',
    roundingScope: b?.rounding_scope ?? 'daily',
    reason: '',
  }
  openError.value = ''
  openOpen.value = true
}
async function submitOpen() {
  if (opening.value) return
  const f = openForm.value
  const rate = f.hourlyRateWon === null || (f.hourlyRateWon as unknown) === '' ? null : Number(f.hourlyRateWon)
  if (rate === null || !Number.isInteger(rate) || rate < 1 || rate > 10_000_000) openError.value = '시급을 1원 이상 정수로 적어 주세요.'
  else if (!f.submissionDueDate) openError.value = '제출 기한을 고르세요.'
  else if (openRule.value.needsReason && !f.reason.trim()) openError.value = '정정 사유를 적어 주세요.'
  else openError.value = ''
  if (openError.value) return
  opening.value = true
  try {
    await api.openBatch({
      worksiteId: props.worksiteId,
      payrollMonth: payrollMonth(props.month),
      hourlyRateWon: rate!,
      submissionDueDate: f.submissionDueDate,
      roundingScope: f.roundingScope,
      ...(openRule.value.needsReason ? { reason: f.reason.trim() } : {}),
    })
    toast.add({ title: '급여 차수를 열었습니다. 사람마다 검토해 주세요.', color: 'success' })
    openOpen.value = false
  } catch (e) {
    openError.value = hrFail('payroll.openBatch', e)
  } finally {
    opening.value = false
    emit('changed')
  }
}

/* ── 제출 */
const submitOpenModal = ref(false)
const evidenceText = ref('')
const submitError = ref('')
const submitting = ref(false)
function startSubmit() {
  evidenceText.value = (latest.value?.evidence_refs ?? []).join('\n')
  submitError.value = ''
  submitOpenModal.value = true
}
async function submit() {
  if (!latest.value || submitting.value) return
  const lines = evidenceLines(evidenceText.value)
  submitError.value = evidenceError(lines) ?? ''
  if (submitError.value) return
  submitting.value = true
  try {
    await api.submitBatch(latest.value.id, lines)
    toast.add({ title: '제출했습니다. 급여 승인을 기다립니다.', color: 'success' })
    submitOpenModal.value = false
  } catch (e) {
    submitError.value = hrFail('payroll.submit', e)
  } finally {
    submitting.value = false
    emit('changed')
  }
}

async function discard() {
  if (!latest.value) return
  const reason = prompt('작성 중인 차수를 버립니다. 버리는 까닭을 적어 주세요.')?.trim()
  if (!reason) return
  try {
    await api.discardDraft(latest.value.id, reason)
    toast.add({ title: '작성 중인 차수를 버렸습니다.', color: 'success' })
  } catch (e) {
    toast.add({ title: hrFail('payroll.discard', e), color: 'error' })
  } finally {
    emit('changed')
  }
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <p v-if="monthOpen" class="rounded-lg border border-hairline bg-surface-soft px-4 py-3 text-sm text-body">
      {{ monthLabel(month) }}은 아직 끝나지 않았습니다. 급여는 달의 모든 근무를 대조한 뒤에 검토·제출할 수 있습니다.
    </p>
    <p v-if="pendingSchedule" class="text-sm font-medium text-accent">
      이 달에 처리하지 않은 근무일 변경 신청이 {{ pendingSchedule }}건 있습니다 — 제출 전에
      <button type="button" class="underline" @click="emit('goTab', 'schedule')">근무일 변경 탭</button>에서 처리해 주세요.
    </p>

    <!-- 차수 -->
    <AppCard>
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div v-if="latest" class="space-y-1 text-sm">
          <p class="flex items-center gap-2">
            <span class="text-base font-semibold text-ink">{{ monthLabel(month) }} 급여 {{ revisionLabel(latest) }}</span>
            <StatusBadge :tone="batchStatusTone(latest.status)">{{ BATCH_STATUS_LABELS[latest.status] }}</StatusBadge>
          </p>
          <p class="text-body tabular-nums">
            시급 {{ won(latest.hourly_rate_won) }} · 제출 기한 {{ dayLabel(latest.submission_due_date) }} ·
            {{ latest.rounding_scope === 'daily' ? '날마다 30분 단위 버림' : '한 달 합계 30분 단위 버림' }}
          </p>
          <p v-if="latest.correction_reason" class="text-body">정정 사유: {{ latest.correction_reason }}</p>
          <p v-if="latest.decision_note" class="font-medium" :class="latest.status === 'returned' ? 'text-down' : 'text-body'">
            {{ latest.status === 'returned' ? '반려 사유' : latest.status === 'discarded' ? '버린 까닭' : '메모' }}: {{ latest.decision_note }}
          </p>
          <p v-if="latest.evidence_refs?.length" class="text-muted">증빙: {{ latest.evidence_refs.join(' · ') }}</p>
          <p v-if="latest.submitted_at" class="text-muted tabular-nums">제출 {{ fmtStamp(latest.submitted_at) }}<template v-if="latest.decided_at"> · 처리 {{ fmtStamp(latest.decided_at) }}</template></p>
        </div>
        <p v-else class="text-sm text-body">{{ monthLabel(month) }} 급여 차수가 아직 없습니다. 시급과 제출 기한을 정해 차수를 여세요.</p>

        <div class="flex flex-wrap gap-2">
          <AppButton v-if="openRule.allowed" size="sm" :variant="latest ? 'outline' : 'solid'" @click="startOpen">
            {{ latest ? '정정 차수 열기' : '급여 차수 열기' }}
          </AppButton>
          <template v-if="draft">
            <AppButton size="sm" variant="outline" color="down" @click="discard">작성 버리기</AppButton>
            <AppButton size="sm" @click="startSubmit">제출</AppButton>
          </template>
        </div>
      </div>
    </AppCard>

    <p v-if="detailError" role="alert" class="text-sm text-red-600">
      {{ detailError }}
      <button type="button" class="ml-2 font-medium underline" @click="loadDetail">다시 읽기</button>
    </p>
    <div v-else-if="latest && !detail" class="flex justify-center py-10"><AppSpinner /></div>

    <!-- 작성 중: 명단마다 검토 -->
    <DataTable
      v-if="latest && draft && detail"
      :columns="columns"
      :rows="rows"
      row-key="directoryId"
      :total="rows.length"
      :paginated="false"
      empty-text="이 달 명단이 비어 있습니다."
    >
      <template #cell-name="{ row }">
        <span class="font-medium text-ink">{{ row.name }}</span>
        <span v-if="row.outsideRoster" class="block text-xs font-medium text-accent">이 달 명단에 없음</span>
      </template>
      <template #cell-attendance="{ row }">
        <button v-if="row.gaps > 0" type="button" class="text-sm font-medium text-accent underline" @click="emit('goTab', 'attendance')">
          {{ row.gaps }}건 남음
        </button>
        <StatusBadge v-else-if="!row.outsideRoster" tone="green">끝남</StatusBadge>
      </template>
      <template #cell-minutes="{ row }">
        <span class="tabular-nums">{{ minutesText(row.entry?.recognized_minutes ?? row.minutes) }}</span>
        <span v-if="row.stale" class="block text-xs font-medium text-accent">대조가 바뀜 — 다시 검토</span>
      </template>
      <template #cell-gross="{ row }"><span class="tabular-nums">{{ row.entry ? won(row.entry.gross_won) : '—' }}</span></template>
      <template #cell-net="{ row }"><span class="font-medium text-ink tabular-nums">{{ row.entry ? won(row.entry.net_won) : '—' }}</span></template>
      <template #cell-state="{ row }">
        <StatusBadge :tone="row.entry ? 'green' : 'amber'">{{ row.entry ? '검토함' : '검토 전' }}</StatusBadge>
        <span v-if="row.entry" class="block text-xs text-muted tabular-nums">{{ fmtStamp(row.entry.reviewed_at) }}</span>
      </template>
      <template #actions="{ row }">
        <button
          v-if="row.outsideRoster"
          type="button"
          class="text-sm font-medium text-down hover:underline disabled:opacity-50"
          :disabled="detailLoading"
          @click="removeEntry(row as Row)"
        >
          빼기
        </button>
        <button
          v-else
          type="button"
          class="text-sm font-medium text-brand-500 hover:underline disabled:opacity-50"
          :disabled="detailLoading"
          @click="openEntry(row as Row)"
        >
          {{ row.entry ? '다시 검토' : '검토' }}
        </button>
      </template>
    </DataTable>

    <!-- 제출 뒤: 읽기 -->
    <HrEntriesTable v-else-if="latest && detail" :entries="detail.entries" />

    <HrEntryModal
      v-if="latest"
      v-model:open="entryOpen"
      :batch="latest"
      :person="entryRow ? { directoryId: entryRow.directoryId, name: entryRow.name } : null"
      :entry="entryRow?.entry ?? null"
      :minutes="entryRow?.minutes ?? 0"
      :gaps="entryRow?.gaps ?? 0"
      @saved="emit('changed')"
      @refresh="emit('changed')"
    />

    <AppModal v-model:open="openOpen" :title="latest ? '정정 차수 열기' : '급여 차수 열기'" width="max-w-lg" :before-close="() => !opening">
      <div class="space-y-4">
        <p v-if="latest" class="text-sm text-body">
          {{ revisionLabel(latest) }}({{ BATCH_STATUS_LABELS[latest.status] }})을 고쳐 새 차수를 엽니다. 앞 차수는 그대로 남고, 사람마다 다시 검토해야 합니다.
        </p>
        <p v-if="openError" role="alert" class="text-sm text-red-600">{{ openError }}</p>
        <div class="grid grid-cols-2 gap-3">
          <FormField label="시급(원)" required><TextField v-model="openForm.hourlyRateWon" type="number" /></FormField>
          <FormField label="제출 기한" required><DateField v-model="openForm.submissionDueDate" /></FormField>
        </div>
        <FormField label="30분 단위 버림" required hint="일별: 날마다 30분 미만을 버린 뒤 더함 · 월별: 한 달 합계에서 30분 미만을 버림">
          <SelectField
            v-model="openForm.roundingScope"
            :options="[
              { label: '일별', value: 'daily' },
              { label: '월별', value: 'monthly' },
            ]"
          />
        </FormField>
        <FormField v-if="openRule.needsReason" label="정정 사유" required><AppTextarea v-model="openForm.reason" :rows="2" :maxlength="1000" /></FormField>
      </div>
      <template #footer>
        <AppButton variant="outline" color="neutral" size="sm" :disabled="opening" @click="openOpen = false">닫기</AppButton>
        <AppButton size="sm" :loading="opening" @click="submitOpen">차수 열기</AppButton>
      </template>
    </AppModal>

    <AppModal v-model:open="submitOpenModal" title="급여 제출" width="max-w-lg" :before-close="() => !submitting">
      <div class="space-y-4">
        <p class="text-sm text-body">제출하면 기관의 급여 승인자가 승인하거나 반려합니다. 제출한 분은 승인할 수 없습니다.</p>
        <div v-if="blockers.length" class="rounded-lg border border-hairline bg-surface-soft px-4 py-3 text-sm">
          <p class="font-medium text-accent">이대로는 제출되지 않습니다.</p>
          <ul class="mt-1 list-disc pl-5 text-body">
            <li v-for="b in blockers" :key="b">{{ b }}</li>
          </ul>
        </div>
        <p v-if="submitError" role="alert" class="text-sm text-red-600">{{ submitError }}</p>
        <FormField label="증빙" required hint="한 줄에 하나씩, 20줄까지(예: 11월 출근부 원본 · 교육 이수 대장)">
          <AppTextarea v-model="evidenceText" :rows="4" />
        </FormField>
      </div>
      <template #footer>
        <AppButton variant="outline" color="neutral" size="sm" :disabled="submitting" @click="submitOpenModal = false">닫기</AppButton>
        <AppButton size="sm" :loading="submitting" :disabled="blockers.length > 0" @click="submit">제출</AppButton>
      </template>
    </AppModal>
  </div>
</template>
