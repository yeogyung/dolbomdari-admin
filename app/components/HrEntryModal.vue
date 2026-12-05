<!-- HR 사람별 급여 검토 창 — 교육 시간·시급, 가산·공제 항목, 자체 수익을 적고 서버와 같은 식으로 금액을 미리 보인다 (/dbo/hr/payroll review_entry) -->
<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import type { HrAdjustment, HrBatch, HrEntry } from '~/types/hr'

const props = defineProps<{
  batch: HrBatch
  person: { directoryId: string; name: string } | null
  entry: HrEntry | null
  /** 화면이 서버와 같은 식으로 센 인정 시간(분) */
  minutes: number
  /** 대조가 끝나지 않은 근무 수 — 0 이 아니면 서버가 받지 않는다 */
  gaps: number
}>()
const open = defineModel<boolean>('open', { default: false })
/** saved: 저장됨 · refresh: 저장은 실패했지만 화면을 다시 읽어야 한다(서버만 아는 낡음·금액 어긋남) */
const emit = defineEmits<{ saved: []; refresh: [] }>()

const api = useHrApi()
const toast = useToast()

const form = ref({ educationMinutes: 0 as number | null, educationRate: 0 as number | null, adjustments: [] as HrAdjustment[], earnedRevenueWon: 0 as number | null })
const error = ref('')
const saving = ref(false)

watch(open, (v) => {
  if (!v) return
  const e = props.entry
  form.value = {
    educationMinutes: e?.education_minutes ?? 0,
    educationRate: e?.education_hourly_rate_won ?? 0,
    adjustments: (e?.adjustments ?? []).map((a) => ({ ...a })),
    earnedRevenueWon: e?.earned_revenue_won ?? 0,
  }
  error.value = ''
})

const toInt = (v: unknown): number | null => (v === '' || v === null || v === undefined ? null : Number(v))
const normalized = computed(() => ({
  educationMinutes: toInt(form.value.educationMinutes),
  educationRate: toInt(form.value.educationRate),
  adjustments: form.value.adjustments.map((a) => ({ ...a, amountWon: toInt(a.amountWon) as number })),
  earnedRevenueWon: toInt(form.value.earnedRevenueWon),
}))
const preview = computed(() =>
  payPreview({
    minutes: props.minutes,
    hourlyRate: props.batch.hourly_rate_won,
    educationMinutes: normalized.value.educationMinutes ?? 0,
    educationRate: normalized.value.educationRate ?? 0,
    adjustments: normalized.value.adjustments,
  }),
)
const subsidy = computed(() => preview.value.gross - (normalized.value.earnedRevenueWon ?? 0))

function addAdjustment(kind: HrAdjustment['kind']) {
  form.value.adjustments.push({ kind, label: '', amountWon: 0 })
}

