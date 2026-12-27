<!--
  출결 바로 고치기 창 — 「인정시간」(찍힌 시각은 두고 30분 단위로 조정)과 「출퇴근 시각」(실제 출결 기록을 고침)을 나눠 따로 저장한다. 시프티 「출퇴근기록 수정」(칸 누르면 그 사람·날짜가 채워진 창)과 샤플 「상세 기록」(창 안에서 ‹ › 로 날짜 넘기기)을
  참고했다. 저장은 페이지가 한다(이 부품은 입력만). ←/→ 로 이전·다음 확인 필요, Esc 로 닫기.
-->
<script setup lang="ts">
import { adjustBase, canAdjustLine, canConfirmAsIs, hmText, isEarly, isLate, ISSUE_LABELS, problemsOf, signed, toMin, WEEKDAY_KO, weekdayOf, type DayLine, type EditForm } from './calc'

const props = defineProps<{
  name: string
  /** 반 이름(반이 둘인 근무지만) */
  teamName?: string
  line: DayLine
  /** 하루 무급 휴게(분) — 예정 근무시간에서 뺀 값 */
  breakMinutes: number
  /** 출결 확인 화면(출퇴근 기록의 탭) */
  reviewLink: { path: string; query: Record<string, string> }
  saving: boolean
  error: string
  queuePos: { index: number; total: number } | null
}>()
const form = defineModel<EditForm>({ required: true })
const tab = defineModel<'minutes' | 'times'>('tab', { required: true })
const adjust = defineModel<{ delta: number; reason: string }>('adjust', { required: true })
const emit = defineEmits<{ close: []; save: [next: boolean]; saveAdjust: [next: boolean]; step: [dir: 1 | -1]; offday: [] }>()
/** 기록이 하나도 없는 날만 「근무 아님」으로 뺄 수 있다(기록이 있으면 출결을 고쳐야 한다) */
const canOffDay = computed(() => props.line.kind === 'unknown' && props.line.issues.includes('no_record'))

const dateText = computed(() => {
  const d = props.line.date
  return `${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일 (${WEEKDAY_KO[weekdayOf(d)]})`
})
const teamText = computed(() => props.teamName ?? '')
const working = computed(() => form.value.status === 'present' || form.value.status === 'late')
const issues = computed(() => problemsOf(props.line))
/** 찍힌 기록 옆에 붙일 까닭 — 얼마나 늦게 오고 일찍 갔는지, 그 밖의 문제 */
const problemText = computed(() => {
  const l = props.line
  const parts: string[] = []
  if (isLate(l)) parts.push(`${l.lateBy}분 늦게 출근`)
  if (isEarly(l)) parts.push(`${l.earlyBy}분 일찍 퇴근`)
  for (const i of issues.value) if (!['early_leave', 'no_record', 'missing_checkin', 'missing_checkout'].includes(i)) parts.push(ISSUE_LABELS[i])
  return parts.join(' · ')
})

const adjustable = computed(() => canAdjustLine(props.line))
const base = computed(() => adjustBase(props.line) ?? 0)
/** 예정 근무시간(휴게 빼기 전) */
const planSpan = computed(() => Math.max(0, toMin(props.line.planEnd) - toMin(props.line.planStart)))
/** 이미 조정·보완한 날이면 지금 인정시간에서 시작한다 */
const alreadyReviewed = computed(() => props.line.hrState === 'reviewed')
const after = computed(() => base.value + adjust.value.delta)
const step = (d: number) => {
  if (base.value + adjust.value.delta + d > 0) adjust.value = { ...adjust.value, delta: adjust.value.delta + d }
}
const onSave = (next: boolean) => (tab.value === 'minutes' ? emit('saveAdjust', next) : emit('save', next))
const canSave = computed(() => tab.value === 'times' || adjustable.value)

const STATUS = [
  { v: 'present', label: '출근' },
  { v: 'late', label: '지각·조퇴' },
  { v: 'absent', label: '결석' },
  { v: 'excused', label: '인정 결석' },
] as const

function setStatus(v: EditForm['status']) {
  form.value = { ...form.value, status: v, ...(v === 'absent' || v === 'excused' ? { start: '', end: '' } : {}) }
}
function fillPlanned() {
  form.value = { ...form.value, status: 'present', start: props.line.planStart, end: props.line.planEnd }
}

