<!--
  한 달 표 — 사람 × 날짜. 샤플 기간별 보기(칸 표시 고르기·합계 칸·근무 인원 줄)와 시프티 달력형(칸 누르면 수정),
  돌봄다리 근무표(이름 아래 근무 요일·시간, 오늘 열 강조)를 참고했다. 칸을 누르면 'edit' 를 올린다.
-->
<script setup lang="ts">
import TsHelp from './TsHelp.vue'
import {
  hmText,
  isOffDay,
  WEEKDAY_KO,
  weekdayOf,
  weekdaysText,
  windowFor,
  type DayLine,
  type PersonSheet,
  type Team,
  type TimesheetRules,
} from './calc'

const props = defineProps<{
  sheets: PersonSheet[]
  days: string[]
  rules: TimesheetRules
  today: string
  plannedAfter: string
  confirmedIds?: Set<string>
}>()
const emit = defineEmits<{ edit: [person: PersonSheet, line: DayLine]; person: [person: PersonSheet] }>()

type View = 'hours' | 'times' | 'status'
/** 기본은 「상태」 — 정상은 점만, 예외만 글자로(예외를 먼저 보게) */
const view = ref<View>('status')
const showWeekends = ref(false)

const visibleDays = computed(() =>
  showWeekends.value ? props.days : props.days.filter((d) => ![0, 6].includes(weekdayOf(d))),
)
// F. 이름 찾기 · 반 접기
const query = ref('')
const collapsed = ref<Set<Team>>(new Set())
function toggleGroup(team: Team) {
  const next = new Set(collapsed.value)
  next.has(team) ? next.delete(team) : next.add(team)
  collapsed.value = next
}
const groups = computed(() => {
  const q = query.value.trim()
  return (['am', 'pm'] as Team[])
    .map((team) => ({
      team,
      all: props.sheets.filter((p) => p.team === team),
      people: props.sheets.filter((p) => p.team === team && (!q || p.name.includes(q))),
    }))
    .filter((g) => g.people.length)
})
const teamLabel = (t: Team) => (t === 'am' ? '오전반' : '오후반')
function teamWindowText(team: Team) {
  const ws = props.rules.windows.filter((w) => w.team === team)
  return ws
    .map((w) => (ws.length > 1 ? `${w.start}–${w.end}(${Number(w.from.slice(8))}일~)` : `${w.start}–${w.end}`))
    .join(' → ')
}
/** 예정이 시작되는 첫 열(주말을 숨겨도 보이는 열) — 왼쪽에 점선을 긋는다 */
const firstPlanned = computed(() => visibleDays.value.find((d) => d > props.plannedAfter))
const lineOf = (p: PersonSheet, d: string) => p.lines.find((l) => l.date === d)
const workedOn = (people: PersonSheet[], d: string) =>
  people.filter((p) => {
    const l = lineOf(p, d)
    return l && (l.kind === 'worked' || l.kind === 'planned')
  }).length
const isOff = (d: string) => isOffDay(d, props.rules.holidays)
/** 오늘까지의 기록 칸, 그리고 예정 칸(예정 시간·안 나옴을 바꿈)을 누를 수 있다 */
const editable = (l: DayLine | undefined) => !!l && ((!!l.shiftId && l.date <= props.today) || l.kind === 'planned')

/** 지각·조퇴 표시 범위(시프티 「지각 표시 범위」 참고). 표시만 — 인정 시간은 이미 실제 시각대로 계산됐다 */
const LATE_MARGIN = 10
const isLate = (l: DayLine) => l.lateBy > LATE_MARGIN
const isEarly = (l: DayLine) => l.earlyBy > LATE_MARGIN
type Tone = 'ok' | 'late' | 'planned' | 'check' | 'absent' | 'excused'
function toneOf(l: DayLine): Tone {
  if (l.kind === 'planned') return 'planned'
  if (l.kind === 'unknown' || l.issues.some((i) => i !== 'edited')) return 'check'
  if (l.kind === 'absent') return 'absent'
  if (l.kind === 'excused') return 'excused'
  if (isLate(l) || isEarly(l)) return 'late'
  return 'ok'
}
const TONE_CLASS: Record<Tone, string> = {
  ok: 'bg-emerald-50 text-emerald-900',
  late: 'bg-amber-50 text-amber-900',
  planned: 'ts-stripe text-slate-500',
  check: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-300',
  absent: 'bg-slate-100 text-slate-400',
  excused: 'bg-slate-100 text-slate-500',
}
function mainText(l: DayLine): string {
  if (l.kind === 'unknown') return l.issues.includes('missing_checkout') ? '퇴근\n누락' : l.issues.includes('missing_checkin') ? '출근\n누락' : '없음'
  if (l.kind === 'absent') return '결석'
  if (l.kind === 'excused') return '인정'
  if (view.value === 'status') {
    if (l.kind === 'planned') return ''
    if (l.issues.includes('odd_time') || l.issues.includes('beyond_schedule')) return '확인'
    return isLate(l) ? '지각' : isEarly(l) ? '조퇴' : '✓'
  }
  if (view.value === 'times') return l.inTime ?? ''
  return hmText(l.minutes)
}
const subText = (l: DayLine) => (view.value === 'times' && (l.kind === 'worked' || l.kind === 'planned') ? l.outTime : '')
function tip(p: PersonSheet, l: DayLine) {
  const w = l.team ? windowFor(props.rules, l.team, l.date) : null
  const parts = [`${p.name} ${Number(l.date.slice(5, 7))}/${Number(l.date.slice(8))}`]
  if (w) parts.push(`예정 ${w.start}–${w.end}`)
  if (l.rawIn || l.rawOut) parts.push(`기록 ${l.rawIn ?? '—'}–${l.rawOut ?? '—'}`)
  if (l.kind === 'worked' || l.kind === 'planned') parts.push(`인정 ${l.inTime}–${l.outTime} (휴게 ${l.breakMinutes}분 뺀 ${hmText(l.minutes)})`)
  if (l.lateBy) parts.push(`${l.lateBy}분 늦게 옴`)
  if (l.earlyBy) parts.push(`${l.earlyBy}분 일찍 감`)
  if (l.memo) parts.push(`메모: ${l.memo}`)
  return parts.join('\n')
}
</script>