async function save() {
  if (!props.person || saving.value) return
  const f = normalized.value
  error.value = props.gaps > 0 ? `대조가 끝나지 않은 근무가 ${props.gaps}건 있어 저장할 수 없습니다. 출결 대조 탭에서 먼저 대조해 주세요.` : (entryFormError(f, preview.value) ?? '')
  if (error.value) return
  saving.value = true
  try {
    await api.reviewEntry({
      batchId: props.batch.id,
      directoryId: props.person.directoryId,
      educationMinutes: f.educationMinutes!,
      educationHourlyRateWon: f.educationRate!,
      adjustments: f.adjustments.map((a) => ({ kind: a.kind, label: a.label.trim(), amountWon: a.amountWon })),
      subsidyWon: subsidy.value,
      earnedRevenueWon: f.earnedRevenueWon!,
    })
    toast.add({ title: `${props.person.name} 급여를 검토했습니다.`, color: 'success' })
    open.value = false
    emit('saved')
  } catch (e: any) {
    const code: string | undefined = e?.data?.error
    // hr_invalid_data 는 서버가 이름 붙이지 않은 입력·제약 오류 모두다. 가장 흔한 것은 「총액 = 보조금 + 자체 수익」 검사(화면 계산과
    // 서버 계산이 어긋남)지만 그것만이라고 단정하지 않는다
    error.value =
      code === 'hr_invalid_data'
        ? '서버가 이 검토를 받지 않았습니다(hr_invalid_data). 화면이 계산한 금액이 서버와 어긋날 때 흔히 납니다. 화면을 새로 읽었으니 다시 저장해 보고, 계속되면 개발 담당에게 알려 주세요.'
        : hrErrorMessage(e)
    console.error('[hr] payroll.reviewEntry', e)
    // 서버만 아는 낡음(출결 상태만 바뀜)이나 금액 어긋남은 다시 읽어야 화면이 따라간다
    if (code === 'hr_invalid_data' || code === 'hr_unreviewed_attendance') emit('refresh')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <AppModal v-model:open="open" :title="person ? `${person.name} 급여 검토` : '급여 검토'" width="max-w-2xl" :before-close="() => !saving">
    <div class="space-y-4">
      <p v-if="error" role="alert" class="text-sm text-red-600">{{ error }}</p>
      <p v-else-if="gaps > 0" class="text-sm font-medium text-accent">대조가 끝나지 않은 근무가 {{ gaps }}건 있습니다. 대조를 마쳐야 저장할 수 있습니다.</p>

      <div class="rounded-lg border border-hairline bg-surface-soft px-4 py-3 text-sm text-body tabular-nums">
        인정 시간 {{ minutesText(minutes) }} × 시급 {{ won(batch.hourly_rate_won) }} = 기본급 <span class="font-semibold text-ink">{{ won(preview.base) }}</span>
        <span class="block text-xs text-muted">
          {{ batch.rounding_scope === 'daily' ? '날마다 30분 단위로 버린 뒤 더했습니다.' : '한 달 합계를 30분 단위로 버렸습니다.' }}
        </span>
      </div>

      <div class="grid grid-cols-2 gap-3">
        <FormField label="교육 시간(분)"><TextField v-model="form.educationMinutes" type="number" /></FormField>
        <FormField label="교육 시급(원)" hint="교육 시간이 있으면 필수"><TextField v-model="form.educationRate" type="number" /></FormField>
      </div>

      <div>
        <div class="flex items-center justify-between">
          <p class="text-sm font-medium text-ink">가산·공제 항목</p>
          <span class="flex gap-2">
            <AppButton size="sm" variant="ghost" icon="i-lucide-plus" @click="addAdjustment('addition')">가산</AppButton>
            <AppButton size="sm" variant="ghost" color="down" icon="i-lucide-minus" @click="addAdjustment('deduction')">공제</AppButton>
          </span>
        </div>
        <ul class="mt-2 space-y-2">
          <li v-for="(a, i) in form.adjustments" :key="i" class="flex items-center gap-2">
            <StatusBadge :tone="a.kind === 'addition' ? 'blue' : 'red'">{{ a.kind === 'addition' ? '가산' : '공제' }}</StatusBadge>
            <div class="flex-1"><TextField v-model="a.label" placeholder="항목 이름 (예: 교통비)" /></div>
            <div class="w-36"><TextField v-model="a.amountWon" type="number" /></div>
            <IconButton icon="i-lucide-x" label="항목 빼기" @click="form.adjustments.splice(i, 1)" />
          </li>
          <li v-if="form.adjustments.length === 0" class="text-sm text-muted">항목이 없습니다.</li>
        </ul>
      </div>

      <FormField label="자체 수익(원)" hint="사업단 수익으로 주는 몫. 나머지는 보조금으로 잡힙니다. 공공형은 0">
        <TextField v-model="form.earnedRevenueWon" type="number" />
      </FormField>

      <dl class="grid grid-cols-2 gap-x-6 gap-y-1 rounded-lg border border-hairline px-4 py-3 text-sm tabular-nums">
        <dt class="text-muted">기본급</dt><dd class="text-right">{{ won(preview.base) }}</dd>
        <dt class="text-muted">교육비</dt><dd class="text-right">{{ won(preview.education) }}</dd>
        <dt class="text-muted">가산</dt><dd class="text-right">{{ won(preview.additions) }}</dd>
        <dt class="font-medium text-ink">총액</dt><dd class="text-right font-medium text-ink">{{ won(preview.gross) }}</dd>
        <dt class="text-muted">공제</dt><dd class="text-right">−{{ won(preview.deductions) }}</dd>
        <dt class="font-semibold text-ink">실지급</dt><dd class="text-right font-semibold text-ink">{{ won(preview.net) }}</dd>
        <dt class="text-muted">보조금 / 자체 수익</dt><dd class="text-right">{{ won(subsidy) }} / {{ won(normalized.earnedRevenueWon ?? 0) }}</dd>
      </dl>
    </div>
    <template #footer>
      <AppButton variant="outline" color="neutral" size="sm" :disabled="saving" @click="open = false">닫기</AppButton>
      <AppButton size="sm" :loading="saving" :disabled="gaps > 0" @click="save">검토 저장</AppButton>
    </template>
  </AppModal>
</template>
