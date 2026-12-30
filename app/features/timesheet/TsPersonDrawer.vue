<!--
  한 사람 서랍 — 「기록」(날짜별 기록·수정 이력, 줄을 누르면 고치기)과 「서류」(그 사람 출근부·명세서 미리보기, 페이지가 slot 으로 채움).
  Jibble 개인 출근부(Change History) 참고.
-->
<script setup lang="ts">
import type { AttendanceChange } from '~/types/dbo'
import { describeChange } from '~/utils/attendanceState'
import { fmtStamp } from '~/utils/dbo'
import { docTimeText, hmText, isEarly, isLate, isPlanned, ISSUE_LABELS, problemsOf, signed, WEEKDAY_KO, weekdayOf, weekdaysText, type DayLine, type PersonSheet } from './calc'

const props = defineProps<{
  person: PersonSheet
  today: string
  changes: Map<string, AttendanceChange[]> | null
  changesError: string
  offDates: string[]
}>()
const emit = defineEmits<{ close: []; edit: [line: DayLine]; restore: [date: string] }>()
const tab = defineModel<'records' | 'docs'>('tab', { default: 'records' })

const open = ref<Set<string>>(new Set())
function toggle(d: string) {
  const next = new Set(open.value)
  next.has(d) ? next.delete(d) : next.add(d)
  open.value = next
}
const keyOf = (l: DayLine) => l.shiftId ?? `${l.date} ${l.planStart}`
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`
const wd = (d: string) => WEEKDAY_KO[weekdayOf(d)]
const won = (n: number) => n.toLocaleString('ko-KR')
const canEdit = (l: DayLine) => (!!l.shiftId && l.date <= props.today) || l.kind === 'planned'
function stateOf(l: DayLine): { text: string; cls: string } {
  if (l.kind === 'planned') return { text: '근무 예정', cls: 'text-slate-400' }
  if (l.kind === 'absent') return { text: '결석', cls: 'text-slate-600' }
  if (l.kind === 'excused') return { text: '인정 결석', cls: 'text-slate-600' }
  if (l.kind === 'moved') return { text: '다른 날로 옮김', cls: 'text-slate-600' }
  if (l.kind === 'suspended') return { text: '출근 중단', cls: 'text-slate-600' }
  if (l.kind === 'pending') return { text: l.rawIn ? '근무 중' : '오늘 기록 없음', cls: 'text-slate-500' }
  const issues = problemsOf(l)
  if (issues.length) return { text: issues.map((i) => ISSUE_LABELS[i]).join(', '), cls: 'font-semibold text-rose-700' }
  if (isLate(l)) return { text: `지각 ${l.lateBy}분`, cls: 'text-amber-700' }
  if (isEarly(l)) return { text: `조퇴 ${l.earlyBy}분`, cls: 'text-amber-700' }
  return { text: '', cls: '' }
}
const historyOf = (l: DayLine) => (l.shiftId && props.changes ? (props.changes.get(l.shiftId) ?? []) : [])
/** 인정시간을 조정·보완한 가장 나중 기록 한 줄. 출퇴근 시각을 고친 이력과 따로 쌓인다 */
function reviewText(l: DayLine): string | null {
  const r = l.review
  if (!r) return null
  const what =
    r.adjustedFromMinutes != null
      ? r.adjustedFromMinutes === r.workedMinutes
        ? `예정 시간대로 인정 ${hmText(r.workedMinutes)}`
        : `인정시간 ${hmText(r.adjustedFromMinutes)} → ${hmText(r.workedMinutes)}`
      : `출결 확인에서 보완 ${hmText(r.workedMinutes)}`
  return `${fmtStamp(r.reviewedAt)} · ${what} · 사유: ${r.reason}`
}
const historyCount = (l: DayLine) => historyOf(l).length + (l.review ? 1 : 0)

function onKey(e: KeyboardEvent) {
  // 위에 다른 창(고치기 등)이 떠 있으면 그 창만 닫히게 서랍은 그대로 둔다
  const other = document.querySelectorAll('[role="dialog"][aria-modal="true"]').length > 1
  if (e.key === 'Escape' && !other) emit('close')
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div class="fixed inset-0 z-40 flex justify-end bg-slate-900/30 print:hidden" @click.self="emit('close')">
    <aside class="flex h-full max-w-full shrink-0 flex-col bg-white text-[15px] shadow-xl" style="width: 800px" role="dialog" aria-modal="true" :aria-label="`${person.name} 한 달`">
      <header class="border-b border-slate-200 px-6 pt-5">
        <div class="flex items-start justify-between gap-3">
          <div>
            <h2 class="text-xl font-bold text-slate-900">{{ person.name }}</h2>
            <p class="mt-0.5 text-sm text-slate-500">
              <template v-if="person.teamName">{{ person.teamName }} · </template>{{ weekdaysText(person.weekdays) }} ·
              {{ person.workedDays + person.plannedDays }}일 ·
              {{ hmText(person.minutes + person.plannedMinutes) }} · {{ won(person.pay.gross) }}원<template v-if="person.plannedDays"> · 근무 예정 {{ person.plannedDays }}일 포함</template>
            </p>
          </div>
          <button type="button" class="grid size-8 place-items-center text-lg text-slate-400 hover:text-slate-900" aria-label="닫기" @click="emit('close')">✕</button>
        </div>
        <nav class="mt-4 flex gap-6 text-sm">
          <button
            v-for="x in ([['records', '기록'], ['docs', '출근부·명세서']] as const)"
            :key="x[0]"
            type="button"
            class="pb-2.5"
            :class="tab === x[0] ? 'tp-on font-semibold text-slate-900' : 'text-slate-500 hover:text-slate-900'"
            @click="tab = x[0]"
          >
            {{ x[1] }}
          </button>
        </nav>
      </header>

      <div v-if="tab === 'records'" class="flex-1 overflow-y-auto">
        <p v-if="changesError" class="mx-6 mt-3 text-sm text-amber-700">수정 이력을 불러오지 못했습니다. {{ changesError }}</p>
        <p v-if="offDates.length" class="flex flex-wrap items-center gap-x-3 gap-y-1 px-6 pt-3 text-sm text-slate-600">
          쉬는 날로 뺀 날
          <span v-for="d in offDates" :key="d">{{ md(d) }} <button type="button" class="text-blue-700 hover:underline" @click="emit('restore', d)">되돌리기</button></span>
        </p>
        <table class="w-full text-sm tabular-nums">
          <thead class="sticky top-0 bg-white text-left text-slate-500">
            <tr class="border-b border-slate-200">
              <th class="py-2.5 pl-6 font-normal">날짜</th>
              <th class="px-3 font-normal">찍힌 기록</th>
              <th class="px-3 font-normal">출근부에 들어갈 시간</th>
              <th class="px-3 text-right font-normal">근무시간</th>
              <th class="pl-4 font-normal">메모</th>
              <th class="pr-6" />
            </tr>
          </thead>
          <tbody>
            <template v-for="l in person.lines" :key="keyOf(l)">
              <tr
                class="border-b border-slate-100"
                :class="[l.kind === 'planned' ? 'text-slate-400' : 'text-slate-800', canEdit(l) ? 'cursor-pointer hover:bg-slate-50' : '']"
                @click="canEdit(l) && emit('edit', l)"
              >
                <td class="whitespace-nowrap py-2.5 pl-6">{{ md(l.date) }} <span class="text-slate-400">{{ wd(l.date) }}</span></td>
                <td class="px-3 text-slate-500">{{ l.rawIn || l.rawOut ? `${l.rawIn ?? ''}~${l.rawOut ?? ''}` : '' }}</td>
                <td class="px-3">{{ l.kind === 'unknown' || l.kind === 'moved' ? '' : docTimeText(l) }}{{ l.adjusted && (l.kind === 'worked' || l.kind === 'planned') ? ` (${signed(l.adjusted)}분)` : '' }}</td>
                <td class="px-3 text-right">{{ l.kind === 'worked' || isPlanned(l) ? hmText(l.minutes) : '' }}<span v-if="l.adjusted" class="ml-1 font-semibold text-blue-700">{{ signed(l.adjusted) }}</span></td>
                <td class="pl-4"><span :class="stateOf(l).cls">{{ stateOf(l).text }}</span><span v-if="l.memo && l.kind !== 'planned'" class="text-slate-500">{{ stateOf(l).text ? ' · ' : '' }}{{ l.memo }}</span></td>
                <td class="whitespace-nowrap pr-6 text-right">
                  <button v-if="historyCount(l)" type="button" class="text-slate-500 hover:text-blue-700 hover:underline" :aria-expanded="open.has(keyOf(l))" @click.stop="toggle(keyOf(l))">
                    고친 내역 {{ historyCount(l) }}
                  </button>
                </td>
              </tr>
              <tr v-if="open.has(keyOf(l))" class="border-b border-slate-100 bg-slate-50">
                <td colspan="6" class="px-6 py-2">
                  <ul class="space-y-1 text-slate-600">
                    <li v-if="reviewText(l)">{{ reviewText(l) }}</li>
                    <li v-for="c in historyOf(l)" :key="c.id">
                      {{ describeChange(c).when }} · {{ describeChange(c).who }} · {{ describeChange(c).what }}
                      <template v-if="describeChange(c).memo"> · 사유: {{ describeChange(c).memo }}</template>
                    </li>
                  </ul>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>

      <div v-else class="flex-1 overflow-y-auto bg-slate-100">
        <slot name="docs" />
      </div>
    </aside>
  </div>
</template>

<style>
.tp-on { box-shadow: inset 0 -2px 0 #0f172a; }
</style>
