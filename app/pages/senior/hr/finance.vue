<!-- 지급·명세서 — 기관 회계(master)가 승인된 급여의 실제 지급일을 확인하고 사람별 명세서 PDF 를 올려 게시한다 (/dbo/hr query:finance_month · payment) -->
<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import type { Column } from '~/types/table'
import type { Program } from '~/types/dbo'
import type { HrBatchDetail, HrEntry, HrFinanceMonth, HrFinanceSite } from '~/types/hr'
import { StatementStorageError } from '~/composables/useHrApi'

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
const programsFailed = ref(false)
const programId = ref('')

const finance = ref<HrFinanceMonth | null>(null)
/**
 * 지금 표가 그린 달. 창 문구는 고른 달이 아니라 이 달로 쓴다 — 달을 바꾼 직후 남은 행에서 「지급 확인」을 누르면
 * 새 달 이름으로 지난 달 차수를 확정하게 된다. 기관·달·사업이 바뀌면 표를 먼저 비운다
 */
const loadedMonth = ref('')
const loading = ref(false)
const loadError = ref('')
let sequence = 0
let loadedKey = ''
async function load() {
  if (!institutionId.value) return
  const key = `${institutionId.value}:${month.value}:${programId.value}`
  if (key !== loadedKey) finance.value = null
  const current = ++sequence
  loading.value = true
  try {
    const res = await api.financeMonth(institutionId.value, payrollMonth(month.value), programId.value || undefined)
    if (current !== sequence) return
    finance.value = res
    loadedKey = key
    loadedMonth.value = month.value
    loadError.value = ''
  } catch (e) {
    if (current !== sequence) return
    finance.value = null
    loadedKey = ''
    loadError.value = hrFail('finance.load', e, '회계 집계를 불러오지 못했습니다.')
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
    // 사업 거르기만 못 쓴다 — 집계는 기관 전체로 된다. 거르기가 말없이 사라지지 않게 화면에 적는다
    .catch((e) => {
      console.error('[hr] 사업 목록 조회 실패', e)
      programsFailed.value = true
    })
  await hrAccess.load(true)
  if (!institutionId.value) institutionId.value = institutions.value[0]?.value ?? ''
})

