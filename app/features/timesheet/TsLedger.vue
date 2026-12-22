<!--
  출근부 대장 — 사람 × 날짜 표 하나. 종이 출근부·엑셀 대장처럼 보이게(가는 선, 합계는 오른쪽 끝, 결석은 「/」).
  정상은 조용한 ✓, 고쳐야 할 칸만 붉게. 칸을 누르면 'edit', 이름을 누르면 'person' 을 올린다.
-->
<script setup lang="ts">
import { hmText, isOffDay, WEEKDAY_KO, weekdayOf, type DayLine, type PersonSheet, type Team, type TimesheetRules } from './calc'

const props = defineProps<{
  sheets: PersonSheet[]
  days: string[]
  rules: TimesheetRules
  today: string
  plannedAfter: string
  showHours: boolean
  /** 담당자가 고친 기록에 파란 점을 찍을지(기본은 숨김) */
  showEdited?: boolean
  /** 시급을 아직 정하지 않았으면 지급액을 0 대신 「–」로 보인다 */
  noWage?: boolean
  /** 여러 칸 고르기 — 켜면 칸을 눌렀을 때 고치기 대신 고른다(붉은 칸만) */
  selecting?: boolean
  selected?: Set<string>
}>()
const emit = defineEmits<{ edit: [person: PersonSheet, line: DayLine]; person: [person: PersonSheet]; select: [keys: string[]] }>()

const keyOf = (p: PersonSheet, l: DayLine) => `${p.directoryId}|${l.date}`
/** 고를 수 있는 칸 = 정리할 기록(붉은 칸) 가운데 오늘까지의 것 */
const selectable = (l: DayLine | undefined) => !!l && !!l.shiftId && l.date <= props.today && toneOf(l) === 'fix'
const isSelected = (p: PersonSheet, l: DayLine) => !!props.selected?.has(keyOf(p, l))
function clickCell(p: PersonSheet, l: DayLine) {
  if (props.selecting) return void (selectable(l) && emit('select', [keyOf(p, l)]))
  if (editable(l)) emit('edit', p, l)
}
function clickName(p: PersonSheet) {
  if (!props.selecting) return void emit('person', p)
  emit('select', p.lines.filter(selectable).map((l) => keyOf(p, l)))
}
function clickDay(d: string) {
  if (!props.selecting) return
  emit('select', props.sheets.flatMap((p) => p.lines.filter((l) => l.date === d && selectable(l)).map((l) => keyOf(p, l))))
}

/** 주말은 기록이 있는 날만 보인다 */
const visibleDays = computed(() =>
  props.days.filter((d) => ![0, 6].includes(weekdayOf(d)) || props.sheets.some((p) => p.lines.some((l) => l.date === d))),
)
const groups = computed(() =>
  (['am', 'pm'] as Team[]).map((team) => ({ team, people: props.sheets.filter((p) => p.team === team) })).filter((g) => g.people.length),
)
/** 반 이름 옆 시간 — 그 반에서 가장 최근 날의 예정 시각(근무표 또는 설정의 다른 시간) */
function teamText(team: Team) {
  const lines = props.sheets.filter((p) => p.team === team).flatMap((p) => p.lines.filter((l) => l.date <= props.plannedAfter && l.planStart))
  const cur = lines.sort((a, b) => a.date.localeCompare(b.date)).at(-1)
  const name = props.sheets.find((p) => p.team === team)?.teamName ?? ''
  return [name, cur ? `${cur.planStart}–${cur.planEnd}` : ''].filter(Boolean).join(' ')
}
const firstPlanned = computed(() => visibleDays.value.find((d) => d > props.plannedAfter))
const lineMap = computed(() => new Map(props.sheets.map((p) => [p.directoryId, new Map(p.lines.map((l) => [l.date, l]))])))
const lineOf = (p: PersonSheet, d: string) => lineMap.value.get(p.directoryId)?.get(d)
const isOff = (d: string) => isOffDay(d, props.rules.holidays)
const editable = (l: DayLine | undefined) => !!l && ((!!l.shiftId && l.date <= props.today) || l.kind === 'planned')

