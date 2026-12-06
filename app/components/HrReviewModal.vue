<!-- HR 출결 검토 상세 창 — 원본(예정·본인 출퇴근)을 보며 실제 시각으로 보완한다. 원본 체크 기록은 그대로 남는다 (/dbo/hr/attendance/review) -->
<script setup lang="ts">
import { ref, watch, computed } from 'vue'
import type { HrDay, HrOutcome } from '~/types/hr'
import type { ReviewForm } from '~/utils/hrAttendance'
import { isMaybeSaved } from '~/utils/managerKnowledge'

const props = defineProps<{
  day: HrDay
  personName: string
  /** 월 기본 시급. 숫자일 때만 「기본급 예시」를 보인다(급여 관리자 화면만 넘긴다) */
  rateWon?: number | null
}>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ saved: [] }>()

const api = useHrApi()
const toast = useToast()

const form = ref<ReviewForm>(reviewDefault(props.day))
const error = ref('')
const saving = ref(false)

watch(open, (v) => {
  if (!v) return
  form.value = reviewDefault(props.day)
  error.value = ''
})

const outcomeOptions = (Object.keys(HR_OUTCOME_LABELS) as HrOutcome[]).map((o) => ({ label: HR_OUTCOME_LABELS[o], value: o }))
const timed = computed(() => form.value.outcome === 'worked' || form.value.outcome === 'left_early')
/** 숫자 칸 — 비우면 null(type=number 의 v-model 은 빈칸을 '' 로 준다) */
const toInt = (v: unknown): number | null => (v === '' || v === null || v === undefined ? null : Number(v))

const minutes = computed(() =>
  timed.value ? reviewMinutes({ ...form.value, breakMinutes: toInt(form.value.breakMinutes) }) : form.value.outcome ? 0 : null,
)
const pay = computed(() => (typeof props.rateWon === 'number' && minutes.value !== null ? basePay(minutes.value, props.rateWon) : null))

function selfLine(): string {
  const s = props.day.selfRecord
  if (!s || (!s.startedAt && !s.endedAt)) return '기록 없음'
  return `${fmtClock(s.startedAt)} – ${s.endedAt ? fmtClock(s.endedAt) : '퇴근 없음'}`
}
const currentLine = computed(() => {
  const d = props.day
  if (!d.startedAt && !d.endedAt) return '기록 없음'
  return `${fmtClock(d.startedAt)} – ${d.endedAt ? fmtClock(d.endedAt) : '퇴근 없음'}`
})
const ATTENDANCE_STATUS: Record<string, string> = { present: '출근', late: '지각', absent: '결석', excused: '사유 결석' }

async function submit() {
  if (saving.value) return
  const f = { ...form.value, breakMinutes: toInt(form.value.breakMinutes) }
  error.value = reviewFormError(f) ?? ''
  if (error.value) return
  saving.value = true
  try {
    await api.reviewAttendance({
      shiftId: props.day.id,
      outcome: f.outcome!,
      actualStart: timed.value ? f.actualStart : null,
      actualEnd: timed.value ? f.actualEnd : null,
      breakMinutes: timed.value ? f.breakMinutes! : 0,
      reason: f.reason.trim(),
      evidenceRef: f.evidenceRef.trim(),
    })
    toast.add({ title: `${props.personName} ${dayLabel(props.day.workDate)} 출결을 보완했습니다.`, color: 'success' })
    open.value = false
    emit('saved')
  } catch (e) {
    const message = hrFail('attendance.review', e)
    // 응답을 잃었으면 저장됐는지 모른다. 보완은 다시 보내도 가장 나중 것이 쓰여 결과가 같으므로 창은 둔다
    error.value = isMaybeSaved(e)
      ? '보완을 저장했는지 확인하지 못했습니다. 표를 다시 읽으니 그 날짜의 확인 상태를 확인해 주세요. 바뀌지 않았으면 다시 눌러 주세요.'
      : message
    // 그사이 근무·승인이 바뀌었을 수 있다 — 표를 지금 상태로
    emit('saved')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <AppModal v-model:open="open" title="출결 검토" width="max-w-3xl" :before-close="() => !saving">
    <div class="grid gap-4 md:grid-cols-2">
      <div class="space-y-2 rounded-lg border border-hairline bg-surface-soft px-4 py-3 text-sm">
        <p class="font-semibold text-ink">{{ personName }} · {{ dayLabel(day.workDate) }}</p>
        <dl class="space-y-1 text-body tabular-nums">
          <div class="flex justify-between gap-3"><dt class="text-muted">예정</dt><dd>{{ hhmm(day.plannedStart) }} – {{ hhmm(day.plannedEnd) }}</dd></div>
          <div class="flex justify-between gap-3"><dt class="text-muted">본인 출근·퇴근</dt><dd>{{ selfLine() }}</dd></div>
          <div class="flex justify-between gap-3">
            <dt class="text-muted">현재 출결</dt>
            <dd>{{ day.status ? `${ATTENDANCE_STATUS[day.status]} · ` : '' }}{{ currentLine }}</dd>
          </div>
          <div class="flex justify-between gap-3">
            <dt class="text-muted">확인 상태</dt>
            <dd><StatusBadge :tone="hrStateTone(day.hrState)">{{ HR_STATE_LABELS[day.hrState] }}</StatusBadge></dd>
          </div>
        </dl>
        <p v-if="day.memo" class="text-xs text-body">출결 메모: {{ day.memo }}</p>
        <p class="border-t border-hairline pt-2 text-xs text-muted">원본 체크 기록 보존 — 보완해도 본인 출근·퇴근 기록은 지워지지 않고, 보완 기록이 이깁니다.</p>
      </div>

      <div class="space-y-3">
        <p v-if="error" role="alert" class="text-sm text-red-600">{{ error }}</p>
        <FormField label="결과" required>
          <SelectField v-model="form.outcome" :options="outcomeOptions" placeholder="결과 고르기" />
        </FormField>
        <!-- 창 오른쪽 절반 안이라 세 칸이면 「오전 08:58」이 잘린다. 시작·종료 한 줄, 휴게는 아랫줄 -->
        <div v-if="timed" class="grid grid-cols-2 gap-3">
          <FormField label="실제 시작" required><DateField v-model="form.actualStart" type="time" /></FormField>
          <FormField label="실제 종료" required><DateField v-model="form.actualEnd" type="time" /></FormField>
          <FormField label="휴게(분)" required><TextField v-model="form.breakMinutes" type="number" /></FormField>
        </div>
        <FormField label="보완 사유" required><AppTextarea v-model="form.reason" :rows="2" :maxlength="REVIEW_REASON_MAX" /></FormField>
        <FormField label="확인 근거" required hint="종이 출근부 쪽수나 보관 위치(예: 11월 출근부 3쪽)">
          <TextField v-model="form.evidenceRef" />
        </FormField>
        <div class="rounded-lg bg-surface-soft px-4 py-3 text-sm tabular-nums" aria-live="polite">
          <p class="font-medium text-ink">확인 시간 {{ minutes === null ? '—' : `${minutes}분` }}</p>
          <p v-if="pay !== null" class="mt-0.5 text-body">기본급 예시 {{ won(pay) }}</p>
        </div>
      </div>
    </div>
    <template #footer>
      <AppButton variant="outline" color="neutral" size="sm" :disabled="saving" @click="open = false">확인 보류</AppButton>
      <AppButton size="sm" :loading="saving" @click="submit">보완 저장</AppButton>
    </template>
  </AppModal>
</template>
