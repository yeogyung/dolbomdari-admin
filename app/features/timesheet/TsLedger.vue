<!--
  출근부 대장 — 사람 × 날짜 표 하나. 종이 출근부·엑셀 대장처럼 보이게(가는 선, 합계는 오른쪽 끝, 결석은 「/」).
  정상은 조용한 ✓, 고쳐야 할 칸만 붉게. 칸을 누르면 'edit', 이름을 누르면 'person' 을 올린다.
-->
<script setup lang="ts">
import { hmText, isEarly, isLate, ISSUE_LABELS, isOffDay, isPlanned, problemsOf, signed, WEEKDAY_KO, weekdayOf, type DayLine, type PersonSheet, type Team } from './calc'

const props = defineProps<{
  sheets: PersonSheet[]
  days: string[]
  /** 날짜 줄에 붉게 보일 쉬는 날 */
  holidays: string[]
  today: string
  showHours: boolean
  /** 담당자가 고친 기록에 파란 점을 찍을지(기본은 숨김) */
  showEdited?: boolean
  /** 시급을 아직 정하지 않았으면 지급액을 0 대신 「–」로 보인다 */
  noWage?: boolean
}>()
const emit = defineEmits<{ edit: [person: PersonSheet, line: DayLine]; person: [person: PersonSheet] }>()

/** 주말은 기록이 있는 날만 보인다 */
const visibleDays = computed(() =>
  props.days.filter((d) => ![0, 6].includes(weekdayOf(d)) || props.sheets.some((p) => p.lines.some((l) => l.date === d))),
)
const groups = computed(() =>
  (['am', 'pm'] as Team[]).map((team) => ({ team, people: props.sheets.filter((p) => p.team === team) })).filter((g) => g.people.length),
)
/** 반 이름 옆 시간 — 그 반에서 가장 최근 날의 예정 시각(근무표) */
function teamText(team: Team) {
  const lines = props.sheets.filter((p) => p.team === team).flatMap((p) => p.lines.filter((l) => l.date <= props.today))
  const cur = (lines.length ? lines : props.sheets.filter((p) => p.team === team).flatMap((p) => p.lines)).sort((a, b) => a.date.localeCompare(b.date)).at(-1)
  const name = props.sheets.find((p) => p.team === team)?.teamName ?? ''
  return [name, cur ? `${cur.planStart}–${cur.planEnd}` : ''].filter(Boolean).join(' ')
}
const firstPlanned = computed(() => visibleDays.value.find((d) => d > props.today))
/** 하루에 근무가 둘인 사람은 한 칸에 위아래로 보인다 */
const lineMap = computed(
  () =>
    new Map(
      props.sheets.map((p) => {
        const days = new Map<string, DayLine[]>()
        for (const l of p.lines) days.set(l.date, [...(days.get(l.date) ?? []), l])
        return [p.directoryId, days]
      }),
    ),
)
const linesOf = (p: PersonSheet, d: string) => lineMap.value.get(p.directoryId)?.get(d) ?? []
const isOff = (d: string) => isOffDay(d, props.holidays)
const editable = (l: DayLine) => (!!l.shiftId && l.date <= props.today) || l.kind === 'planned'

