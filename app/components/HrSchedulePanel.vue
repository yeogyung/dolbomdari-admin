<!-- HR 근무일 변경 탭 — 시니어 휴가 신청(근무일 변경) 승인·보완 안내·취소와 증빙 기반 출근 중단 기록 (/dbo/hr/schedule) -->
<script setup lang="ts">
import { ref, computed } from 'vue'
import type { Column } from '~/types/table'
import type { HrRequestStatus, HrScheduleRequest, HrWorksiteMonth } from '~/types/hr'

const props = defineProps<{ data: HrWorksiteMonth; worksiteId: string; today: string }>()
const emit = defineEmits<{ changed: [] }>()

const api = useHrApi()
const toast = useToast()

const names = computed(() => new Map(props.data.roster.map((p) => [p.id, p.name])))
type Row = HrScheduleRequest & { name: string; line: string }
const statusFilter = ref<HrRequestStatus | ''>('')
const kindFilter = ref<'' | 'change' | 'suspension'>('')

const columns: Column[] = [
  { key: 'name', label: '이름', strong: true },
  { key: 'kind', label: '종류' },
  { key: 'line', label: '날짜' },
  { key: 'reason', label: '사유' },
  { key: 'status', label: '처리' },
]

/** 기다리는 신청이 먼저, 그다음 날짜순 */
const rows = computed<Row[]>(() =>
  props.data.schedule
    .filter((r) => (!statusFilter.value || r.status === statusFilter.value) && (!kindFilter.value || r.kind === kindFilter.value))
    .map((r) => ({ ...r, name: names.value.get(r.directory_id) ?? '—', line: scheduleLine(r) }))
    .sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending') || a.start_date.localeCompare(b.start_date)),
)

/* ── 승인·보완 안내·취소 */
type Action = 'approve' | 'return' | 'cancel'
const ACTION_TITLE: Record<Action, string> = {
  approve: '이 휴가 신청을 승인할까요?',
  return: '보완 안내로 돌려보낼까요?',
  cancel: '이 기록을 취소할까요?',
}
const decision = ref<{ row: Row; action: Action } | null>(null)
const decisionOpen = computed({
  get: () => !!decision.value,
  set: (v: boolean) => {
    if (!v) decision.value = null
  },
})
const note = ref('')
const deciding = ref(false)
const decisionError = ref('')

function openDecision(row: Row, action: Action) {
  note.value = ''
  decisionError.value = ''
  decision.value = { row, action }
  if (action === 'return' && row.kind === 'change') loadReplacementDays(row.id)
}

/* ── 보완 안내 창의 「어르신이 고를 수 있는 날」(HR QA 2026-12-14 72행) */
const replacementDays = ref<string[] | null>(null)
const replacementLoading = ref(false)
const replacementFailed = ref(false)
const replacementText = computed(() => replacementDaysText(replacementDays.value))
/** 창을 빨리 바꿔 열어도 마지막에 연 신청의 날만 보인다 */
let replacementSeq = 0
async function loadReplacementDays(requestId: string) {
  const current = ++replacementSeq
  replacementDays.value = null
  replacementFailed.value = false
  replacementLoading.value = true
  try {
    const dates = await api.replacementDates(requestId)
    if (current === replacementSeq) replacementDays.value = dates
  } catch (e: any) {
    if (current !== replacementSeq) return
    const status: number | undefined = e?.status ?? e?.statusCode
    // 이 조회를 모르는 옛 서버(400)면 칸을 숨긴다. 그 밖의 오류는 알리되 보완 안내는 그대로 보낼 수 있다
    if (status !== 400) {
      replacementFailed.value = true
      console.error('[hr] 고를 수 있는 날 조회 실패', requestId, e)
    }
  } finally {
    if (current === replacementSeq) replacementLoading.value = false
  }
}