<template>
  <div class="overflow-hidden rounded-3xl bg-white">
    <!-- 보기·범례 -->
    <div class="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-4 py-3">
      <div class="flex items-center gap-3">
        <div class="inline-flex rounded-full bg-slate-100 p-0.5 text-sm" role="tablist" aria-label="칸에 보일 것">
          <button
            v-for="v in ([['status', '상태'], ['hours', '근무시간'], ['times', '출퇴근 시각']] as const)"
            :key="v[0]"
            type="button"
            class="rounded-full px-3 py-1 transition"
            :class="view === v[0] ? 'bg-white font-semibold text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'"
            @click="view = v[0]"
          >
            {{ v[1] }}
          </button>
        </div>
        <input v-model="query" type="search" placeholder="이름 찾기" aria-label="이름 찾기" class="h-8 w-32 rounded-full border border-slate-200 px-3 text-sm" />
        <label class="flex cursor-pointer items-center gap-1.5 text-sm text-slate-500">
          <input v-model="showWeekends" type="checkbox" class="size-4 accent-[var(--color-brand-500,#0370ff)]" /> 주말 보기
        </label>
      </div>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
        <span class="flex items-center gap-1"><i class="grid size-3.5 place-items-center rounded bg-emerald-100 text-[9px] not-italic font-bold text-emerald-700">✓</i>정상</span>
        <span class="flex items-center gap-1"><i class="size-3 rounded bg-amber-100" />지각·조퇴</span>
        <span class="flex items-center gap-1"><i class="size-3 rounded bg-rose-100 ring-1 ring-rose-300" />정리할 기록</span>
        <span class="flex items-center gap-1"><i class="ts-stripe size-3 rounded" />근무 예정</span>
        <span class="flex items-center gap-1"><i class="size-3 rounded bg-slate-200" />결석</span>
        <span class="flex items-center gap-1"><i class="size-1.5 rounded-full bg-blue-500" />수정됨</span>
        <TsHelp align="right">✓는 정상 출근, 칸 위 파란 점은 담당자가 고친 기록입니다. 지각·조퇴는 10분 넘게 차이 날 때만 표시합니다. 점선 오른쪽은 근무 예정입니다. 칸을 누르면 고칠 수 있고, 이름을 누르면 그 사람의 한 달 기록이 열립니다.</TsHelp>
      </div>
    </div>

    <div class="max-h-[72vh] overflow-auto">
      <table class="w-full border-separate border-spacing-0 text-[13px] tabular-nums">
        <thead>
          <tr class="text-slate-500">
            <th class="sticky left-0 top-0 z-30 min-w-44 border-b border-hairline bg-white px-4 py-2 text-left font-medium">참여자</th>
            <th class="sticky left-44 top-0 z-30 min-w-24 border-b border-r border-hairline bg-white px-2 text-right font-medium">근무 · 시간</th>
            <th
              v-for="d in visibleDays"
              :key="d"
              class="sticky top-0 z-20 min-w-12 border-b border-hairline bg-white px-0.5 py-1.5 text-center font-medium"
              :class="[
                isOff(d) ? 'bg-slate-50 text-rose-400' : '',
                d === today ? 'bg-blue-50 text-blue-700' : '',
                d === firstPlanned ? 'ts-planned-edge' : '',
              ]"
            >
              <div class="text-[13px] font-semibold">{{ Number(d.slice(8)) }}</div>
              <div class="text-[11px]">{{ d === today ? '오늘' : WEEKDAY_KO[weekdayOf(d)] }}</div>
              <div v-if="d === firstPlanned" class="mt-0.5 rounded bg-slate-700 px-1 text-[10px] text-white">예정</div>
            </th>
          </tr>
        </thead>
        <tbody v-for="g in groups" :key="g.team">
          <tr>
            <td :colspan="visibleDays.length + 2" class="border-b border-hairline bg-slate-50 px-4 py-1.5 text-xs font-semibold text-slate-600">
              <button type="button" class="sticky left-4 flex items-center gap-1.5 hover:text-slate-900" :aria-expanded="!collapsed.has(g.team)" @click="toggleGroup(g.team)">
                <span class="inline-block w-3 text-slate-400">{{ collapsed.has(g.team) ? '▸' : '▾' }}</span>
                {{ teamLabel(g.team) }} <span class="font-normal text-slate-500">· {{ teamWindowText(g.team) }} · {{ query ? `${g.people.length}/${g.all.length}` : g.people.length }}명</span>
              </button>
            </td>
          </tr>
          <tr v-for="p in collapsed.has(g.team) ? [] : g.people" :key="p.directoryId" class="group">
            <td class="sticky left-0 z-10 border-b border-hairline bg-white px-4 py-1.5 group-hover:bg-slate-50">
              <button type="button" class="font-semibold text-slate-900 hover:text-blue-600 hover:underline" :title="`${p.name} 한 달 보기`" @click="emit('person', p)">{{ p.name }}</button>
              <span>
                <span v-if="p.issueCount" class="ml-1 rounded-full bg-rose-100 px-1.5 text-[11px] font-semibold text-rose-700">{{ p.issueCount }}</span>
                <span v-if="confirmedIds?.has(p.directoryId)" class="ml-1 rounded-full bg-emerald-100 px-1.5 text-[11px] font-semibold text-emerald-700" title="검토 끝">✓</span>
              </span>
              <div class="text-[11px] text-slate-500">{{ weekdaysText(p.weekdays) }}</div>
            </td>
            <td class="sticky left-44 z-10 border-b border-r border-hairline bg-white px-2 text-right group-hover:bg-slate-50">
              <div class="font-semibold text-slate-900">{{ hmText(p.minutes + p.plannedMinutes) }}</div>
              <div class="text-[11px] text-slate-500">{{ p.workedDays }}일<span v-if="p.plannedDays"> +예정 {{ p.plannedDays }}</span></div>
            </td>
            <td
              v-for="d in visibleDays"
              :key="d"
              class="border-b border-hairline p-0.5"
              :class="[isOff(d) ? 'bg-slate-50' : '', d === today ? 'bg-blue-50/60' : '', d === firstPlanned ? 'ts-planned-edge' : '']"
            >
              <button
                v-if="lineOf(p, d)"
                type="button"
                class="relative flex h-9 w-full flex-col items-center justify-center rounded-md leading-tight"
                :class="[TONE_CLASS[toneOf(lineOf(p, d)!)], editable(lineOf(p, d)) ? 'cursor-pointer hover:ring-2 hover:ring-blue-500' : 'cursor-default']"
                :title="tip(p, lineOf(p, d)!)"
                @click="editable(lineOf(p, d)) && emit('edit', p, lineOf(p, d)!)"
              >
                <span class="whitespace-pre-line leading-none" :class="mainText(lineOf(p, d)!) === '✓' ? 'text-[13px] font-bold' : mainText(lineOf(p, d)!).includes('\n') ? 'text-[11px] font-medium' : 'text-[12px] font-medium'">{{ mainText(lineOf(p, d)!) }}</span>
                <span v-if="subText(lineOf(p, d)!)" class="text-[10px] opacity-70">{{ subText(lineOf(p, d)!) }}</span>
                <i v-if="lineOf(p, d)!.issues.includes('edited')" class="absolute right-1 top-1 size-1.5 rounded-full bg-blue-500" />
              </button>
            </td>
          </tr>
          <tr v-if="!collapsed.has(g.team)" class="text-[11px] text-slate-500">
            <td class="sticky left-0 z-10 border-b border-hairline bg-white px-4 py-1">{{ teamLabel(g.team) }} 근무 인원</td>
            <td class="sticky left-44 z-10 border-b border-r border-hairline bg-white" />
            <td v-for="d in visibleDays" :key="d" class="border-b border-hairline text-center" :class="isOff(d) ? 'bg-slate-50' : ''">
              {{ workedOn(g.people, d) || '' }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<style>
.ts-planned-edge {
  box-shadow: inset 2px 0 0 #94a3b8;
}
.ts-stripe {
  background-image: repeating-linear-gradient(135deg, #f1f5f9 0 6px, #e2e8f0 6px 7px);
}
</style>