const MARGIN = 10 // 지각·조퇴는 10분 넘게 차이 날 때만 표시
type Tone = 'ok' | 'late' | 'planned' | 'fix' | 'off'
/** 기록이 아예 없는 칸 — 붉은 바탕에 「–」만(글씨가 화면을 덮지 않게). 누락·시간 확인은 글자로 */
const isEmpty = (l: DayLine) => l.kind === 'unknown' && l.issues.includes('no_record')
function toneOf(l: DayLine): Tone {
  if (l.kind === 'planned') return 'planned'
  if (l.kind === 'unknown' || l.issues.some((i) => i !== 'edited')) return 'fix'
  if (l.kind === 'absent' || l.kind === 'excused') return 'off'
  return l.lateBy > MARGIN || l.earlyBy > MARGIN ? 'late' : 'ok'
}
const TONE: Record<Tone, string> = {
  ok: 'text-slate-600',
  late: 'font-semibold text-amber-700',
  planned: 'text-slate-400',
  fix: 'bg-rose-50 font-semibold text-rose-700',
  off: 'text-slate-600',
}
function text(l: DayLine): string {
  if (l.kind === 'unknown') return l.issues.includes('missing_checkout') ? '퇴근\n누락' : l.issues.includes('missing_checkin') ? '출근\n누락' : '–'
  if (l.kind === 'absent') return '/'
  if (l.kind === 'excused') return '인정'
  if (l.issues.includes('odd_time') || l.issues.includes('beyond_schedule')) return '확인'
  if (props.showHours) return hmText(l.minutes)
  if (l.kind === 'planned') return '○'
  return l.lateBy > MARGIN ? '지각' : l.earlyBy > MARGIN ? '조퇴' : '✓'
}
function tip(p: PersonSheet, l: DayLine) {
  const w = l.planStart && l.planEnd ? { start: l.planStart, end: l.planEnd } : null
  const parts = [`${p.name} ${Number(l.date.slice(5, 7))}/${Number(l.date.slice(8))}`]
  if (l.kind === 'planned') parts.push('근무 예정')
  if (w) parts.push(`예정 ${w.start}–${w.end}`)
  if (isEmpty(l)) parts.push('찍힌 기록 없음')
  if (l.rawIn || l.rawOut) parts.push(`기록 ${l.rawIn ?? ''}–${l.rawOut ?? ''}`)
  if (l.kind === 'worked') parts.push(`출근부 ${l.inTime}–${l.outTime} · ${hmText(l.minutes)}`)
  if (l.lateBy) parts.push(`${l.lateBy}분 늦게 옴`)
  if (l.earlyBy) parts.push(`${l.earlyBy}분 일찍 감`)
  if (l.issues.includes('edited')) parts.push('담당자가 고친 기록')
  if (l.memo) parts.push(`메모: ${l.memo}`)
  return parts.join('\n')
}
const won = (n: number) => n.toLocaleString('ko-KR')
const sum = computed(() => ({
  days: props.sheets.reduce((a, p) => a + p.workedDays, 0),
  plannedDays: props.sheets.reduce((a, p) => a + p.plannedDays, 0),
  minutes: props.sheets.reduce((a, p) => a + p.minutes, 0),
  plannedMinutes: props.sheets.reduce((a, p) => a + p.plannedMinutes, 0),
  gross: props.sheets.reduce((a, p) => a + p.pay.gross, 0),
}))
</script>

