<!-- HR 현장별 월 시급 — 급여 관리자가 현장·급여월마다 기본 시급을 사유와 함께 정한다 (/dbo/hr/query:rates, /dbo/hr/pay:set_rate) -->
<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import type { HrRateSite } from '~/types/hr'
import type { Column } from '~/types/table'
import { isMaybeSaved } from '~/utils/managerKnowledge'

useAdminHeader().setHeader('현장별 월 시급')

const RATE_MAX = 10_000_000
const REASON_MAX = 1000
const STALE_TEXT = '다른 사람이 먼저 바꿨습니다. 최신 값을 확인한 뒤 다시 저장해 주세요.'

const api = useHrApi()
const hrAccess = useHrAccess()
const toast = useToast()
const route = useRoute()

const months = hrMonths(todaySeoul())
/**
 * 처음 달은 주소의 달(개인별 월 급여의 [시급 설정])이 고를 수 있는 달이면 그것, 아니면 이번 달 — 목록 첫째는 다음 달이다.
 * 지난달 급여를 하다 이번 달 시급을 넣으면 그 행은 바꿀 수 없고 지난달은 계속 시급 미설정이다
 */
const month = ref(monthFromQuery(months, route.query.month, months[1]!.value))
/** 주소로 온 현장 — 처음 읽은 목록에 있으면 그 현장을 고른다(한 번만) */
let wantedSite = String(route.query.worksite ?? '')
const institutionId = ref('')
const institutions = computed(() => institutionsWith(hrAccess.access.value ?? [], 'payroll_manager'))
const accessReady = ref(false)

const sites = ref<HrRateSite[]>([])
const selectedId = ref('')
const selected = computed(() => sites.value.find((s) => s.worksiteId === selectedId.value) ?? null)
const loaded = ref(false)
const loading = ref(false)
const loadError = ref('')

const rateInput = ref<string | number>('')
const reason = ref('')
const saving = ref(false)
const formError = ref('')

const columns: Column[] = [
  { key: 'worksiteName', label: '현장', strong: true },
  { key: 'monthText', label: '급여월' },
  { key: 'rateText', label: '기본 시급' },
]
const rows = computed(() =>
  sites.value.map((s) => ({
    id: s.worksiteId,
    worksiteName: s.worksiteName,
    monthText: monthLabel(month.value),
    rateText: s.current ? won(s.current.hourlyRateWon) : '미설정',
  })),
)

function resetForm() {
  rateInput.value = selected.value?.current ? String(selected.value.current.hourlyRateWon) : ''
  reason.value = ''
  formError.value = ''
}

/** 조회 순번 — 기관·달을 빨리 바꿔도 마지막 조회만 반영한다 */
let sequence = 0
/** `keepInputs` 면 입력을 그대로 둔다(다른 사람이 먼저 바꿔 다시 읽을 때) */
async function load(keepInputs = false) {
  if (!institutionId.value) return
  const current = ++sequence
  loading.value = true
  try {
    const res = await api.rates(institutionId.value, payrollMonth(month.value))
    if (current !== sequence) return
    sites.value = res
    loaded.value = true
    loadError.value = ''
    const before = selectedId.value
    if (wantedSite && res.some((s) => s.worksiteId === wantedSite)) selectedId.value = wantedSite
    else if (!res.some((s) => s.worksiteId === before)) selectedId.value = res[0]?.worksiteId ?? ''
    wantedSite = ''
    if (!keepInputs && selectedId.value === before) resetForm()
  } catch (e) {
    if (current !== sequence) return
    loadError.value = hrFail('rates.load', e, '현장별 시급을 불러오지 못했습니다.')
  } finally {
    if (current === sequence) loading.value = false
  }
}

watch([institutionId, month], () => {
  sites.value = []
  loaded.value = false
  selectedId.value = ''
  load()
})
watch(selectedId, resetForm)

async function save() {
  const site = selected.value
  if (!site || saving.value || loading.value) return
  const won10 = parseRateWon(rateInput.value)
  const text = reason.value.trim()
  if (won10 === null) {
    formError.value = `기본 시급은 1원 이상 ${RATE_MAX.toLocaleString('ko-KR')}원 이하의 정수로 입력해 주세요.`
    return
  }
  if (!text || text.length > REASON_MAX) {
    formError.value = `설정·변경 사유를 1자 이상 ${REASON_MAX}자 이내로 입력해 주세요.`
    return
  }
  saving.value = true
  formError.value = ''
  try {
    await api.setRate({
      worksiteId: site.worksiteId,
      payrollMonth: payrollMonth(month.value),
      expectedRateId: site.current?.id ?? null,
      hourlyRateWon: won10,
      reason: text,
    })
    toast.add({ title: '월 시급을 저장했습니다.', color: 'success' })
    await load()
    // 저장은 됐는데 다시 읽지 못했다 — 표와 폼은 저장 전 값이다(그대로 다시 저장하면 다른 사람이 바꾼 것처럼 막힌다)
    if (loadError.value) loadError.value = `월 시급은 저장했지만 다시 읽지 못해 아래는 저장 전 값입니다. ${loadError.value}`
  } catch (e) {
    const stale = (e as any)?.data?.error === 'hr_stale_rate'
    const message = hrFail('rates.save', e, '월 시급을 저장하지 못했습니다.')
    if (isMaybeSaved(e)) {
      // 응답을 잃었다 — 저장됐는지 모른다. 최신 값을 읽어 두면 다시 저장할 때 막히지 않는다(입력은 둔다)
      await load(true)
      formError.value = '월 시급을 저장했는지 확인하지 못했습니다. 최신 값을 다시 읽으니 아래 이력 맨 위가 방금 넣은 값이면 저장된 것입니다. 아니면 다시 저장해 주세요.'
      return
    }
    if (stale) {
      await load(true)
      // 다시 읽었더니 이 현장이 목록에서 사라졌으면 폼이 없어지므로 페이지 오류 줄에 알린다
      const now = sites.value.find((s) => s.worksiteId === site.worksiteId)
      if (!now) {
        loadError.value = STALE_TEXT
        return
      }
      // 지금 값이 넣은 값과 같으면 앞서 응답을 잃은 저장이 들어갔거나 다른 사람이 같은 값을 넣은 것이다
      if (now.current?.hourlyRateWon === won10) {
        formError.value = `이미 ${won(won10)}으로 저장돼 있습니다. 아래 이력을 확인해 주세요.`
        return
      }
    }
    formError.value = stale ? STALE_TEXT : message
  } finally {
    saving.value = false
  }
}

