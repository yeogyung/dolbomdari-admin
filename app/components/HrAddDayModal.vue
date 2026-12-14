<!-- HR 누락 근무일 추가 창 — 예정에 없던 날 일한 근무를 실제 시각과 근거로 넣는다 (/dbo/hr/attendance/add-day) -->
<script setup lang="ts">
import { ref, watch, computed } from 'vue'
import type { HrPerson } from '~/types/hr'
import { isMaybeSaved } from '~/utils/managerKnowledge'

const props = defineProps<{
  worksiteId: string
  /** 정해져 있으면 그 사람, 없으면 `roster` 에서 고른다 */
  directoryId?: string | null
  /** 'YYYY-MM' 또는 'YYYY-MM-01' */
  month: string
  personName?: string
  roster?: HrPerson[]
}>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ saved: [] }>()

const api = useHrApi()
const toast = useToast()

const today = todaySeoul()
const first = computed(() => payrollMonth(props.month))
const last = computed(() => {
  const end = monthEnd(props.month)
  const yesterday = new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10)
  return end < yesterday ? end : yesterday
})

const picked = ref<string | null>(null)
const form = ref({ workDate: '', actualStart: '', actualEnd: '', breakMinutes: 0 as number | null, reason: '', evidenceRef: '' })
const error = ref('')
const saving = ref(false)

watch(open, (v) => {
  if (!v) return
  picked.value = props.directoryId ?? null
  form.value = { workDate: '', actualStart: '', actualEnd: '', breakMinutes: 0, reason: '', evidenceRef: '' }
  error.value = ''
})

const toInt = (v: unknown): number | null => (v === '' || v === null || v === undefined ? null : Number(v))
const minutes = computed(() => reviewMinutes({ ...form.value, breakMinutes: toInt(form.value.breakMinutes) }))
const name = computed(() => props.personName ?? props.roster?.find((p) => p.id === picked.value)?.name ?? '')

async function submit() {
  if (saving.value) return
  const f = form.value
  const reason = f.reason.trim()
  const evidenceRef = f.evidenceRef.trim()
  const breakMinutes = toInt(f.breakMinutes)
  if (!picked.value) error.value = '대상을 고르세요.'
  else if (!f.workDate || f.workDate < first.value || f.workDate > last.value) {
    error.value = '날짜는 오늘 이전이면서 이 급여월 안이어야 합니다.'
  } else if (minutes.value === null) {
    error.value = '실제 시작·종료 시각(종료가 시작보다 뒤)과 휴게 시간(분, 근무 시간보다 짧게)을 확인해 주세요.'
  } else if (!reason || reason.length > REVIEW_REASON_MAX) error.value = `추가 사유를 ${REVIEW_REASON_MAX}자 안으로 적어 주세요.`
  else if (!evidenceRef || evidenceRef.length > REVIEW_EVIDENCE_MAX) {
    error.value = `확인 근거(출근부 등)를 ${REVIEW_EVIDENCE_MAX}자 안으로 적어 주세요.`
  } else error.value = ''
  if (error.value || !picked.value) return
  saving.value = true
  try {
    await api.addMissingDay({
      worksiteId: props.worksiteId,
      directoryId: picked.value,
      workDate: f.workDate,
      actualStart: f.actualStart,
      actualEnd: f.actualEnd,
      breakMinutes: breakMinutes!,
      reason,
      evidenceRef,
    })
    toast.add({ title: `${name.value} ${dayLabel(f.workDate)} 근무를 추가했습니다.`, color: 'success' })
    open.value = false
    emit('saved')
  } catch (e) {
    const message = hrFail('attendance.addDay', e, '근무일을 추가하지 못했습니다.')
    if (isMaybeSaved(e)) {
      // 들어갔는지 모른다. 누락일 추가는 다시 보내면 hr_day_exists 라 창을 닫아 그대로 다시 보내지 않게 하고 표에서 확인하게 한다
      toast.add({
        title: `${name.value} ${dayLabel(f.workDate)} 근무를 추가했는지 확인하지 못했습니다.`,
        description: '표를 다시 읽으니 그 날짜에 근무가 생겼는지 확인해 주세요. 없으면 다시 추가해 주세요.',
        color: 'warning',
      })
      open.value = false
    } else {
      error.value = message
    }
    emit('saved')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <AppModal v-model:open="open" title="누락 근무일 추가" width="max-w-lg" :before-close="() => !saving">
    <div class="space-y-3">
      <p class="text-sm text-body">예정에 없던 날 일한 근무입니다. 그 날 다른 근무가 이미 있으면 추가할 수 없습니다.</p>
      <p v-if="error" role="alert" class="text-sm text-red-600">{{ error }}</p>
      <FormField v-if="personName" label="대상"><TextField :model-value="personName" readonly /></FormField>
      <FormField v-else label="대상" required>
        <!-- 동명이인을 가르려고 전화번호 뒤 4자리를 붙인다 — 넣은 시각이 그 사람 급여에 바로 들어간다(HR QA 2026-12-14 52행과 같은 문제) -->
        <SelectField
          v-model="picked"
          :options="(roster ?? []).map((p) => ({ label: withPhoneTail(p.name, p.phoneTail), value: p.id }))"
          placeholder="대상 고르기"
        />
      </FormField>
      <FormField label="근무일" required hint="오늘 이전이면서 이 급여월 안">
        <DateField v-model="form.workDate" :min="first" :max="last" />
      </FormField>
      <div class="grid grid-cols-3 gap-3">
        <FormField label="실제 시작" required><DateField v-model="form.actualStart" type="time" /></FormField>
        <FormField label="실제 종료" required><DateField v-model="form.actualEnd" type="time" /></FormField>
        <FormField label="휴게(분)" required><TextField v-model="form.breakMinutes" type="number" /></FormField>
      </div>
      <FormField label="추가 사유" required><AppTextarea v-model="form.reason" :rows="2" :maxlength="REVIEW_REASON_MAX" /></FormField>
      <FormField label="확인 근거" required hint="종이 출근부 쪽수나 보관 위치"><TextField v-model="form.evidenceRef" /></FormField>
      <p class="text-sm font-medium text-ink tabular-nums" aria-live="polite">확인 시간 {{ minutes === null ? '—' : `${minutes}분` }}</p>
    </div>
    <template #footer>
      <AppButton variant="outline" color="neutral" size="sm" :disabled="saving" @click="open = false">닫기</AppButton>
      <AppButton size="sm" :loading="saving" @click="submit">근무일 추가</AppButton>
    </template>
  </AppModal>
</template>