function onKey(e: KeyboardEvent) {
  const typing = (e.target as HTMLElement)?.tagName === 'INPUT'
  if (e.key === 'Escape') emit('close')
  else if (!typing && e.key === 'ArrowLeft' && props.queuePos) emit('step', -1)
  else if (!typing && e.key === 'ArrowRight' && props.queuePos) emit('step', 1)
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 print:hidden" @click.self="emit('close')">
    <section class="w-[480px] max-w-full overflow-hidden rounded-lg bg-white text-[15px] shadow-xl" role="dialog" aria-modal="true" :aria-label="`${name} ${dateText} 출결 고치기`">
      <header class="flex items-start justify-between gap-3 px-6 pt-5">
        <div>
          <h2 class="text-xl font-bold text-slate-900">{{ name }}</h2>
          <p class="text-slate-600">{{ dateText }} · {{ teamText }} {{ line.planStart }}–{{ line.planEnd }}</p>
        </div>
        <div class="flex items-center gap-1">
          <template v-if="queuePos">
            <button type="button" class="grid size-8 place-items-center rounded-md border border-slate-300 text-slate-600 hover:bg-slate-50" title="이전 (←)" @click="emit('step', -1)">‹</button>
            <span class="min-w-14 text-center text-sm tabular-nums text-slate-500">{{ queuePos.index + 1 }} / {{ queuePos.total }}</span>
            <button type="button" class="grid size-8 place-items-center rounded-md border border-slate-300 text-slate-600 hover:bg-slate-50" title="다음 (→)" @click="emit('step', 1)">›</button>
          </template>
          <button type="button" class="ml-1 grid size-8 place-items-center text-lg text-slate-400 hover:text-slate-900" title="닫기 (Esc)" @click="emit('close')">✕</button>
        </div>
      </header>

      <div class="mx-6 mt-4 border-y border-slate-200 py-3">
        <div class="flex justify-between gap-3">
          <span class="text-slate-500">찍힌 기록</span>
          <span class="tabular-nums" :class="issues.length ? 'font-semibold text-rose-700' : 'text-slate-900'">
            <template v-if="line.rawIn || line.rawOut">{{ line.rawIn ?? '출근 없음' }} ~ {{ line.rawOut ?? '퇴근 없음' }}</template>
            <template v-else-if="line.kind === 'absent'">결석</template>
            <template v-else-if="line.kind === 'excused'">인정 결석</template>
            <template v-else>찍힌 기록 없음</template>
            <template v-if="problemText"> · {{ problemText }}</template>
          </span>
        </div>
        <div v-if="line.memo" class="mt-1 flex justify-between gap-3"><span class="text-slate-500">메모</span><span class="text-right text-slate-900">{{ line.memo }}</span></div>
      </div>

      <nav class="mx-6 mt-4 flex gap-5 border-b border-slate-200" role="tablist">
        <button
          v-for="x in ([['minutes', '인정시간'], ['times', '출퇴근 시각']] as const)"
          :key="x[0]"
          type="button"
          role="tab"
          :aria-selected="tab === x[0]"
          class="pb-2.5"
          :class="tab === x[0] ? 'te-on font-semibold text-slate-900' : 'text-slate-500 hover:text-slate-900'"
          @click="tab = x[0]"
        >
          {{ x[1] }}
        </button>
      </nav>

      <div v-if="tab === 'minutes'" class="px-6 pt-4">
        <template v-if="!adjustable">
          <p class="text-slate-700">
            {{ line.rawIn && line.rawOut ? '이 기록은 여기서 조정할 수 없습니다. 출퇴근 시각을 확인하거나 「출결 확인」에서 검토해 주세요.' : '출근과 퇴근이 모두 기록되어야 조정할 수 있습니다. 「출퇴근 시각」에서 먼저 채워 주세요.' }}
          </p>
          <NuxtLink v-if="line.rawIn && line.rawOut" :to="reviewLink" class="mt-2 inline-block text-blue-700 hover:underline">출결 확인 열기</NuxtLink>
        </template>
        <template v-else>
          <dl class="space-y-2 tabular-nums">
            <div v-if="alreadyReviewed || line.plannedMinutes === null" class="flex justify-between gap-3"><dt class="text-slate-600">지금 인정시간</dt><dd class="text-slate-900">{{ hmText(base) }}</dd></div>
            <template v-else>
              <div class="flex justify-between gap-3"><dt class="text-slate-600">예정 근무시간</dt><dd class="text-slate-900">{{ hmText(planSpan) }}</dd></div>
              <div class="flex justify-between gap-3"><dt class="text-slate-600">무급 휴게</dt><dd class="text-slate-900">{{ hmText(breakMinutes) }}</dd></div>
            </template>
            <div class="flex items-center justify-between gap-3">
              <dt class="text-slate-600">조정</dt>
              <dd class="flex items-center gap-2">
                <button type="button" class="h-10 rounded-md border border-slate-300 px-4 text-slate-900 hover:bg-slate-50 disabled:opacity-40" :disabled="saving || after - 30 <= 0" @click="step(-30)">−30분</button>
                <span class="min-w-16 text-center font-semibold" :class="adjust.delta ? 'text-blue-700' : 'text-slate-400'" aria-live="polite">{{ adjust.delta ? `${signed(adjust.delta)}분` : '없음' }}</span>
                <button type="button" class="h-10 rounded-md border border-slate-300 px-4 text-slate-900 hover:bg-slate-50 disabled:opacity-40" :disabled="saving" @click="step(30)">+30분</button>
              </dd>
            </div>
          </dl>
          <div class="mt-3 flex items-baseline justify-between gap-3 border-t border-slate-200 pt-3">
            <span class="font-semibold text-slate-900">출근부와 급여에 들어갈 시간</span>
            <span class="text-xl font-bold tabular-nums text-slate-900">{{ hmText(after) }}</span>
          </div>
          <label class="mt-4 flex flex-col gap-1 text-sm text-slate-600">{{ canConfirmAsIs(line) ? '확인한 내용 (필수)' : '조정한 이유 (필수)' }}
            <input v-model="adjust.reason" maxlength="1000" class="h-10 rounded-md border border-slate-300 px-3 text-base text-slate-900" />
          </label>
          <p v-if="canConfirmAsIs(line)" class="mt-2 text-sm text-slate-500">조정 없이 저장하면 위 시간 그대로 인정합니다.</p>
          <p class="mt-2 text-sm text-slate-500">찍힌 출퇴근 시각은 바뀌지 않습니다. 조정 내역에 이름과 이유가 남습니다.</p>
        </template>
        <p v-if="error" class="mt-3 text-rose-700" role="alert">{{ error }}</p>
      </div>

      <div v-else class="px-6 pt-5">
        <p v-if="line.review" class="mb-3 text-sm text-slate-600">인정시간을 확인해 둔 날입니다. 시각을 고치면 인정시간을 다시 확인해야 합니다.</p>
        <div class="mb-2 flex items-center justify-between">
          <p class="text-sm text-slate-600">이 날은</p>
          <button v-if="canOffDay" type="button" class="text-sm text-blue-700 hover:underline" title="출결 기록은 그대로 두고 출근부에서만 뺍니다" :disabled="saving" @click="emit('offday')">원래 쉬는 날이에요</button>
        </div>
        <div class="grid grid-cols-4 gap-1.5">
          <button
            v-for="s in STATUS"
            :key="s.v"
            type="button"
            class="rounded-md border px-2 py-2 font-medium"
            :class="form.status === s.v ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 text-slate-700 hover:bg-slate-50'"
            @click="setStatus(s.v)"
          >
            {{ s.label }}
          </button>
        </div>

        <div class="mt-4 flex items-end gap-2" :class="working ? '' : 'pointer-events-none opacity-40'">
          <label class="flex flex-1 flex-col gap-1 text-sm text-slate-600">출근
            <input v-model="form.start" type="time" class="h-10 rounded-md border border-slate-300 px-3 text-base text-slate-900 tabular-nums" />
          </label>
          <label class="flex flex-1 flex-col gap-1 text-sm text-slate-600">퇴근
            <input v-model="form.end" type="time" class="h-10 rounded-md border border-slate-300 px-3 text-base text-slate-900 tabular-nums" />
          </label>
          <button type="button" class="h-10 whitespace-nowrap rounded-md border border-slate-300 px-3 text-slate-700 hover:bg-slate-50" @click="fillPlanned">예정 시간 넣기</button>
        </div>

        <label class="mt-4 flex flex-col gap-1 text-sm text-slate-600">고친 이유 {{ working && !line.memo ? '(필수)' : '(안 써도 됩니다)' }}
          <input v-model="form.memo" class="h-10 rounded-md border border-slate-300 px-3 text-slate-900" />
        </label>
        <p v-if="error" class="mt-3 text-rose-700">{{ error }}</p>
      </div>

      <footer class="mt-6 flex justify-end gap-2 px-6 pb-5">
        <button type="button" class="h-10 rounded-md border border-slate-300 bg-white px-4 font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50" :disabled="saving || !canSave" @click="onSave(false)">{{ queuePos ? '저장만' : '저장' }}</button>
        <button v-if="queuePos" type="button" class="h-10 rounded-md bg-blue-600 px-5 font-semibold text-white hover:bg-blue-700 disabled:opacity-50" :disabled="saving || !canSave" @click="onSave(true)">저장하고 다음</button>
      </footer>
    </section>
  </div>
</template>

<style>
.te-on { box-shadow: inset 0 -2px 0 #0f172a; }
</style>
