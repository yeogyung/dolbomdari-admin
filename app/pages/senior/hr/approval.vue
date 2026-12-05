<!-- 급여 승인 — 기관 급여 승인자(master)가 근무지 담당이 제출한 급여 차수를 승인·반려한다 (/dbo/hr query:approval_queue · approve_batch) -->
<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import type { Column } from '~/types/table'
import type { HrBatchDetail, HrQueueItem } from '~/types/hr'

useAdminHeader().setHeader('급여 승인')

const api = useHrApi()
const hrAccess = useHrAccess()
const toast = useToast()

const today = todaySeoul()
/** 급여는 달이 끝난 뒤에 올라온다 — 처음 달은 지난달 */
const months = hrMonths(today).slice(1)
const month = ref(months[1]!.value)
const institutions = computed(() => institutionsWith(hrAccess.access.value ?? [], 'approver'))
const institutionId = ref('')

const queue = ref<HrQueueItem[]>([])
const loading = ref(false)
const loadError = ref('')
let sequence = 0
/** 기관·달이 바뀌면 목록을 먼저 비운다 — 지난 달 행이 남아 눌리지 않게(창 문구는 차수 자신의 달을 쓴다) */
let loadedKey = ''
async function load() {
  if (!institutionId.value) return
  const key = `${institutionId.value}:${month.value}`
  if (key !== loadedKey) queue.value = []
  const current = ++sequence
  loading.value = true
  try {
    const res = await api.approvalQueue(institutionId.value, payrollMonth(month.value))
    if (current !== sequence) return
    queue.value = res
    loadedKey = key
    loadError.value = ''
  } catch (e) {
    if (current !== sequence) return
    queue.value = []
    loadedKey = ''
    loadError.value = hrFail('approval.load', e, '승인 대기 목록을 불러오지 못했습니다.')
  } finally {
    if (current === sequence) loading.value = false
  }
}
watch(institutions, (list) => {
  if (!list.some((i) => i.value === institutionId.value)) institutionId.value = list[0]?.value ?? ''
})
watch([institutionId, month], load)
onMounted(async () => {
  await hrAccess.load(true)
  if (!institutionId.value) institutionId.value = institutions.value[0]?.value ?? ''
})

const columns: Column[] = [
  { key: 'worksiteName', label: '근무지', strong: true },
  { key: 'revision', label: '차수' },
  { key: 'submitted', label: '제출' },
  // 오른쪽 정렬 숫자 열은 끝에 둔다 — 뒤에 왼쪽 정렬 열이 오면 칸 여백(12px)뿐이라 두 값이 붙어 보인다
  { key: 'rate', label: '시급', align: 'right' },
]
type QueueRow = { id: string; worksiteName: string; batch: HrQueueItem['batch'] }
const rows = computed<QueueRow[]>(() => queue.value.map((q) => ({ id: q.batch.id, worksiteName: q.worksiteName, batch: q.batch })))

/* ── 차수 열어 보기·승인·반려 */
const opened = ref<{ worksiteName: string; detail: HrBatchDetail } | null>(null)
const openedOpen = computed({
  get: () => !!opened.value,
  set: (v: boolean) => {
    if (!v) opened.value = null
  },
})
const returnNote = ref('')
const deciding = ref(false)
const decisionError = ref('')

async function openBatch(row: QueueRow) {
  try {
    const detail = await api.approverBatch(row.batch.id)
    returnNote.value = ''
    decisionError.value = ''
    opened.value = { worksiteName: row.worksiteName, detail }
  } catch (e) {
    toast.add({ title: hrFail('approval.open', e, '급여 차수를 불러오지 못했습니다.'), color: 'error' })
  }
}

