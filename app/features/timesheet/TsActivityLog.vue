<!--
  활동일지(공익활동) A4 — 기관이 쓰는 「찾아가는도시락 ( 12월 ) 활동일지」 양식을 따라 그린다. 한 사람 한 장, 20줄.
  서명·도장 칸은 비워 둔다(인쇄한 뒤 받는다).
-->
<script setup lang="ts">
import { WEEKDAY_KO, weekdayOf } from './calc'
import { ACTIVITY_ROWS, hoursLabel, signerName, type ActivityPlan, type ActivitySheet } from './activityLog'

const props = defineProps<{
  sheets: ActivitySheet[]
  month: string
  orgName: string
  siteName: string
  plan: ActivityPlan
}>()
const monthNum = computed(() => Number(props.month.slice(5)))
const year = computed(() => props.month.slice(0, 4))
const md = (d: string) => `${d.slice(5, 7)}/${d.slice(8)}(${WEEKDAY_KO[weekdayOf(d)]})`
const rowHeight = (p: ActivitySheet) => `${Math.floor((27 * ACTIVITY_ROWS) / Math.max(ACTIVITY_ROWS, p.rows.length))}pt`
</script>

<template>
  <div class="al-docs">
    <article v-for="p in sheets" :key="p.directoryId" class="al-page" :style="{ '--al-row': rowHeight(p) }">
      <h1 class="al-title"><span>{{ orgName }} ( {{ monthNum }}월 ) 활동일지</span></h1>
      <table class="al-meta">
        <tbody>
          <tr>
            <th>참여자</th>
            <td class="al-name">{{ p.name }}</td>
            <th>수요처</th>
            <td>{{ siteName }}<br />{{ plan.client }}</td>
            <th>담당자</th>
            <td>{{ plan.manager }}<br />{{ plan.managerTel }}</td>
          </tr>
        </tbody>
      </table>
      <table class="al-grid">
        <colgroup>
          <col style="width: 5.5%" /><col style="width: 12%" /><col style="width: 8.5%" /><col style="width: 8.5%" /><col style="width: 9%" />
          <col style="width: 15%" /><col style="width: 15%" /><col style="width: 14%" /><col style="width: 12.5%" />
        </colgroup>
        <thead>
          <tr>
            <th rowspan="2">연<br />번</th>
            <th rowspan="2">활동일</th>
            <th colspan="2">활동시간</th>
            <th class="al-total">{{ hoursLabel(p.minutes) }}&nbsp;&nbsp;H</th>
            <th rowspan="2">활동내용</th>
            <th rowspan="2">활동장소</th>
            <th rowspan="2" class="al-sign">참여자<br />서명</th>
            <th rowspan="2">수요처<br />담당자<br />서명</th>
          </tr>
          <tr><th>시작</th><th>종료</th><th>총시간</th></tr>
        </thead>
        <tbody>
          <tr v-for="r in p.rows" :key="r.no">
            <td>{{ r.no }}</td>
            <td>{{ r.date ? md(r.date) : '' }}</td>
            <td>{{ r.start }}</td>
            <td>{{ r.end }}</td>
            <td>{{ r.date ? `${hoursLabel(r.minutes)}\u00A0\u00A0H` : '' }}</td>
            <td>{{ r.content }}</td>
            <td class="al-place">{{ r.place }}</td>
            <td v-if="r.label" colspan="2" class="al-sign al-event">{{ r.label }}</td>
            <template v-else><td class="al-sign" /><td /></template>
          </tr>
        </tbody>
      </table>
      <table class="al-foot">
        <tbody>
          <tr>
            <td style="width: 21%">안전사고발생</td>
            <td style="width: 17%">유&nbsp;&nbsp;/&nbsp;&nbsp;무</td>
            <td style="width: 34%" class="l">발생일자 : {{ year }}.&nbsp;&nbsp;&nbsp;&nbsp;.&nbsp;&nbsp;&nbsp;&nbsp;.</td>
            <td class="l">내용 :</td>
          </tr>
        </tbody>
      </table>
      <div class="al-confirm">
        <p>※ 활동 내역이 사실과 틀림없음을 확인하였으며,<br />&nbsp;&nbsp;&nbsp;추후 보조금 부정수급으로 인한 제재 등의 조치에 동의합니다. <span class="al-box" /></p>
        <table>
          <tbody><tr><th>담당자<br />서명</th><td>{{ signerName(plan.manager) }}</td></tr></tbody>
        </table>
      </div>
    </article>
  </div>
</template>

<style>
.al-docs { font-family: 'Noto Serif KR', 'Batang', 'AppleMyungjo', serif; color: #111; font-size: 10.5pt; line-height: 1.3; }
.al-docs .al-page { background: #fff; width: 186mm; min-height: 263mm; box-sizing: border-box; }
/* 100% 로 두면 인쇄할 때 오른쪽 끝 선이 잘린다 */
.al-docs table { width: calc(100% - 2px); border-collapse: collapse; table-layout: fixed; }
.al-docs .al-title { text-align: center; font-size: 19pt; font-weight: 700; margin: 0 0 9pt; letter-spacing: 1pt; }
.al-docs .al-title span { display: inline-block; padding: 0 14pt 3pt; box-shadow: 0 1.5px 0 #111, 0 4px 0 #fff, 0 5.5px 0 #111; }
.al-docs th, .al-docs td { border: 1px solid #222; padding: 3pt 3pt; text-align: center; font-weight: 400; }
.al-docs .al-meta { margin-bottom: 4pt; }
.al-docs .al-meta th { width: 11%; font-size: 12pt; }
.al-docs .al-meta td { font-size: 12pt; padding: 5pt 3pt; }
.al-docs .al-meta .al-name { width: 16%; font-size: 17pt; font-weight: 700; letter-spacing: 5pt; }
.al-docs .al-grid th { font-weight: 700; font-size: 11.5pt; }
.al-docs .al-grid .al-total { font-weight: 400; }
.al-docs .al-grid td { height: var(--al-row, 27pt); }
.al-docs .al-place { font-size: 9.5pt; }
.al-docs .al-sign { background: #fdf6e3; }
.al-docs .al-event { color: #c0392b; font-size: 13pt; letter-spacing: -0.5pt; }
.al-docs .al-foot { margin-top: -1px; }
.al-docs .al-foot td { font-size: 12pt; padding: 5pt 6pt; }
.al-docs .l { text-align: left !important; }
.al-docs .al-confirm { margin-right: 2px; display: flex; align-items: flex-start; justify-content: space-between; gap: 10pt; margin-top: 7pt; }
.al-docs .al-confirm p { margin: 2pt 0 0; font-size: 9.5pt; line-height: 1.7; }
.al-docs .al-confirm table { width: 37%; flex: none; }
.al-docs .al-confirm th { width: 30%; font-size: 10.5pt; }
.al-docs .al-confirm td { font-size: 12pt; letter-spacing: 5pt; height: 30pt; }
.al-docs .al-box { display: inline-block; width: 10pt; height: 10pt; border: 1px solid #222; vertical-align: -1pt; }
@media print {
  .al-docs .al-page { width: auto; min-height: 0; }
  .al-docs .al-page:not(:last-child) { break-after: page; }
  .al-docs .al-sign, .al-docs th { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}
</style>
