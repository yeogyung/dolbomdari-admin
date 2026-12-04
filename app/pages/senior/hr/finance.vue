<!-- 지급·명세서 — 기관 회계(master)가 승인된 급여의 실제 지급일을 확인하고 사람별 명세서 PDF 를 올려 게시한다 (/dbo/hr query:finance_month · payment) -->
<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import type { Column } from '~/types/table'
import type { Program } from '~/types/dbo'
import type { HrBatchDetail, HrEntry, HrFinanceMonth, HrFinanceSite } from '~/types/hr'

useAdminHeader().setHeader('지급·명세서')

const api = useHrApi()
const admin = useDboAdmin()
const hrAccess = useHrAccess()
const toast = useToast()

const today = todaySeoul()
const months = hrMonths(today).slice(1)
const month = ref(months[1]!.value)
const institutions = computed(() => institutionsWith(hrAccess.access.value ?? [], 'accountant'))
const institutionId = ref('')
const programs = ref<Program[]>([])
const programId = ref('')

const finance = ref<HrFinanceMonth | null>(null)
const loading = ref(false)
const loadError = ref('')
let sequence = 0
async function load() {
  if (!institutionId.value) return
  const current = ++sequence
  loading.value = true
  try {
    const res = await api.financeMonth(institutionId.value, payrollMonth(month.value), programId.value || undefined)
    if (current !== sequence) return
    finance.value = res
    loadError.value = ''
  } catch (e) {
    if (current !== sequence) return
    finance.value = null
    loadError.value = hrErrorMessage(e, '회계 집계를 불러오지 못했습니다.')
  } finally {
    if (current === sequence) loading.value = false
  }
}
watch(institutions, (list) => {
  if (!list.some((i) => i.value === institutionId.value)) institutionId.value = list[0]?.value ?? ''
})
watch([institutionId, month, programId], load)
onMounted(async () => {
  admin
    .listPrograms()
    .then((r) => (programs.value = r.items))
    // 사업 거르기만 못 쓴다 — 집계는 기관 전체로 된다
    .catch((e) => console.error('[hr] 사업 목록 조회 실패', e))
  await hrAccess.load(true)
  if (!institutionId.value) institutionId.value = institutions.value[0]?.value ?? ''
})

const columns: Column[] = [
  { key: 'name', label: '근무지', strong: true },
  { key: 'status', label: '급여' },
  { key: 'participants', label: '인원', align: 'right' },
  { key: 'gross', label: '총액', align: 'right' },
  { key: 'net', label: '실지급', align: 'right' },
  { key: 'paid', label: '지급' },
]
const rows = computed(() => (finance.value?.worksites ?? []).map((w) => ({ ...w, id: w.worksite_id })))
const programName = (id: string) => programs.value.find((p) => p.id === id)?.name ?? ''

/* ── 지급 확인 */
const paying = ref<HrFinanceSite | null>(null)
const payingOpen = computed({
  get: () => !!paying.value,
  set: (v: boolean) => {
    if (!v) paying.value = null
  },
})
const paidOn = ref('')
const payError = ref('')
const paySaving = ref(false)
function startPay(site: HrFinanceSite) {
  paidOn.value = today
  payError.value = ''
  paying.value = site
}
async function confirmPay() {
  const site = paying.value
  if (!site?.batch_id || paySaving.value) return
  if (!paidOn.value) {
    payError.value = '지급일을 고르세요.'
    return
  }
  paySaving.value = true
  try {
    await api.confirmPayment(site.batch_id, paidOn.value)
    toast.add({ title: `${site.name} 지급을 확인했습니다. 이제 명세서를 올릴 수 있습니다.`, color: 'success' })
    paying.value = null
  } catch (e) {
    payError.value = hrErrorMessage(e)
  } finally {
    paySaving.value = false
    load()
  }
}

/* ── 명세서 */
const statements = ref<{ site: HrFinanceSite; detail: HrBatchDetail } | null>(null)
const statementsOpen = computed({
  get: () => !!statements.value,
  set: (v: boolean) => {
    if (!v) statements.value = null
  },
})
const uploading = ref<string | null>(null)

async function openStatements(site: HrFinanceSite) {
  if (!site.batch_id) return
  try {
    statements.value = { site, detail: await api.accountantBatch(site.batch_id) }
  } catch (e) {
    toast.add({ title: hrErrorMessage(e, '급여 차수를 불러오지 못했습니다.'), color: 'error' })
  }
}
async function reloadStatements() {
  const s = statements.value
  if (!s?.site.batch_id) return
  try {
    statements.value = { site: s.site, detail: await api.accountantBatch(s.site.batch_id) }
  } catch (e) {
    toast.add({ title: hrErrorMessage(e, '명세서 목록을 다시 불러오지 못했습니다.'), color: 'warning' })
  }
}