<template>
  <div class="border border-slate-300 bg-white">
    <div class="max-h-[calc(100vh-15rem)] overflow-auto">
      <table class="w-full border-separate border-spacing-0 text-[13px] tabular-nums min-[1400px]:text-[15px]">
        <thead>
          <tr class="text-slate-600">
            <th class="sticky left-0 top-0 z-30 min-w-24 border-b border-r border-slate-300 bg-slate-50 px-3 py-2 text-left font-semibold">이름</th>
            <th
              v-for="d in visibleDays"
              :key="d"
              class="sticky top-0 z-20 min-w-7 border-b border-r border-slate-200 bg-slate-50 px-0 py-1.5 text-center font-normal min-[1400px]:min-w-9"
              :class="[isOff(d) ? 'text-rose-500' : '', d === firstPlanned ? 'tl-edge' : '', selecting ? 'cursor-pointer hover:bg-blue-50' : '']"
              :title="selecting ? '이 날의 붉은 칸 모두 고르기' : undefined"
              @click="clickDay(d)"
            >
              <div class="font-semibold" :class="d === today ? 'text-blue-700' : 'text-slate-800'">{{ Number(d.slice(8)) }}</div>
              <div class="text-sm" :class="d === today ? 'font-semibold text-blue-700' : ''">{{ d === today ? '오늘' : WEEKDAY_KO[weekdayOf(d)] }}</div>
            </th>
            <th class="top-0 z-20 border-b border-slate-300 bg-slate-50 p-0 font-semibold tl-sum sticky min-[1200px]:right-0 min-[1200px]:z-30">
              <div class="flex w-56">
                <span class="w-14 shrink-0 py-2 text-right">일수</span>
                <span class="w-[4.5rem] shrink-0 py-2 text-right">시간</span>
                <span class="w-24 shrink-0 py-2 pr-3 text-right">지급액</span>
              </div>
            </th>
          </tr>
        </thead>
        <tbody v-for="g in groups" :key="g.team">
          <tr>
            <td class="sticky left-0 z-10 border-b border-slate-200 bg-white px-3 pb-1 pt-3 text-sm font-semibold text-slate-600" :colspan="visibleDays.length + 2">
              <span class="sticky left-3">{{ teamText(g.team) }} · {{ g.people.length }}명</span>
            </td>
          </tr>
          <tr v-for="p in g.people" :key="p.directoryId" class="group">
            <td class="sticky left-0 z-10 whitespace-nowrap border-b border-r border-slate-200 border-r-slate-300 bg-white px-3 py-1 group-hover:bg-slate-50">
              <button type="button" class="text-left font-semibold text-slate-900 hover:text-blue-700 hover:underline" :title="selecting ? '이 사람의 붉은 칸 모두 고르기' : undefined" @click="clickName(p)">{{ p.name }}</button>
            </td>
            <td
              v-for="d in visibleDays"
              :key="d"
              class="border-b border-r border-slate-200 p-0"
              :class="[isOff(d) ? 'bg-slate-50' : '', d === firstPlanned ? 'tl-edge' : '']"
            >
              <button
                v-if="lineOf(p, d)"
                type="button"
                class="relative block h-10 w-full text-center"
                :class="[
                  selecting && isSelected(p, lineOf(p, d)!) ? 'tl-picked bg-blue-100 font-semibold text-blue-900' : isEmpty(lineOf(p, d)!) ? 'bg-rose-50 text-rose-400' : TONE[toneOf(lineOf(p, d)!)],
                  text(lineOf(p, d)!).includes('\n') ? 'whitespace-pre-line text-xs leading-tight' : 'whitespace-nowrap',
                  selecting ? (selectable(lineOf(p, d)) ? 'cursor-pointer' : 'cursor-default opacity-40') : editable(lineOf(p, d)) ? 'cursor-pointer hover:bg-blue-50 hover:text-blue-800' : 'cursor-default',
                ]"
                :title="tip(p, lineOf(p, d)!)"
                @click="clickCell(p, lineOf(p, d)!)"
              >
                {{ text(lineOf(p, d)!) }}
                <i v-if="showEdited && lineOf(p, d)!.issues.includes('edited')" class="absolute right-0.5 top-0.5 size-1.5 rounded-full bg-blue-500" />
              </button>
            </td>
            <td class="border-b border-slate-200 bg-white p-0 group-hover:bg-slate-50 tl-sum min-[1200px]:sticky min-[1200px]:right-0 min-[1200px]:z-10">
              <div class="flex w-56 items-center text-slate-900">
                <span class="w-14 shrink-0 text-right leading-tight">{{ p.workedDays }}<span v-if="p.plannedDays" class="block text-xs text-slate-400">+{{ p.plannedDays }}</span></span>
                <span class="w-[4.5rem] shrink-0 text-right leading-tight">{{ hmText(p.minutes) }}<span v-if="p.plannedDays" class="block text-xs text-slate-400">+{{ hmText(p.plannedMinutes) }}</span></span>
                <span class="w-24 shrink-0 pr-3 text-right font-semibold leading-tight">{{ noWage ? '–' : won(p.pay.gross) }}<span v-if="p.plannedDays && !noWage" class="block text-xs font-normal text-slate-400">예정 포함</span></span>
              </div>
            </td>
          </tr>
        </tbody>
        <tfoot>
          <tr class="font-semibold text-slate-900">
            <td class="sticky bottom-0 left-0 z-30 border-r border-slate-300 bg-slate-50 px-3 py-2 tl-foot">합계 {{ sheets.length }}명</td>
            <td class="sticky bottom-0 z-20 bg-slate-50 tl-foot" :colspan="visibleDays.length" />
            <td class="sticky bottom-0 z-20 bg-slate-50 p-0 tl-foot tl-sum min-[1200px]:right-0 min-[1200px]:z-30">
              <div class="flex w-56">
                <span class="w-14 shrink-0 py-1.5 text-right leading-tight">{{ sum.days }}<span v-if="sum.plannedDays" class="block text-xs font-normal text-slate-500">+{{ sum.plannedDays }}</span></span>
                <span class="w-[4.5rem] shrink-0 py-1.5 text-right leading-tight">{{ hmText(sum.minutes) }}<span v-if="sum.plannedDays" class="block text-xs font-normal text-slate-500">+{{ hmText(sum.plannedMinutes) }}</span></span>
                <span class="w-24 shrink-0 py-1.5 pr-3 text-right leading-tight">{{ noWage ? '–' : won(sum.gross) }}<span v-if="sum.plannedDays && !noWage" class="block text-xs font-normal text-slate-500">예정 포함</span></span>
              </div>
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  </div>
</template>

<style>
.tl-edge { box-shadow: inset 2px 0 0 #64748b; }
.tl-picked { box-shadow: inset 0 0 0 2px #2563eb; }
.tl-sum { box-shadow: inset 1px 0 0 #cbd5e1; }
.tl-foot { box-shadow: inset 0 1px 0 #cbd5e1; }
.tl-foot.tl-sum { box-shadow: inset 1px 1px 0 #cbd5e1; }
</style>
