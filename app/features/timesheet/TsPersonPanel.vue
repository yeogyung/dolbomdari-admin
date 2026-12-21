<!--
  한 사람 한 달 보기(오른쪽 서랍) — 날짜별 기록·인정 시간·메모·수정 이력. Jibble 일별 출근부(Change History), Deputy 개인 출근부 참고.
  줄을 누르면 페이지의 고치기 창(기록) 또는 예정 창이 열린다. 수정 이력은 기존 출퇴근 기록 화면과 같은 방식으로 읽기만 한다.
-->
<script setup lang="ts">
import type { AttendanceChange } from '~/types/dbo'
import { describeChange } from '~/utils/attendanceState'
import { hmText, hoursText, ISSUE_LABELS, WEEKDAY_KO, weekdayOf, weekdaysText, type DayLine, type PersonSheet } from './calc'

const props = defineProps<{
  person: PersonSheet
  today: string
  confirmed: boolean
  changes: Map<string, AttendanceChange[]> | null
  changesError: string
}>()
const emit = defineEmits<{ close: []; edit: [line: DayLine]; confirm: []; print: [kind: 'timesheet' | 'payslip'] }>()

const open = ref<Set<string>>(new Set())
function toggle(d: string) {
  const next = new Set(open.value)
  next.has(d) ? next.delete(d) : next.add(d)
  open.value = next
}
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`
const wd = (d: string) => WEEKDAY_KO[weekdayOf(d)]
const won = (n: number) => n.toLocaleString('ko-KR')
const canEdit = (l: DayLine) => (!!l.shiftId && l.date <= props.today) || l.kind === 'planned'
function stateOf(l: DayLine): { text: string; cls: string } {
  if (l.kind === 'planned') return { text: '근무 예정', cls: 'bg-slate-100 text-slate-500' }
  if (l.kind === 'absent') return { text: '결석', cls: 'bg-slate-100 text-slate-500' }
  if (l.kind === 'excused') return { text: '인정 결석', cls: 'bg-slate-100 text-slate-500' }
  const issues = l.issues.filter((i) => i !== 'edited')
  if (issues.length) return { text: issues.map((i) => ISSUE_LABELS[i]).join(', '), cls: 'bg-rose-50 text-rose-700' }
  if (l.lateBy > 10) return { text: '지각', cls: 'bg-amber-50 text-amber-800' }
  if (l.earlyBy > 10) return { text: '조퇴', cls: 'bg-amber-50 text-amber-800' }
  return { text: '정상', cls: 'bg-emerald-50 text-emerald-800' }
}
const historyOf = (l: DayLine) => (l.shiftId && props.changes ? (props.changes.get(l.shiftId) ?? []) : [])

function onKey(e: KeyboardEvent) {
  // 위에 다른 창(고치기·예정·출력 확인)이 떠 있으면 그 창만 닫히게 서랍은 그대로 둔다
  const other = document.querySelectorAll('[role="dialog"][aria-modal="true"]').length > 1
  if (e.key === 'Escape' && !other) emit('close')
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div class="fixed inset-0 z-40 flex justify-end bg-slate-900/30 print:hidden" @click.self="emit('close')">
    <aside class="flex h-full w-[560px] max-w-full flex-col bg-white shadow-2xl" role="dialog" aria-modal="true" :aria-label="`${person.name} 한 달 기록`">
      <header class="border-b border-slate-100 px-6 py-5">
        <div class="flex items-start justify-between gap-3">
          <div>
            <p class="text-xs text-slate-500">{{ person.team === 'am' ? '오전반' : '오후반' }} · {{ weekdaysText(person.weekdays) }}</p>
            <h2 class="text-xl font-bold text-slate-900">{{ person.name }}</h2>
          </div>
          <button type="button" class="grid size-8 place-items-center rounded-full text-slate-400 hover:bg-slate-100" aria-label="닫기" @click="emit('close')">✕</button>
        </div>
        <dl class="mt-4 grid grid-cols-4 gap-2 text-sm">
          <div><dt class="text-xs text-slate-500">근무</dt><dd class="font-semibold tabular-nums">{{ person.workedDays }}일<span v-if="person.plannedDays" class="font-normal text-slate-400"> +{{ person.plannedDays }}</span></dd></div>
          <div><dt class="text-xs text-slate-500">근무시간</dt><dd class="font-semibold tabular-nums">{{ hoursText(person.minutes + person.plannedMinutes) }}</dd></div>
          <div><dt class="text-xs text-slate-500">지급액</dt><dd class="font-semibold tabular-nums">{{ won(person.pay.gross) }}원</dd></div>
          <div><dt class="text-xs text-slate-500">정리할 기록</dt><dd class="font-semibold tabular-nums" :class="person.issueCount ? 'text-rose-600' : ''">{{ person.issueCount }}</dd></div>
        </dl>
        <div class="mt-4 flex flex-wrap items-center gap-2">
          <label class="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" class="size-4" :checked="confirmed" @change="emit('confirm')" /> 검토 끝
          </label>
          <span class="ml-auto flex gap-2">
            <AppButton size="sm" variant="outline" color="neutral" @click="emit('print', 'timesheet')">출근부</AppButton>
            <AppButton size="sm" variant="outline" color="neutral" @click="emit('print', 'payslip')">명세서</AppButton>
          </span>
        </div>
      </header>

      <div class="flex-1 overflow-y-auto">
        <p v-if="changesError" class="mx-6 mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">수정 이력을 불러오지 못했습니다. {{ changesError }}</p>
        <table class="w-full text-sm">
          <thead class="sticky top-0 bg-white text-left text-xs text-slate-500">
            <tr class="border-b border-slate-100">
              <th class="py-2 pl-6 font-medium">날짜</th>
              <th class="font-medium">기록</th>
              <th class="font-medium">출근부</th>
              <th class="text-right font-medium">시간</th>
              <th class="pl-3 font-medium">상태</th>
              <th class="pr-6" />
            </tr>
          </thead>
          <tbody>
            <template v-for="l in person.lines" :key="l.date">
              <tr class="border-b border-slate-100" :class="l.kind === 'planned' ? 'text-slate-400' : ''">
                <td class="py-2.5 pl-6 tabular-nums">
                  <span class="font-semibold text-slate-800" :class="l.kind === 'planned' ? 'text-slate-400' : ''">{{ md(l.date) }}</span>
                  <span class="ml-1 text-xs text-slate-400">{{ wd(l.date) }}</span>
                </td>
                <td class="tabular-nums text-slate-500">{{ l.kind === 'planned' ? '—' : `${l.rawIn ?? '—'}~${l.rawOut ?? '—'}` }}</td>
                <td class="tabular-nums">{{ l.inTime && (l.kind === 'worked' || l.kind === 'planned') ? `${l.inTime}~${l.outTime}` : '' }}</td>
                <td class="text-right font-semibold tabular-nums">{{ l.kind === 'worked' || l.kind === 'planned' ? hmText(l.minutes) : '' }}</td>
                <td class="pl-3">
                  <span class="whitespace-nowrap rounded-full px-2 py-0.5 text-xs" :class="stateOf(l).cls">{{ stateOf(l).text }}</span>
                  <button
                    v-if="historyOf(l).length"
                    type="button"
                    class="ml-1 text-xs text-blue-600 hover:underline"
                    :aria-expanded="open.has(l.date)"
                    @click="toggle(l.date)"
                  >
                    이력 {{ historyOf(l).length }}
                  </button>
                </td>
                <td class="pr-6 text-right">
                  <button v-if="canEdit(l)" type="button" class="text-xs font-semibold text-slate-600 hover:text-blue-600" @click="emit('edit', l)">고치기</button>
                </td>
              </tr>
              <tr v-if="l.memo && l.kind !== 'planned'" class="border-b border-slate-100">
                <td colspan="6" class="px-6 pb-2 pt-0 text-xs text-slate-500">메모: {{ l.memo }}</td>
              </tr>
              <tr v-if="open.has(l.date)" class="border-b border-slate-100 bg-slate-50">
                <td colspan="6" class="px-6 py-2">
                  <ul class="space-y-1 text-xs text-slate-600">
                    <li v-for="c in historyOf(l)" :key="c.id">
                      <span class="tabular-nums text-slate-400">{{ describeChange(c).when }}</span>
                      · {{ describeChange(c).who }} · {{ describeChange(c).what }}
                      <span v-if="describeChange(c).memo" class="text-slate-500">· 사유: {{ describeChange(c).memo }}</span>
                    </li>
                  </ul>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>
    </aside>
  </div>
</template>