async function decide(action: 'approve' | 'return') {
  const o = opened.value
  if (!o || deciding.value) return
  const note = returnNote.value.trim()
  if (action === 'return' && !note) {
    decisionError.value = '반려 사유를 적어 주세요. 근무지 담당에게 그대로 보입니다.'
    return
  }
  if (action === 'approve' && !confirm(`${o.worksiteName} ${monthLabel(o.detail.batch.payroll_month)} 급여 ${revisionLabel(o.detail.batch)}를 승인하시겠습니까? 승인하면 회계가 지급을 확인할 수 있습니다.`)) return
  deciding.value = true
  decisionError.value = ''
  try {
    if (action === 'approve') await api.approveBatch(o.detail.batch.id)
    else await api.returnBatch(o.detail.batch.id, note)
    toast.add({ title: action === 'approve' ? '승인했습니다.' : '반려했습니다.', color: 'success' })
    opened.value = null
  } catch (e) {
    decisionError.value = hrFail('approval.decide', e)
  } finally {
    deciding.value = false
    load()
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <EmptyState
      v-if="hrAccess.access.value && institutions.length === 0"
      icon="i-lucide-badge-check"
      title="급여 승인 권한이 있는 기관이 없습니다."
      description="급여 승인 권한은 「HR 설정」에서 운영관리자 계정에 줍니다."
    />
    <p v-else-if="hrAccess.failed.value && !hrAccess.access.value" role="alert" class="text-sm text-red-600">
      HR 권한을 확인하지 못했습니다. 잠시 뒤 새로고침해 주세요.
    </p>

    <template v-else>
      <p class="text-sm text-muted">
        근무지 담당이 제출한 급여입니다. 승인할 때 서버가 출결 대조·명단·근무일 변경이 제출 때와 같은지 다시 확인합니다. 제출한 본인은 승인할 수 없습니다.
      </p>
      <p v-if="loadError" role="alert" class="text-sm text-red-600">{{ loadError }}</p>

      <DataTable :columns="columns" :rows="rows" :loading="loading" :total="rows.length" :paginated="false" empty-text="승인을 기다리는 급여가 없습니다.">
        <template #toolbar>
          <PillSelect v-model="institutionId" :options="institutions" />
          <PillSelect v-model="month" :options="months" />
          <AppButton variant="outline" @click="load">새로고침</AppButton>
        </template>
        <template #cell-revision="{ row }">{{ revisionLabel(row.batch) }}</template>
        <template #cell-rate="{ row }"><span class="tabular-nums">{{ won(row.batch.hourly_rate_won) }}</span></template>
        <template #cell-submitted="{ row }">
          <span class="tabular-nums">{{ fmtStamp(row.batch.submitted_at) }}</span>
          <span v-if="row.batch.submission_due_date < seoulDateOf(row.batch.submitted_at)" class="block text-xs font-medium text-accent">
            기한({{ dayLabel(row.batch.submission_due_date) }}) 지남
          </span>
        </template>
        <template #actions="{ row }">
          <button v-if="!loading" type="button" class="text-sm font-medium text-brand-500 hover:underline" @click="openBatch(row as QueueRow)">
            열어 보기
          </button>
        </template>
      </DataTable>
    </template>

    <AppModal
      v-model:open="openedOpen"
      :title="opened ? `${opened.worksiteName} ${monthLabel(opened.detail.batch.payroll_month)} 급여 ${revisionLabel(opened.detail.batch)}` : ''"
      width="max-w-5xl"
      :before-close="() => !deciding"
    >
      <div v-if="opened" class="space-y-4">
        <div class="text-sm text-body tabular-nums">
          시급 {{ won(opened.detail.batch.hourly_rate_won) }} ·
          {{ opened.detail.batch.rounding_scope === 'daily' ? '날마다 30분 단위 버림' : '한 달 합계 30분 단위 버림' }}
          <span v-if="opened.detail.batch.correction_reason" class="block">정정 사유: {{ opened.detail.batch.correction_reason }}</span>
          <span v-if="opened.detail.batch.evidence_refs?.length" class="block text-muted">증빙: {{ opened.detail.batch.evidence_refs.join(' · ') }}</span>
        </div>
        <HrEntriesTable :entries="opened.detail.entries" />
        <p v-if="decisionError" role="alert" class="text-sm text-red-600">{{ decisionError }}</p>
        <FormField label="반려 사유" hint="반려할 때만 적습니다. 근무지 담당에게 그대로 보입니다.">
          <AppTextarea v-model="returnNote" :rows="2" :maxlength="1000" />
        </FormField>
      </div>
      <template #footer>
        <AppButton variant="outline" color="neutral" size="sm" :disabled="deciding" @click="opened = null">닫기</AppButton>
        <AppButton variant="outline" color="down" size="sm" :disabled="deciding" @click="decide('return')">반려</AppButton>
        <AppButton size="sm" :loading="deciding" @click="decide('approve')">승인</AppButton>
      </template>
    </AppModal>
  </div>
</template>