onMounted(async () => {
  await hrAccess.load(true)
  accessReady.value = true
  institutionId.value = institutions.value[0]?.value ?? ''
})
</script>

<template>
  <div class="flex flex-col gap-6">
    <p v-if="hrAccess.failed.value && !hrAccess.access.value" role="alert" class="text-sm text-red-600">
      HR 권한을 확인하지 못했습니다. 잠시 뒤 새로고침해 주세요.
    </p>
    <EmptyState
      v-else-if="accessReady && hrAccess.access.value && institutions.length === 0"
      icon="i-lucide-banknote"
      title="급여 관리자 권한이 없습니다."
      description="급여 관리자 권한은 운영관리자가 「HR 설정」에서 줍니다."
    />

    <template v-else-if="institutionId">
      <div class="flex flex-wrap items-center gap-2" :inert="saving" :class="saving ? 'opacity-60' : ''">
        <PillSelect v-if="institutions.length > 1" v-model="institutionId" :options="institutions" />
        <PillSelect v-model="month" :options="months" />
        <AppButton variant="outline" :loading="loading" @click="load()">새로고침</AppButton>
      </div>

      <div v-if="loadError" role="alert" class="flex flex-wrap items-center gap-3 text-sm text-red-600">
        <span>{{ loadError }}</span>
        <AppButton size="sm" variant="outline" @click="load()">다시 읽기</AppButton>
      </div>
      <div v-if="loading && !loaded" class="flex justify-center py-16"><AppSpinner /></div>

      <EmptyState
        v-else-if="loaded && sites.length === 0"
        icon="i-lucide-briefcase"
        title="이 기관에 켜진 HR 근무지가 없습니다."
        description="HR 근무지는 운영관리자가 「HR 설정」에서 켭니다."
      />

      <div v-else-if="loaded" class="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <DataTable :inert="saving" :columns="columns" :rows="rows" :total="rows.length" :paginated="false" empty-text="현장이 없습니다.">
          <template #cell-worksiteName="{ row }">
            <button
              type="button"
              class="text-left font-semibold hover:text-brand-500"
              :class="row.id === selectedId ? 'text-brand-500' : ''"
              :aria-pressed="row.id === selectedId"
              @click="selectedId = row.id"
            >
              {{ row.worksiteName }}
            </button>
          </template>
        </DataTable>

        <form v-if="selected" class="flex flex-col gap-4" @submit.prevent="save">
          <h2 class="text-base font-semibold text-body">{{ selected.worksiteName }}</h2>
          <FormField label="급여월"><TextField :model-value="monthLabel(month)" readonly /></FormField>
          <FormField label="기본 시급(원)" required>
            <TextField v-model="rateInput" inputmode="numeric" />
          </FormField>
          <FormField label="설정·변경 사유" required>
            <AppTextarea v-model="reason" :rows="3" :maxlength="REASON_MAX" />
          </FormField>
          <p class="text-xs text-muted">해당 월·현장에 배정된 근로자에게 기본 적용 · 이미 확정한 급여는 자동 변경 없음</p>
          <p v-if="formError" role="alert" class="text-sm text-red-600">{{ formError }}</p>
          <div><AppButton type="submit" :loading="saving" :disabled="loading">월 시급 저장</AppButton></div>

          <div class="flex flex-col gap-2 border-t border-hairline pt-4">
            <h3 class="text-sm font-semibold text-body">{{ monthLabel(month) }} 시급 이력</h3>
            <p v-if="selected.history.length === 0" class="text-sm text-muted">아직 정한 시급이 없습니다.</p>
            <ul v-else class="flex flex-col divide-y divide-hairline text-sm">
              <li v-for="h in selected.history" :key="h.id" class="flex flex-col gap-0.5 py-2">
                <span class="font-semibold text-body tabular-nums">{{ won(h.hourlyRateWon) }}</span>
                <span class="text-body">{{ h.reason }}</span>
                <span class="text-xs text-muted">{{ fmtDateTime(h.setAt) }}</span>
              </li>
            </ul>
          </div>
        </form>
      </div>
    </template>
  </div>
</template>