async function submitDecision() {
  const d = decision.value
  if (!d || deciding.value) return
  const text = note.value.trim()
  if (d.action !== 'approve' && !text) {
    decisionError.value = d.action === 'return' ? '시니어에게 보일 보완 안내를 적어 주세요.' : '취소 사유를 적어 주세요.'
    return
  }
  deciding.value = true
  decisionError.value = ''
  try {
    if (d.action === 'approve') await api.approveChange(d.row.id, text || undefined)
    else if (d.action === 'return') await api.returnChange(d.row.id, text)
    else await api.cancelSchedule(d.row.id, text)
    toast.add({
      title: d.action === 'approve' ? '승인했습니다. 대신 활동할 날 근무가 생겼습니다.' : d.action === 'return' ? '보완 안내를 보냈습니다.' : '취소했습니다.',
      color: 'success',
    })
    decision.value = null
  } catch (e) {
    // 창을 닫지 않는다 — 「대신 날이 막혔다」 같은 안내를 읽고 보완 안내로 바꿀 수 있게
    decisionError.value = hrFail('schedule.decide', e)
  } finally {
    deciding.value = false
    emit('changed')
  }
}

/* ── 출근 중단 기록 */
const suspensionOpen = ref(false)
/** 시니어를 고르지 않았으면 null — SelectField 는 null 일 때만 「시니어 고르기」를 보인다 */
const suspension = ref({ directoryId: null as string | null, startDate: '', endDate: '', reason: '', evidenceRef: '' })
const suspensionError = ref('')
const saving = ref(false)

function openSuspension() {
  suspension.value = { directoryId: null, startDate: props.today, endDate: props.today, reason: '', evidenceRef: '' }
  suspensionError.value = ''
  suspensionOpen.value = true
}

/** 서버 조건(`hr_invalid_suspension`) — 1~14일 */
function suspensionDays(): number | null {
  const { startDate, endDate } = suspension.value
  if (!startDate || !endDate) return null
  return Math.round((Date.parse(endDate) - Date.parse(startDate)) / 86_400_000) + 1
}

async function submitSuspension() {
  if (saving.value) return
  const s = suspension.value
  const directoryId = s.directoryId
  const days = suspensionDays()
  if (!directoryId) suspensionError.value = '시니어를 고르세요.'
  else if (days === null || days < 1 || days > 14) suspensionError.value = '기간은 시작일부터 14일 안이어야 합니다.'
  else if (!s.reason.trim()) suspensionError.value = '사유를 적어 주세요.'
  else if (!s.evidenceRef.trim()) suspensionError.value = '증빙(진단서·신청서 등)을 적어 주세요.'
  else suspensionError.value = ''
  if (suspensionError.value || !directoryId) return
  saving.value = true
  try {
    await api.recordSuspension({
      worksiteId: props.worksiteId,
      directoryId,
      startDate: s.startDate,
      endDate: s.endDate,
      reason: s.reason.trim(),
      evidenceRef: s.evidenceRef.trim(),
    })
    toast.add({ title: '출근 중단을 기록했습니다.', color: 'success' })
    suspensionOpen.value = false
  } catch (e) {
    suspensionError.value = hrFail('schedule.suspension', e)
  } finally {
    saving.value = false
    emit('changed')
  }
}

const ACTION_LABEL: Record<Action, string> = { approve: '승인', return: '보완 안내', cancel: '취소' }
</script>

