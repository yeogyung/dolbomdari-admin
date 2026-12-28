<!--
  임금명세서 인쇄 — 기관 「급여명세서」 엑셀 서식(xlsxTemplate.ts)과 같은 모양으로 그린다.
  칸 너비·줄 높이·글꼴·테두리·바탕색·여백은 서식에 적힌 값이다. 서식에 없는 문구를 더하지 않는다. 값은 엑셀(xlsx.ts)과 같다.
-->
<script setup lang="ts">
import { fitPt, hoursText, WEEKDAY_KO, weekdayOf, type PersonSheet } from './calc'
import logo from './payslipLogo.png'

const props = defineProps<{
  sheets: PersonSheet[]
  month: string
  orgName: string
  hourlyWage: number
  payDate: string
  births: Record<string, string | undefined>
}>()
/** 서식의 열 너비(pt) */
const COLS = [53.3, 69.3, 102, 95.3, 73.3, 68]
const monthNum = computed(() => Number(props.month.slice(5)))
const payDateText = computed(() => `${props.payDate.replaceAll('-', '/')}(${WEEKDAY_KO[weekdayOf(props.payDate)]})`)
const wage = computed(() => `${props.hourlyWage.toLocaleString('ko-KR')}원`)
const won = (n: number) => (n ? n.toLocaleString('ko-KR') : '-')
const hours = (p: PersonSheet) => hoursText(p.minutes + p.plannedMinutes)
/** 서식의 「셀에 맞춤」 — 칸보다 긴 글은 한 줄에 들어가게 줄인다 */
const fit = (text: string, width: number) => ({ fontSize: `${Math.min(10, fitPt(text, width - 6, 14))}pt` })
</script>

<template>
  <div>
    <article v-for="p in sheets" :key="p.directoryId" class="pf-page">
      <table class="pf-table">
        <colgroup><col v-for="(w, i) in COLS" :key="i" :style="{ width: `${w}pt` }" /></colgroup>
        <tbody>
          <tr style="height: 16.5pt"><td colspan="5" rowspan="2" class="pf-title pf-line pf-side">임 금 명 세 서</td><td class="pf-month">월</td></tr>
          <tr style="height: 42pt"><td class="pf-month pf-line">{{ monthNum }}</td></tr>
          <tr style="height: 27.75pt"><td colspan="6" class="pf-date pf-line">{{ payDateText }}</td></tr>
          <tr style="height: 23.1pt">
            <td>성명</td>
            <td colspan="2" :style="fit(p.name, 171.3)">{{ p.name }}</td>
            <td>생년월일</td>
            <td colspan="2">{{ births[p.directoryId] ?? '' }}</td>
          </tr>
          <tr style="height: 23.1pt">
            <td>사업단명</td>
            <td colspan="2" :style="fit(orgName, 171.3)">{{ orgName }}</td>
            <td>사업유형</td>
            <td colspan="2">공동체사업단</td>
          </tr>
          <tr style="height: 19.5pt"><td colspan="6" class="pf-sec">세부 내역</td></tr>
          <tr style="height: 20.25pt" class="pf-pre"><td colspan="3">{{ '지   급' }}</td><td colspan="3">{{ '공   제' }}</td></tr>
          <tr style="height: 24.95pt" class="pf-b"><td colspan="2">임금 항목</td><td>지급 금액</td><td>공제 항목</td><td colspan="2">공제 금액</td></tr>
          <tr style="height: 21.95pt">
            <td rowspan="4" class="pf-every">매 월<br />지 급</td>
            <td>임금</td><td class="pf-won">{{ won(p.pay.base) }}</td><td>건강보험료</td><td colspan="2" class="pf-won">{{ won(p.pay.health) }}</td>
          </tr>
          <tr style="height: 21.95pt"><td>노동절 수당</td><td class="pf-won">{{ won(p.pay.holiday) }}</td><td>고용보험료</td><td colspan="2" class="pf-won">{{ won(p.pay.employment) }}</td></tr>
          <tr style="height: 21.95pt"><td>야간수당</td><td class="pf-won">{{ won(p.pay.night) }}</td><td>기타공제</td><td colspan="2" class="pf-won">{{ won(p.pay.other) }}</td></tr>
          <tr style="height: 21.95pt"><td style="font-size: 7.5pt; white-space: nowrap">교육 및 간담회 수당</td><td class="pf-won">{{ won(p.pay.education) }}</td><td>-</td><td colspan="2" class="pf-won">-</td></tr>
          <tr style="height: 21.95pt" class="pf-b"><td colspan="2">지급액 계</td><td class="pf-won">{{ won(p.pay.gross) }}</td><td>공제액 계</td><td colspan="2" class="pf-won">{{ won(p.pay.deduction) }}</td></tr>
          <tr style="height: 21.95pt" class="pf-b"><td colspan="3" class="pf-line" /><td class="pf-line">실수령액</td><td colspan="2" class="pf-won pf-net pf-line">{{ won(p.pay.net) }}</td></tr>
          <tr style="height: 17.25pt" class="pf-b pf-gray"><td colspan="2" class="pf-line">근무일수</td><td class="pf-line">총 근무시간</td><td class="pf-line">교육시간</td><td colspan="2" class="pf-line">지급액</td></tr>
          <tr style="height: 27pt" class="pf-b">
            <td colspan="2" class="pf-line">{{ p.workedDays + p.plannedDays }}일</td>
            <td class="pf-line">{{ hours(p) }}</td>
            <td class="pf-line">{{ hoursText(p.educationMinutes) }}</td>
            <td colspan="2" class="pf-won pf-line">{{ won(p.pay.net) }}</td>
          </tr>
          <tr style="height: 21pt"><td colspan="6" class="pf-sec pf-line">계산 방법</td></tr>
          <tr style="height: 24pt" class="pf-b"><td colspan="2" class="pf-line">구분</td><td colspan="2" class="pf-line">산출식 또는 산출방법</td><td colspan="2" class="pf-line">지급액</td></tr>
          <tr style="height: 24pt"><td colspan="2">근무금액</td><td colspan="2">{{ hours(p) }} * {{ wage }}</td><td colspan="2" class="pf-won pf-b">{{ won(p.pay.base) }}</td></tr>
          <tr style="height: 24pt"><td colspan="2">노동절 수당</td><td colspan="2">{{ p.pay.holiday ? '(주 소정 근로시간/40) * 8 * 시급' : '-' }}</td><td colspan="2" class="pf-won pf-b">{{ won(p.pay.holiday) }}</td></tr>
          <tr style="height: 24pt"><td colspan="2">야간수당(오전 6시 이전)</td><td colspan="2">{{ p.pay.night ? '야간 근로시간 * 시급 * 0.5' : '-' }}</td><td colspan="2" class="pf-won pf-b">{{ won(p.pay.night) }}</td></tr>
          <tr style="height: 24pt"><td colspan="2">교육 및 간담회 수당</td><td colspan="2">{{ p.educationMinutes ? `${hoursText(p.educationMinutes)} * ${wage}` : '-' }}</td><td colspan="2" class="pf-won pf-b">{{ won(p.pay.education) }}</td></tr>
        </tbody>
      </table>
      <div class="pf-foot"><img :src="logo" alt="" />귀하의 노고에 진심으로 감사드립니다.</div>
    </article>
  </div>
</template>

<style src="./payslipForm.css" />