/** 버킷이 PDF·5MB 만 받는다 — 보내기 전에 거른다 */
const STATEMENT_MAX = 5 * 1024 * 1024
async function upload(entry: HrEntry, event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (file.type !== 'application/pdf') {
    toast.add({ title: 'PDF 파일만 올릴 수 있습니다.', color: 'warning' })
    return
  }
  if (file.size > STATEMENT_MAX) {
    toast.add({ title: '명세서 파일은 5MB까지입니다.', color: 'warning' })
    return
  }
  uploading.value = entry.id
  try {
    await api.uploadStatement(entry.id, file)
    toast.add({ title: `${entry.participant_name} 명세서를 게시했습니다. 시니어 앱 「내 급여」에 보입니다.`, color: 'success' })
  } catch (e) {
    toast.add({ title: hrErrorMessage(e, '명세서를 올리지 못했습니다.'), color: 'error' })
  } finally {
    uploading.value = null
    reloadStatements()
  }
}

async function view(entry: HrEntry) {
  // 주소를 받기 전에 창을 연다 — 비동기 뒤에 열면 팝업 차단에 걸린다
  const win = window.open('', '_blank')
  try {
    const { url } = await api.statementUrl(entry.id)
    if (win) win.location.href = url
    else window.location.href = url
  } catch (e) {
    win?.close()
    toast.add({ title: hrErrorMessage(e, '명세서를 열지 못했습니다.'), color: 'error' })
  }
}

const paid = computed(() => !!statements.value?.site.paid_on)
const readyCount = computed(() => statements.value?.detail.entries.filter((e) => e.statementReady).length ?? 0)
</script>