<template>
  <div class="flex flex-col gap-4">
    <p class="text-sm text-muted">
      시니어가 앱에서 낸 휴가 신청(쉬는 날 → 대신 활동할 날)과 담당이 기록한 출근 중단입니다. 승인하면 원래 날 근무는 「옮김」이 되고 대신 날 근무가
      생깁니다. 기다리는 신청이 남아 있으면 그 달 급여를 확정할 수 없으니 먼저 처리해 주세요.
    </p>

    <DataTable :columns="columns" :rows="rows" :total="rows.length" :paginated="false" empty-text="이 달 신청·기록이 없습니다.">
      <template #toolbar>
        <PillSelect
          v-model="statusFilter"
          :options="[
            { label: '처리 상태 전체', value: '' },
            { label: '기다림', value: 'pending' },
            { label: '승인', value: 'approved' },
            { label: '보완 안내', value: 'returned' },
            { label: '취소', value: 'cancelled' },
          ]"
        />
        <PillSelect
          v-model="kindFilter"
          :options="[
            { label: '종류 전체', value: '' },
            { label: '근무일 변경', value: 'change' },
            { label: '출근 중단', value: 'suspension' },
          ]"
        />
      </template>
      <template #toolbar-end>
        <AppButton size="sm" variant="outline" icon="i-lucide-plus" @click="openSuspension">출근 중단 기록</AppButton>
      </template>

      <template #cell-kind="{ row }">{{ row.kind === 'change' ? '근무일 변경' : '출근 중단' }}</template>
      <template #cell-line="{ row }"><span class="tabular-nums">{{ row.line }}</span></template>
      <template #cell-reason="{ row }">
        <p class="max-w-xs truncate text-body" :title="row.reason">{{ row.reason }}</p>
        <p v-if="row.evidence_ref" class="mt-0.5 max-w-xs truncate text-xs text-muted" :title="row.evidence_ref">증빙: {{ row.evidence_ref }}</p>
        <p class="mt-0.5 text-xs text-muted tabular-nums">{{ fmtStamp(row.requested_at) }}</p>
      </template>
      <template #cell-status="{ row }">
        <StatusBadge :tone="hrRequestStatusTone(row.status as HrRequestStatus)">
          {{ withdrawnBySenior(row as HrScheduleRequest) ? '본인 취소' : HR_REQUEST_STATUS_LABELS[row.status as HrRequestStatus] }}
        </StatusBadge>
        <span v-if="row.decision_note" class="mt-1 block max-w-xs text-xs text-body">메모: {{ row.decision_note }}</span>
        <span v-if="row.cancellation_reason" class="mt-1 block max-w-xs text-xs text-body">취소 사유: {{ row.cancellation_reason }}</span>
      </template>

      <template #actions="{ row }">
        <div class="flex items-center justify-end gap-3">
          <button
            v-for="a in scheduleActions(row as HrScheduleRequest)"
            :key="a"
            type="button"
            class="text-sm font-medium hover:underline"
            :class="a === 'approve' ? 'text-brand-500' : a === 'cancel' ? 'text-down' : 'text-body'"
            @click="openDecision(row as Row, a)"
          >
            {{ ACTION_LABEL[a] }}
          </button>
        </div>
      </template>
    </DataTable>

    <AppModal v-model:open="decisionOpen" :title="decision ? ACTION_TITLE[decision.action] : ''" width="max-w-lg" :before-close="() => !deciding">
      <div v-if="decision" class="space-y-4">
        <p v-if="decisionError" role="alert" class="text-sm text-red-600">{{ decisionError }}</p>
        <div class="rounded-lg border border-hairline bg-surface-soft px-4 py-3 text-sm">
          <p class="font-semibold text-ink">{{ decision.row.name }} · {{ decision.row.kind === 'change' ? '근무일 변경' : '출근 중단' }}</p>
          <p class="mt-0.5 text-body tabular-nums">{{ decision.row.line }}</p>
          <p class="mt-1 text-muted">사유: {{ decision.row.reason }}</p>
        </div>
        <p v-if="decision.action === 'approve'" class="text-sm text-body">
          대신 활동할 날에 같은 시간 근무가 생기고, 원래 날 근무는 「옮김」이 됩니다. 시니어 앱의 휴가 신청 화면에 결과가 보입니다.
        </p>
        <p v-else-if="decision.action === 'cancel' && decision.row.status === 'approved' && decision.row.kind === 'change'" class="text-sm text-body">
          대신 활동할 날 근무를 취소하고 원래 날 근무를 되살립니다. 대신 날에 이미 출결이 있으면 취소할 수 없습니다.
        </p>
        <div
          v-if="decision.action === 'return' && decision.row.kind === 'change' && (replacementLoading || replacementFailed || replacementText)"
          class="rounded-lg border border-hairline px-4 py-3 text-sm"
        >
          <p class="font-semibold text-ink">어르신이 대신 활동할 날로 고를 수 있는 날 (앞으로 30일)</p>
          <p v-if="replacementLoading" class="mt-0.5 text-muted">불러오는 중…</p>
          <p v-else-if="replacementFailed" role="alert" class="mt-0.5 text-red-600">
            고를 수 있는 날을 불러오지 못했습니다. 보완 안내는 그대로 보낼 수 있습니다.
          </p>
          <p v-else class="mt-0.5 text-body tabular-nums">{{ replacementText }}</p>
          <p class="mt-1 text-xs text-muted">평소 근무 요일, 이미 활동이 있는 날, 근무지 휴무일, 배정 기간 밖은 앱에서 고를 수 없어 뺐습니다.</p>
        </div>
        <FormField
          :label="decision.action === 'approve' ? '메모' : decision.action === 'return' ? '보완 안내' : '취소 사유'"
          :required="decision.action !== 'approve'"
          :hint="decision.action === 'return' ? '시니어 앱에 그대로 보입니다. 무엇을 고쳐 다시 신청하면 되는지 적어 주세요.' : decision.action === 'approve' ? '비워도 됩니다.' : undefined"
        >
          <AppTextarea v-model="note" :rows="3" :maxlength="1000" />
        </FormField>
      </div>
      <template #footer>
        <AppButton variant="outline" color="neutral" size="sm" :disabled="deciding" @click="decision = null">닫기</AppButton>
        <AppButton size="sm" :color="decision?.action === 'cancel' ? 'down' : 'primary'" :loading="deciding" @click="submitDecision">
          {{ decision ? ACTION_LABEL[decision.action] : '' }}
        </AppButton>
      </template>
    </AppModal>

    <AppModal v-model:open="suspensionOpen" title="출근 중단 기록" width="max-w-lg" :before-close="() => !saving">
      <div class="space-y-4">
        <p class="text-sm text-body">
          입원·요양처럼 증빙이 있는 쉼을 기록합니다. 기록하면 바로 승인으로 남고, 그 기간에 출결 기록이 없는 날은 출결 확인에서 저절로 「중단」(0분)으로 처리됩니다. 한 번에 14일까지입니다.
        </p>
        <p v-if="suspensionError" role="alert" class="text-sm text-red-600">{{ suspensionError }}</p>
        <FormField label="시니어" required>
          <SelectField
            v-model="suspension.directoryId"
            :options="data.roster.map((p) => ({ label: withPhoneTail(p.name, p.phoneTail), value: p.id }))"
            placeholder="시니어 고르기"
          />
        </FormField>
        <div class="grid grid-cols-2 gap-3">
          <FormField label="시작일" required><DateField v-model="suspension.startDate" /></FormField>
          <FormField label="마지막 날" required><DateField v-model="suspension.endDate" /></FormField>
        </div>
        <FormField label="사유" required><AppTextarea v-model="suspension.reason" :rows="2" :maxlength="1000" /></FormField>
        <FormField label="증빙" required hint="서류 이름이나 보관 위치(예: 진단서 2026-11-03, 사무실 보관철 3번)">
          <TextField v-model="suspension.evidenceRef" />
        </FormField>
      </div>
      <template #footer>
        <AppButton variant="outline" color="neutral" size="sm" :disabled="saving" @click="suspensionOpen = false">닫기</AppButton>
        <AppButton size="sm" :loading="saving" @click="submitSuspension">기록</AppButton>
      </template>
    </AppModal>
  </div>
</template>