type Tone = 'ok' | 'late' | 'planned' | 'fix' | 'off'
/** 기록이 아예 없는 지난 날 — 붉은 바탕에 「–」만(글씨가 화면을 덮지 않게). 누락·조퇴 확인은 글자로 */
const isEmpty = (l: DayLine) => l.issues.includes('no_record')
function toneOf(l: DayLine): Tone {
  if (l.kind === 'planned' || l.kind === 'pending') return 'planned'
  if (problemsOf(l).length) return 'fix'
  if (l.kind !== 'worked') return 'off'
  return !l.adjusted && (isLate(l) || isEarly(l)) ? 'late' : 'ok'
}
const TONE: Record<Tone, string> = {
  ok: 'text-slate-600',
  late: 'font-semibold text-amber-700',
  planned: 'text-slate-500',
  fix: 'bg-rose-50 font-semibold text-rose-700',
  off: 'text-slate-600',
}
/** 두 줄로 쪼개 넣는 칸 글자 */
const FIX_TEXT = { early_leave: '조퇴\n확인', missing_checkout: '퇴근\n누락', missing_checkin: '출근\n누락', no_record: '–', odd_time: '시간\n확인', no_memo: '이유\n없음', recheck: '다시\n확인', multiple: '여러\n근무' } as const
function text(l: DayLine): string {
  const issue = problemsOf(l)[0]
  if (issue) return FIX_TEXT[issue as keyof typeof FIX_TEXT]
  if (l.kind === 'pending') return l.rawIn ? '근무\n중' : '기록\n없음'
  if (l.kind === 'absent') return '/'
  if (l.kind === 'excused') return '인정'
  if (l.kind === 'moved') return '옮김'
  if (l.kind === 'suspended') return '중단'
  if (props.showHours) return hmText(l.minutes)
  if (l.kind === 'planned') return '○'
  if (l.adjusted) return '✓'
  return isLate(l) ? '지각' : isEarly(l) ? '조퇴' : '✓'
}
function tip(p: PersonSheet, l: DayLine) {
  const parts = [`${p.name} ${Number(l.date.slice(5, 7))}/${Number(l.date.slice(8))}`]
  if (l.kind === 'planned') parts.push('근무 예정')
  parts.push(`예정 ${l.planStart}–${l.planEnd}`)
  if (isEmpty(l) || (l.kind === 'pending' && !l.rawIn)) parts.push('찍힌 기록 없음')
  if (l.rawIn || l.rawOut) parts.push(`기록 ${l.rawIn ?? ''}–${l.rawOut ?? ''}`)
  if (l.lateBy) parts.push(`${l.lateBy}분 늦게 옴`)
  if (l.earlyBy) parts.push(`${l.earlyBy}분 일찍 감`)
  if (l.kind === 'worked') parts.push(`인정시간 ${hmText(l.minutes)}${l.adjusted ? ` (${signed(l.adjusted)}분 조정)` : ''}`)
  if (l.kind === 'pending') parts.push(isPlanned(l) ? '근무가 끝나기 전이라 예정 시간으로 합계에 넣었습니다' : '근무 시간이 끝났는데 기록이 빠져 있어 합계에 넣지 않았습니다')
  for (const i of problemsOf(l)) parts.push(ISSUE_LABELS[i])
  if (l.issues.includes('edited')) parts.push('담당자가 고친 기록')
  if (l.memo) parts.push(`메모: ${l.memo}`)
  if (l.adjusted && l.review) parts.push(`조정 이유: ${l.review.reason}`)
  return parts.join('\n')
}
const won = (n: number) => n.toLocaleString('ko-KR')
const sum = computed(() => ({
  days: props.sheets.reduce((a, p) => a + p.workedDays + p.plannedDays, 0),
  /** 근무 예정이 있는 달만 머리글에 「예정 포함」을 붙인다 */
  planned: props.sheets.some((p) => p.plannedDays > 0),
  minutes: props.sheets.reduce((a, p) => a + p.minutes + p.plannedMinutes, 0),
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
              :class="[isOff(d) ? 'text-rose-500' : '', d === firstPlanned ? 'tl-edge' : '']"
            >
              <div class="font-semibold" :class="d === today ? 'text-blue-700' : 'text-slate-800'">{{ Number(d.slice(8)) }}</div>
              <div class="text-sm" :class="d === today ? 'font-semibold text-blue-700' : ''">{{ d === today ? '오늘' : WEEKDAY_KO[weekdayOf(d)] }}</div>
            </th>
            <th class="top-0 z-20 border-b border-slate-300 bg-slate-50 p-0 font-semibold tl-sum sticky min-[1200px]:right-0 min-[1200px]:z-30">
              <div class="flex w-56">
                <span class="w-14 shrink-0 py-2 text-right leading-tight">일수<small v-if="sum.planned" class="block whitespace-nowrap text-[11px] font-normal text-slate-500">예정 포함</small></span>
                <span class="w-[4.5rem] shrink-0 py-2 text-right leading-tight">시간<small v-if="sum.planned" class="block whitespace-nowrap text-[11px] font-normal text-slate-500">예정 포함</small></span>
                <span class="w-24 shrink-0 py-2 pr-3 text-right leading-tight">지급액<small v-if="sum.planned" class="block whitespace-nowrap text-[11px] font-normal text-slate-500">예정 포함</small></span>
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
              <button type="button" class="text-left font-semibold text-slate-900 hover:text-blue-700 hover:underline" @click="emit('person', p)">{{ p.name }}</button>
            </td>
            <td
              v-for="d in visibleDays"
              :key="d"
              class="border-b border-r border-slate-200 p-0"
              :class="[isOff(d) ? 'bg-slate-50' : '', d === firstPlanned ? 'tl-edge' : '']"
            >
              <button
                v-for="l in linesOf(p, d)"
                :key="l.shiftId ?? l.planStart"
                type="button"
                class="relative block h-10 w-full text-center"
                :class="[
                  isEmpty(l) ? 'bg-rose-50 text-rose-400' : TONE[toneOf(l)],
                  text(l).includes('\n') ? 'whitespace-pre-line text-xs leading-tight' : l.adjusted ? 'leading-tight' : 'whitespace-nowrap',
                  editable(l) ? 'cursor-pointer hover:bg-blue-50 hover:text-blue-800' : 'cursor-default',
                ]"
                :title="tip(p, l)"
                @click="editable(l) && emit('edit', p, l)"
              >
                {{ text(l) }}
                <span v-if="l.adjusted" class="block text-xs font-semibold leading-none text-blue-700">{{ signed(l.adjusted) }}</span>
                <i v-if="showEdited && l.issues.includes('edited')" class="absolute right-0.5 top-0.5 size-1.5 rounded-full bg-blue-500" />
              </button>
            </td>
            <td class="border-b border-slate-200 bg-white p-0 group-hover:bg-slate-50 tl-sum min-[1200px]:sticky min-[1200px]:right-0 min-[1200px]:z-10">
              <div class="flex w-56 items-center text-slate-900">
                <span class="w-14 shrink-0 text-right">{{ p.workedDays + p.plannedDays }}</span>
                <span class="w-[4.5rem] shrink-0 text-right">{{ hmText(p.minutes + p.plannedMinutes) }}</span>
                <span class="w-24 shrink-0 pr-3 text-right font-semibold">{{ noWage ? '–' : won(p.pay.gross) }}</span>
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
                <span class="w-14 shrink-0 py-2 text-right">{{ sum.days }}</span>
                <span class="w-[4.5rem] shrink-0 py-2 text-right">{{ hmText(sum.minutes) }}</span>
                <span class="w-24 shrink-0 py-2 pr-3 text-right">{{ noWage ? '–' : won(sum.gross) }}</span>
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
.tl-sum { box-shadow: inset 1px 0 0 #cbd5e1; }
.tl-foot { box-shadow: inset 0 1px 0 #cbd5e1; }
.tl-foot.tl-sum { box-shadow: inset 1px 1px 0 #cbd5e1; }
</style>
