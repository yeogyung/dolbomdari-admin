<!--
  출근부(공동체사업단 서식 5-6호 변형)·임금명세서(기관 양식) A4 문서. 화면 미리보기와 인쇄가 같은 마크업을 쓴다.
  MVP 전용 부품 — components/ 가 아니라 features/ 에 두어 전역 이름이 생기지 않는다(페이지에서 직접 불러 쓴다).
-->
<script setup lang="ts">
import { hoursNum, hoursText, WEEKDAY_KO, weekdayOf, type DayLine, type PersonSheet } from './calc'

const props = defineProps<{
  kind: 'timesheet' | 'payslip'
  sheets: PersonSheet[]
  month: string
  orgName: string
  hourlyWage: number
  workContent: { am: string; pm: string }
  plannedAfter: string
  payDate: string
  births: Record<string, string | undefined>
}>()

/** 서식은 20줄. 평일이 20일을 넘는 달(22~23일)은 줄 높이를 줄여 한 장에 넣는다. 25줄을 넘으면 다음 장으로 */
const BASE_ROWS = 20
const MAX_ROWS = 25
const rowsOf = (p: PersonSheet) => Math.min(MAX_ROWS, Math.max(BASE_ROWS, p.lines.length))
const rowHeight = (p: PersonSheet) => `${Math.floor((24 * BASE_ROWS) / rowsOf(p))}pt`
const monthNum = computed(() => Number(props.month.slice(5)))
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}(${WEEKDAY_KO[weekdayOf(d)]})`
const won = (n: number) => (n ? n.toLocaleString('ko-KR') : '-')
const teamLabel = (t: string | null) => (t === 'am' ? '오전반' : t === 'pm' ? '오후반' : '')
const payDateText = computed(() => `${props.payDate}(${WEEKDAY_KO[weekdayOf(props.payDate)]})`)
const wage = computed(() => props.hourlyWage.toLocaleString('ko-KR'))

function timeText(l: DayLine) {
  if (l.kind === 'absent') return '/'
  if (l.kind === 'excused') return '인정 결석'
  if (l.kind === 'unknown') return '확인 필요'
  return `${l.inTime}~${l.outTime}`
}
function pagesOf(p: PersonSheet) {
  const pages: DayLine[][] = []
  const n = rowsOf(p)
  for (let i = 0; i < Math.max(p.lines.length, 1); i += n) pages.push(p.lines.slice(i, i + n))
  return pages
}
const content = (l: DayLine | undefined) =>
  l && (l.kind === 'worked' || l.kind === 'planned') ? (l.team === 'am' ? props.workContent.am : props.workContent.pm) : ''
</script>

<template>
  <div class="ts-docs">
    <template v-if="kind === 'timesheet'">
      <template v-for="p in sheets" :key="p.directoryId">
        <article v-for="(pg, pi) in pagesOf(p)" :key="pi" class="ts-page">
          <h1 class="ts-title">( {{ monthNum }} )월 참여자 출근부</h1>
          <table class="ts-meta">
            <tbody>
              <tr>
                <td>사업단명：{{ orgName }}</td>
                <td>참여자 성명：<b>{{ p.name }}</b></td>
                <td class="r">{{ teamLabel(p.team) }}<span v-if="pagesOf(p).length > 1"> ({{ pi + 1 }}/{{ pagesOf(p).length }})</span></td>
              </tr>
            </tbody>
          </table>
          <table class="ts-grid" :style="{ '--ts-row': rowHeight(p) }">
            <thead>
              <tr>
                <th rowspan="2" style="width: 7%">연번</th>
                <th rowspan="2" style="width: 13%">일자</th>
                <th rowspan="2" style="width: 22%">시간</th>
                <th rowspan="2">근무내용</th>
                <th colspan="2">확 인</th>
              </tr>
              <tr><th style="width: 13%">참여자</th><th style="width: 13%">담당자</th></tr>
            </thead>
            <tbody>
              <tr v-for="i in rowsOf(p)" :key="i" :class="{ planned: pg[i - 1]?.kind === 'planned', unknown: pg[i - 1]?.kind === 'unknown' }">
                <td>{{ pi * rowsOf(p) + i }}</td>
                <td>{{ pg[i - 1] ? md(pg[i - 1]!.date) : '/' }}</td>
                <td>
                  <template v-if="pg[i - 1]"><span v-if="pg[i - 1]!.kind === 'planned'">(예정) </span>{{ timeText(pg[i - 1]!) }}</template>
                </td>
                <td>{{ content(pg[i - 1]) }}</td>
                <td class="sign">{{ pg[i - 1]?.kind === 'planned' ? '근무 후 서명' : '' }}</td>
                <td class="sign">{{ pg[i - 1]?.kind === 'planned' ? '근무 후 서명' : '' }}</td>
              </tr>
            </tbody>
          </table>
          <table v-if="pi === pagesOf(p).length - 1" class="ts-foot">
            <tbody>
              <tr>
                <td rowspan="2" style="width: 12%">근무<br />결과</td>
                <td class="l">출근(시간)　<b>{{ p.workedDays }}일 / {{ hoursText(p.minutes) }}</b><template v-if="p.plannedDays">　· 예정 {{ p.plannedDays }}일 / {{ hoursText(p.plannedMinutes) }}</template></td>
                <td rowspan="2" style="width: 28%" class="l">담당자 :</td>
              </tr>
              <tr><td class="l">결근　{{ p.absentDays }}일</td></tr>
            </tbody>
          </table>
          <p class="ts-note">
            ※ 참여자는 매 근무 시 자필 서명(또는 지장), 담당자는 주 1회 이상 확인 서명. 지각·조퇴는 실제 시각, 결근은 「/」.
            <template v-if="p.plannedDays">「(예정)」 줄은 {{ plannedAfter }} 다음 날부터의 근무 예정이며 근무한 날 서명합니다.</template>
          </p>
        </article>
      </template>
    </template>

    <template v-else>
      <article v-for="(p, idx) in sheets" :key="p.directoryId" class="ts-page">
        <table class="ps-top"><tbody><tr><td class="ps-title">임 금 명 세 서</td><td class="ps-month">월<br /><b>{{ monthNum }}</b></td></tr></tbody></table>
        <p class="ps-date">지급일 {{ payDateText }}　·　연번 {{ idx + 1 }}</p>
        <table class="ps-grid">
          <tbody>
            <tr><th>성명</th><td>{{ p.name }}</td><th>생년월일</th><td>{{ births[p.directoryId] ?? '' }}</td></tr>
            <tr><th>사업단명</th><td>{{ orgName }}</td><th>사업유형</th><td>공동체사업단</td></tr>
          </tbody>
        </table>
        <table class="ps-grid">
          <tbody>
            <tr><th colspan="4" class="sec">세부 내역</th></tr>
            <tr><th colspan="2">지 급</th><th colspan="2">공 제</th></tr>
            <tr><th>임금 항목</th><th>지급 금액</th><th>공제 항목</th><th>공제 금액</th></tr>
            <tr><td>임금</td><td class="r">{{ won(p.pay.base) }}</td><td>건강보험료</td><td class="r">{{ won(p.pay.health) }}</td></tr>
            <tr><td>노동절 수당</td><td class="r">{{ won(p.pay.holiday) }}</td><td>고용보험료</td><td class="r">{{ won(p.pay.employment) }}</td></tr>
            <tr><td>야간수당</td><td class="r">{{ won(p.pay.night) }}</td><td>기타공제</td><td class="r">{{ won(p.pay.other) }}</td></tr>
            <tr><td>교육 및 간담회 수당</td><td class="r">{{ won(p.pay.education) }}</td><td>-</td><td class="r">-</td></tr>
            <tr><th>지급액 계</th><td class="r b">{{ won(p.pay.gross) }}</td><th>공제액 계</th><td class="r b">{{ won(p.pay.deduction) }}</td></tr>
            <tr><td colspan="2" /><th>실수령액</th><td class="r b net">{{ won(p.pay.net) }}</td></tr>
          </tbody>
        </table>
        <table class="ps-grid">
          <tbody>
            <tr><th>근무일수</th><th>총 근무시간</th><th>교육시간</th><th>지급액</th></tr>
            <tr>
              <td>{{ p.workedDays + p.plannedDays }}일<span v-if="p.plannedDays" class="small"> (예정 {{ p.plannedDays }}일 포함)</span></td>
              <td>{{ hoursText(p.minutes + p.plannedMinutes) }}</td>
              <td>{{ hoursText(p.educationMinutes) }}</td>
              <td class="r">{{ won(p.pay.gross) }}</td>
            </tr>
          </tbody>
        </table>
        <table class="ps-grid">
          <tbody>
            <tr><th colspan="3" class="sec">계산 방법</th></tr>
            <tr><th style="width: 26%">구분</th><th>산출식 또는 산출방법</th><th style="width: 20%">지급액</th></tr>
            <tr><td>근무금액</td><td>{{ hoursNum(p.minutes + p.plannedMinutes) }}시간 × {{ wage }}원 (원 미만 절사)</td><td class="r">{{ won(p.pay.base) }}</td></tr>
            <tr><td>노동절 수당</td><td>{{ p.pay.holiday ? '(주 소정 근로시간/40) × 8 × 시급' : '-' }}</td><td class="r">{{ won(p.pay.holiday) }}</td></tr>
            <tr><td>야간수당(오전 6시 이전)</td><td>{{ p.pay.night ? '야간 근로시간 × 시급 × 0.5' : '-' }}</td><td class="r">{{ won(p.pay.night) }}</td></tr>
            <tr><td>교육 및 간담회 수당</td><td>{{ p.educationMinutes ? `${hoursNum(p.educationMinutes)}시간 × ${wage}원` : '-' }}</td><td class="r">{{ won(p.pay.education) }}</td></tr>
          </tbody>
        </table>
        <p v-if="p.plannedDays" class="ts-note">※ {{ plannedAfter }} 다음 날부터 {{ p.plannedDays }}일은 근무 예정 기준입니다. 실제 근무와 다르면 다음 달에 정산합니다.</p>
        <p class="ps-thanks">서대문시니어클럽　귀하의 노고에 진심으로 감사드립니다.</p>
      </article>
    </template>
  </div>
</template>

<style>
.ts-docs { font-family: 'Noto Sans KR', sans-serif; color: #111; font-size: 10.5pt; line-height: 1.35; }
.ts-docs .ts-page { background: #fff; width: 186mm; min-height: 263mm; padding: 0; box-sizing: border-box; }
.ts-docs table { width: 100%; border-collapse: collapse; }
.ts-docs .ts-title { text-align: center; font-size: 17pt; font-weight: 700; margin: 0 0 8pt; letter-spacing: 1pt; }
.ts-docs .ts-meta td { padding: 3pt 2pt 6pt; }
.ts-docs .ts-grid th, .ts-docs .ts-grid td, .ts-docs .ts-foot td, .ts-docs .ps-grid th, .ts-docs .ps-grid td {
  border: 1px solid #222; padding: 3.5pt 4pt; text-align: center;
}
.ts-docs .ts-grid td { height: var(--ts-row, 24pt); }
.ts-docs th { background: #f1f1f1; font-weight: 600; }
.ts-docs .planned td { color: #666; background: #f5f5f5; }
.ts-docs .unknown td { color: #b42318; }
.ts-docs .sign { font-size: 7.5pt; color: #999; }
.ts-docs .ts-foot { margin-top: -1px; }
.ts-docs .l { text-align: left !important; }
.ts-docs .r { text-align: right !important; }
.ts-docs .b { font-weight: 700; }
.ts-docs .ts-note { font-size: 8pt; margin-top: 6pt; color: #333; }
.ts-docs .ps-top td { border: 2px solid #111; }
.ts-docs .ps-title { font-size: 21pt; font-weight: 700; letter-spacing: 6pt; text-align: center; padding: 12pt; }
.ts-docs .ps-month { width: 15%; text-align: center; }
.ts-docs .ps-date { text-align: right; margin: 4pt 0; }
.ts-docs .ps-grid { margin-top: 6pt; }
.ts-docs .sec { font-size: 11.5pt; }
.ts-docs .net { background: #dcefff; }
.ts-docs .small { font-size: 7.5pt; }
.ts-docs .ps-thanks { margin-top: 14pt; text-align: right; font-weight: 700; }
@media print {
  .ts-docs .ts-page { width: auto; min-height: 0; page-break-after: always; break-after: page; }
}
</style>
