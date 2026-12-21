<!--
  출결 바로 고치기 창 — 시프티 「출퇴근기록 수정」(칸 누르면 그 사람·날짜가 채워진 창)과 샤플 「상세 기록」(창 안에서 ‹ › 로 날짜 넘기기)을
  참고했다. 저장은 페이지가 한다(이 부품은 입력만). ←/→ 로 이전·다음 확인 필요, Esc 로 닫기.
-->
<script setup lang="ts">
import { ISSUE_LABELS, WEEKDAY_KO, weekdayOf, type DayLine, type EditForm } from './calc'

const props = defineProps<{
  name: string
  line: DayLine
  plannedStart: string | null
  plannedEnd: string | null
  saving: boolean
  error: string
  queuePos: { index: number; total: number } | null
}>()
const form = defineModel<EditForm>({ required: true })
const emit = defineEmits<{ close: []; save: [next: boolean]; step: [dir: 1 | -1]; offday: [] }>()
/** 기록이 하나도 없는 날만 「근무 아님」으로 뺄 수 있다(기록이 있으면 출결을 고쳐야 한다) */
const canOffDay = computed(() => props.line.kind === 'unknown' && props.line.issues.includes('no_record'))

const dateText = computed(() => {
  const d = props.line.date
  return `${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일 (${WEEKDAY_KO[weekdayOf(d)]})`
})
const teamText = computed(() => (props.line.team === 'am' ? '오전반' : props.line.team === 'pm' ? '오후반' : ''))
const working = computed(() => form.value.status === 'present' || form.value.status === 'late')
const issues = computed(() => props.line.issues.filter((i) => i !== 'edited'))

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
  form.value = { ...form.value, status: 'present', start: props.plannedStart ?? '', end: props.plannedEnd ?? '' }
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
          <p class="text-slate-600">{{ dateText }} · {{ teamText }} {{ plannedStart ?? '' }}–{{ plannedEnd ?? '' }}</p>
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
          <span class="text-slate-500">지금 기록</span>
          <span class="tabular-nums" :class="issues.length ? 'font-semibold text-rose-700' : 'text-slate-900'">
            <template v-if="line.rawIn || line.rawOut">{{ line.rawIn ?? '출근 없음' }} ~ {{ line.rawOut ?? '퇴근 없음' }}</template>
            <template v-else-if="line.kind === 'absent'">결석</template>
            <template v-else-if="line.kind === 'excused'">인정 결석</template>
            <template v-else>찍힌 기록 없음</template>
            <template v-if="issues.includes('odd_time') || issues.includes('beyond_schedule')"> · {{ issues.map((i) => ISSUE_LABELS[i]).join(', ') }}</template>
          </span>
        </div>
        <div v-if="line.memo" class="mt-1 flex justify-between gap-3"><span class="text-slate-500">메모</span><span class="text-right text-slate-900">{{ line.memo }}</span></div>
      </div>


      <div class="px-6 pt-5">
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

        <label class="mt-4 flex flex-col gap-1 text-sm text-slate-600">고친 이유 (안 써도 됩니다)
          <input v-model="form.memo" class="h-10 rounded-md border border-slate-300 px-3 text-slate-900" />
        </label>
        <p v-if="error" class="mt-3 text-rose-700">{{ error }}</p>
      </div>

      <footer class="mt-6 flex justify-end gap-2 px-6 pb-5">
        <button type="button" class="h-10 rounded-md border border-slate-300 bg-white px-4 font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50" :disabled="saving" @click="emit('save', false)">{{ queuePos ? '저장만' : '저장' }}</button>
        <button v-if="queuePos" type="button" class="h-10 rounded-md bg-blue-600 px-5 font-semibold text-white hover:bg-blue-700 disabled:opacity-50" :disabled="saving" @click="emit('save', true)">저장하고 다음</button>
      </footer>
    </section>
  </div>
</template>
