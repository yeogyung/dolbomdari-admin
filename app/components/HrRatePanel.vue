<!-- HR 현장별 월 시급 영역 — 근무지·수요처 목록에서 고른 현장 하나의 급여월 기본 시급을 사유와 함께 정하고 이력을 본다 (/dbo/hr/query:rates, /dbo/hr/pay:set_rate) -->
<script setup lang="ts">
import { ref, watch, onMounted } from 'vue'
import type { HrRateSite } from '~/types/hr'
import { isMaybeSaved } from '~/utils/managerKnowledge'

const props = defineProps<{ worksiteId: string; institutionId: string }>()
/** 급여월(`YYYY-MM`) — 쓰는 화면이 주소(`rateMonth`)에 둔다. 고를 수 있는 달이어야 한다(`monthFromQuery`) */
const month = defineModel<string>('month', { required: true })
/** 저장 중인지 — 쓰는 화면이 그동안 창을 닫지 못하게 한다. 닫히면 저장 실패를 알릴 곳이 없다 */
const busy = defineModel<boolean>('busy', { default: false })

const RATE_MAX = 10_000_000
const REASON_MAX = 1000
const STALE_TEXT = '다른 사람이 먼저 바꿨습니다. 최신 값을 확인한 뒤 다시 저장해 주세요.'

const api = useHrApi()
const toast = useToast()
const months = hrMonths(todaySeoul())

/** 이 현장의 그 달 시급과 이력. 기관 목록에 없으면 null(꺼졌거나 HR 근무지가 아님) */
const site = ref<HrRateSite | null>(null)
const loaded = ref(false)
const loading = ref(false)
const loadError = ref('')

const rateInput = ref<string | number>('')
const reason = ref('')
const saving = ref(false)
const formError = ref('')
watch(saving, (v) => {
  busy.value = v
})

function resetForm() {
  rateInput.value = site.value?.current ? String(site.value.current.hourlyRateWon) : ''
  reason.value = ''
  formError.value = ''
}

/** 조회 순번 — 달을 빨리 바꿔도 마지막 조회만 반영한다 */
let sequence = 0
/** `keepInputs` 면 입력을 그대로 둔다(다른 사람이 먼저 바꿔 다시 읽을 때). `rates` 는 기관 단위라 받아서 이 현장만 고른다 */
async function load(keepInputs = false) {
  const current = ++sequence
  loading.value = true
  try {
    const res = await api.rates(props.institutionId, payrollMonth(month.value))
    if (current !== sequence) return
    site.value = res.find((s) => s.worksiteId === props.worksiteId) ?? null
    loaded.value = true
    loadError.value = ''
    if (!keepInputs) resetForm()
  } catch (e) {
    if (current !== sequence) return
    loadError.value = hrFail('rates.load', e, '월 시급을 불러오지 못했습니다.')
  } finally {
    if (current === sequence) loading.value = false
  }
}

watch(month, () => {
  site.value = null
  loaded.value = false
  load()
})

async function save() {
  const target = site.value
  if (!target || saving.value || loading.value) return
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
      worksiteId: target.worksiteId,
      payrollMonth: payrollMonth(month.value),
      expectedRateId: target.current?.id ?? null,
      hourlyRateWon: won10,
      reason: text,
    })
    toast.add({ title: '월 시급을 저장했습니다.', color: 'success' })
    await load()
    // 저장은 됐는데 다시 읽지 못했다 — 폼은 저장 전 값이다(그대로 다시 저장하면 다른 사람이 바꾼 것처럼 막힌다)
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
      // 다시 읽었더니 이 현장이 기관 목록에서 사라졌으면 폼이 없어지므로 위 오류 줄에 알린다
      const now = site.value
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

onMounted(() => load())
</script>

<template>
  <div class="flex flex-col gap-4" :inert="saving" :class="saving ? 'opacity-60' : ''">
    <div class="flex flex-wrap items-end gap-2">
      <FormField label="급여월" required class="w-48">
        <SelectField v-model="month" :options="months" />
      </FormField>
      <AppButton variant="outline" :loading="loading" @click="load()">새로고침</AppButton>
    </div>

    <div v-if="loadError" role="alert" class="flex flex-wrap items-center gap-3 text-sm text-red-600">
      <span>{{ loadError }}</span>
      <AppButton size="sm" variant="outline" @click="load()">다시 읽기</AppButton>
    </div>
    <div v-if="loading && !loaded" class="flex justify-center py-10"><AppSpinner /></div>

    <EmptyState
      v-else-if="loaded && !site"
      icon="i-lucide-briefcase"
      title="이 근무지는 켜진 HR 근무지가 아닙니다."
      description="HR 근무지는 운영관리자가 「HR 설정」에서 켭니다."
    />

    <form v-else-if="site" class="flex flex-col gap-4" @submit.prevent="save">
      <p class="text-sm text-body">
        {{ monthLabel(month) }} 현재 기본 시급
        <span class="font-semibold text-ink tabular-nums">{{ site.current ? won(site.current.hourlyRateWon) : '미설정' }}</span>
      </p>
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
        <p v-if="site.history.length === 0" class="text-sm text-muted">아직 정한 시급이 없습니다.</p>
        <ul v-else class="flex flex-col divide-y divide-hairline text-sm">
          <li v-for="h in site.history" :key="h.id" class="flex flex-col gap-0.5 py-2">
            <span class="font-semibold text-body tabular-nums">{{ won(h.hourlyRateWon) }}</span>
            <span class="text-body">{{ h.reason }}</span>
            <span class="text-xs text-muted">{{ fmtDateTime(h.setAt) }}</span>
          </li>
        </ul>
      </div>
    </form>
  </div>
</template>