const columns: Column[] = [
  { key: 'name', label: '근무지', strong: true },
  { key: 'status', label: '급여' },
  { key: 'paid', label: '지급' },
  // 오른쪽 정렬 숫자 열은 끝에 둔다 — 뒤에 왼쪽 정렬 열이 오면 칸 여백(12px)뿐이라 두 값이 붙어 보인다
  { key: 'participants', label: '인원', align: 'right' },
  { key: 'gross', label: '총액', align: 'right' },
  { key: 'net', label: '실지급', align: 'right' },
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
/** 정정본(앞 차수가 이미 지급됨)이면 차액만 지급했다고 따로 확인받는다 — 창의 금액은 정정본 전체라 그대로 이체하면 두 번 준다 */
const differenceOnly = ref(false)
function startPay(site: HrFinanceSite) {
  paidOn.value = today
  payError.value = ''
  differenceOnly.value = false
  paying.value = site
}
async function confirmPay() {
  const site = paying.value
  if (!site?.batch_id || paySaving.value) return
  if (!paidOn.value) {
    payError.value = '지급일을 고르세요.'
    return
  }
  if (site.requires_payment_review && !differenceOnly.value) {
    payError.value = '앞 차수와의 차액만 지급했는지 확인해 주세요.'
    return
  }
  paySaving.value = true
  try {
    await api.confirmPayment(site.batch_id, paidOn.value)
    toast.add({ title: `${site.name} 지급을 확인했습니다. 이제 명세서를 올릴 수 있습니다.`, color: 'success' })
    paying.value = null
  } catch (e) {
    payError.value = hrFail('finance.confirmPayment', e)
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
    toast.add({ title: hrFail('finance.openStatements', e, '급여 차수를 불러오지 못했습니다.'), color: 'error' })
  }
}
async function reloadStatements() {
  const s = statements.value
  if (!s?.site.batch_id) return
  try {
    statements.value = { site: s.site, detail: await api.accountantBatch(s.site.batch_id) }
  } catch (e) {
    toast.add({ title: hrFail('finance.reloadStatements', e, '명세서 목록을 다시 불러오지 못했습니다.'), color: 'warning' })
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
    let target: { path: string; token: string }
    try {
      target = await api.statementUploadTarget(entry.id)
    } catch (e: any) {
      // 앞서 올린 파일이 남아 있으면 서버가 올리기 주소를 서명하지 못해 500 이 날 수 있다(저장소가 같은 경로를 거절)
      if ((e?.status ?? e?.statusCode) === 500) {
        console.error('[hr] 명세서 올리기 주소 실패', e)
        await offerLeftover(entry, '올리기 주소를 받지 못했습니다. 앞서 올리기만 되고 게시되지 않은 파일이 남아 있으면 이렇게 됩니다.')
        return
      }
      throw e
    }
    if ((await api.putStatement(target, file)) === 'exists') {
      await offerLeftover(entry, '앞서 올리기만 되고 게시되지 않은 파일이 남아 있습니다. 지금 고른 파일로 바꿀 수는 없습니다.')
      return
    }
    unpublished.value = new Set(unpublished.value).add(entry.id)
    await publish(entry)
  } catch (e) {
    const message = e instanceof StatementStorageError ? statementStorageMessage(e.storageError) : hrFail('finance.upload', e, '명세서를 올리지 못했습니다.')
    if (e instanceof StatementStorageError) console.error('[hr] 명세서 저장소 올리기 실패', e.storageError)
    toast.add({ title: message, color: 'error' })
  } finally {
    uploading.value = null
    reloadStatements()
  }
}

/** 올리기는 됐는데 게시가 안 된 사람 — 다시 고르지 않고 게시만 다시 한다(같은 화면에서 본 것만) */
const unpublished = ref(new Set<string>())

async function publish(entry: HrEntry) {
  try {
    await api.publishStatement(entry.id)
    const next = new Set(unpublished.value)
    next.delete(entry.id)
    unpublished.value = next
    toast.add({ title: `${entry.participant_name} 명세서를 게시했습니다. 시니어 앱 「내 급여」에 보입니다.`, color: 'success' })
  } catch (e) {
    toast.add({
      title: `파일은 올렸지만 게시하지 못했습니다. 「게시 다시」를 눌러 주세요. ${hrFail('finance.publish', e)}`,
      color: 'error',
    })
  }
}

async function retryPublish(entry: HrEntry) {
  uploading.value = entry.id
  try {
    await publish(entry)
  } finally {
    uploading.value = null
    reloadStatements()
  }
}

/** 게시되지 않은 채 남은 파일 — 무엇이 들었는지 미리 볼 길이 없어, 게시할지 사람이 고른다. 게시한 명세서는 바꿀 수 없다 */
async function offerLeftover(entry: HrEntry, why: string) {
  const ok = confirm(
    `${entry.participant_name} — ${why}\n\n남아 있는 파일을 게시할까요? 게시하면 바꿀 수 없습니다. 그 파일이 ${entry.participant_name}의 명세서가 맞는지 확실하지 않으면 취소하고 개발 담당에게 남은 파일을 지워 달라고 요청하세요.`,
  )
  if (ok) await publish(entry)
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
    toast.add({ title: hrFail('finance.view', e, '명세서를 열지 못했습니다.'), color: 'error' })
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
      <p v-if="programsFailed" class="text-sm text-muted">사업 목록을 불러오지 못해 사업 거르기와 사업 이름을 숨겼습니다. 집계는 기관 전체입니다.</p>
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
          <div v-if="row.batch_id && !loading" class="flex items-center justify-end gap-3">
            <button v-if="!row.paid_on" type="button" class="text-sm font-medium text-brand-500 hover:underline" @click="startPay(row as HrFinanceSite)">지급 확인</button>
            <button type="button" class="text-sm font-medium text-body hover:underline" @click="openStatements(row as HrFinanceSite)">명세서</button>
          </div>
        </template>
      </DataTable>
    </template>

    <AppModal v-model:open="payingOpen" title="지급 확인" width="max-w-md" :before-close="() => !paySaving">
      <div v-if="paying" class="space-y-4">
        <p class="text-sm text-body">
          {{ paying.name }} {{ monthLabel(loadedMonth) }} 급여 {{ paying.revision }}차 — {{ paying.participants }}명, 실지급 {{ won(paying.net) }}. 실제로 지급한 날을 고르세요.
          확인한 뒤에는 바꿀 수 없고, 바꾸려면 정정 차수가 필요합니다.
        </p>
        <div v-if="paying.requires_payment_review" class="rounded-lg border border-hairline bg-surface-soft px-4 py-3 text-sm">
          <p class="font-medium text-down">정정본입니다. 앞 차수가 이미 지급되었습니다.</p>
          <p class="mt-1 text-body">위 금액은 정정본 전체 금액입니다. 그대로 이체하면 두 번 지급됩니다. 앞 차수 지급액과의 차액만 지급한 뒤 확인하세요.</p>
          <div class="mt-2"><Checkbox v-model="differenceOnly" label="앞 차수와의 차액만 지급했습니다" /></div>
        </div>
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
      :title="statements ? `${statements.site.name} ${monthLabel(statements.detail.batch.payroll_month)} 명세서` : ''"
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
              <button
                v-else-if="unpublished.has(row.id)"
                type="button"
                class="text-sm font-medium text-brand-500 hover:underline disabled:opacity-50"
                :disabled="!!uploading"
                @click="retryPublish(row)"
              >
                {{ uploading === row.id ? '게시하는 중…' : '게시 다시' }}
              </button>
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