<template>
  <div class="flex flex-col gap-6">
    <EmptyState
      v-if="hrAccess.access.value && institutions.length === 0"
      icon="i-lucide-wallet"
      title="회계 권한이 있는 기관이 없습니다."
      description="회계 권한은 「HR 설정」에서 운영관리자 계정에 줍니다."
    />
    <p v-else-if="hrAccess.failed.value && !hrAccess.access.value" role="alert" class="text-sm text-red-600">
      HR 권한을 확인하지 못했습니다. 잠시 뒤 새로고침해 주세요.
    </p>

    <template v-else>
      <div class="flex flex-wrap items-center gap-2">
        <PillSelect v-model="institutionId" :options="institutions" />
        <PillSelect v-model="month" :options="months" />
        <PillSelect v-if="programs.length" v-model="programId" :options="[{ label: '사업 전체', value: '' }, ...programs.map((p) => ({ label: p.name, value: p.id }))]" />
        <AppButton variant="outline" :loading="loading" @click="load">새로고침</AppButton>
      </div>
      <p class="text-sm text-muted">
        승인된 가장 나중 차수만 지급할 수 있습니다. 지급은 기관 밖(은행)에서 하고, 여기서는 실제 지급일을 확인합니다. 지급을 확인해야 명세서를 올릴 수 있고,
        게시한 명세서는 시니어 앱 「내 급여」에 보입니다.
      </p>
      <p v-if="loadError" role="alert" class="text-sm text-red-600">{{ loadError }}</p>

      <div v-if="finance" class="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="승인된 근무지" :value="`${finance.approvedWorksites}곳`" />
        <StatCard label="인원" :value="`${finance.participants}명`" />
        <StatCard label="총액" :value="won(finance.grossWon)" />
        <StatCard label="공제" :value="won(finance.deductionWon)" />
        <StatCard label="실지급" :value="won(finance.netWon)" tone="primary" />
      </div>

      <DataTable :columns="columns" :rows="rows" :loading="loading" :total="rows.length" :paginated="false" empty-text="이 달 HR 근무지가 없습니다.">
        <template #cell-name="{ row }">
          <span class="font-medium text-ink">{{ row.name }}</span>
          <span v-if="programName(row.program_id)" class="block text-xs text-muted">{{ programName(row.program_id) }}</span>
        </template>
        <template #cell-status="{ row }">
          <StatusBadge :tone="batchStatusTone(row.latest_status)">{{ row.latest_status ? BATCH_STATUS_LABELS[row.latest_status as keyof typeof BATCH_STATUS_LABELS] : '차수 없음' }}</StatusBadge>
          <span v-if="row.batch_id && row.latest_status !== 'approved'" class="block text-xs text-muted">지급 대상은 {{ row.revision }}차 승인본</span>
          <span v-else-if="row.revision" class="block text-xs text-muted">{{ row.revision }}차</span>
        </template>
        <template #cell-participants="{ row }"><span class="tabular-nums">{{ row.participants ?? '—' }}</span></template>
        <template #cell-gross="{ row }"><span class="tabular-nums">{{ won(row.gross) }}</span></template>
        <template #cell-net="{ row }"><span class="font-medium text-ink tabular-nums">{{ won(row.net) }}</span></template>
        <template #cell-paid="{ row }">
          <span v-if="row.paid_on" class="tabular-nums">{{ dayLabel(row.paid_on) }}</span>
          <span v-else-if="row.batch_id" class="text-muted">확인 전</span>
          <span v-else class="text-muted">—</span>
          <span v-if="row.requires_payment_review" class="mt-1 block max-w-xs text-xs font-medium text-accent">
            앞 차수가 이미 지급됐습니다. 차액을 지급한 뒤 지급일을 확인하세요.
          </span>
        </template>
        <template #actions="{ row }">
          <div v-if="row.batch_id" class="flex items-center justify-end gap-3">
            <button v-if="!row.paid_on" type="button" class="text-sm font-medium text-brand-500 hover:underline" @click="startPay(row as HrFinanceSite)">지급 확인</button>
            <button type="button" class="text-sm font-medium text-body hover:underline" @click="openStatements(row as HrFinanceSite)">명세서</button>
          </div>
        </template>
      </DataTable>
    </template>

    <AppModal v-model:open="payingOpen" title="지급 확인" width="max-w-md" :before-close="() => !paySaving">
      <div v-if="paying" class="space-y-4">
        <p class="text-sm text-body">
          {{ paying.name }} {{ monthLabel(month) }} 급여 {{ paying.revision }}차 — {{ paying.participants }}명, 실지급 {{ won(paying.net) }}. 실제로 지급한 날을 고르세요.
          확인한 뒤에는 바꿀 수 없고, 바꾸려면 정정 차수가 필요합니다.
        </p>
        <p v-if="payError" role="alert" class="text-sm text-red-600">{{ payError }}</p>
        <FormField label="지급일" required hint="급여 달 1일부터 오늘 사이"><DateField v-model="paidOn" /></FormField>
      </div>
      <template #footer>
        <AppButton variant="outline" color="neutral" size="sm" :disabled="paySaving" @click="paying = null">닫기</AppButton>
        <AppButton size="sm" :loading="paySaving" @click="confirmPay">지급 확인</AppButton>
      </template>
    </AppModal>

    <AppModal
      v-model:open="statementsOpen"
      :title="statements ? `${statements.site.name} ${monthLabel(month)} 명세서` : ''"
      width="max-w-5xl"
      :before-close="() => !uploading"
    >
      <div v-if="statements" class="space-y-3">
        <p v-if="!paid" class="text-sm font-medium text-accent">지급을 확인해야 명세서를 올릴 수 있습니다.</p>
        <p v-else class="text-sm text-body tabular-nums">
          게시 {{ readyCount }} / {{ statements.detail.entries.length }}명. 사람마다 PDF(5MB까지)를 올리면 바로 게시됩니다. 게시한 명세서는 바꿀 수 없습니다.
        </p>
        <HrEntriesTable :entries="statements.detail.entries">
          <template #actions="{ row }">
            <div class="flex items-center justify-end gap-3">
              <button v-if="row.statementReady" type="button" class="text-sm font-medium text-brand-500 hover:underline" @click="view(row)">보기</button>
              <label
                v-else-if="paid"
                class="cursor-pointer text-sm font-medium text-brand-500 hover:underline"
                :class="uploading ? 'pointer-events-none opacity-50' : ''"
              >
                {{ uploading === row.id ? '올리는 중…' : 'PDF 올리기' }}
                <input type="file" accept="application/pdf" class="sr-only" :disabled="!!uploading" @change="upload(row, $event)" />
              </label>
              <span v-else class="text-sm text-muted">지급 확인 전</span>
            </div>
          </template>
        </HrEntriesTable>
      </div>
      <template #footer>
        <AppButton variant="outline" color="neutral" size="sm" :disabled="!!uploading" @click="statements = null">닫기</AppButton>
      </template>
    </AppModal>
  </div>
</template>
