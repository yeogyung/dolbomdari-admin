<!--
  출근부 인쇄 — 기관 한글 서식(서식 5-6호, hwpxTemplate.ts)과 같은 모양으로 그린다.
  칸 너비·줄 높이·글꼴·글자 크기·테두리·여백은 한글 서식에 적힌 값이다. 서식에 없는 문구를 더하지 않는다.
  채우는 내용은 한글 파일(hwpx.ts)과 같은 함수를 쓴다.
-->
<script setup lang="ts">
import { docContent, docHours, docMd, docNote, docPages, docRowHeight, docTimeText, fitHeadPt, fitPt, type PersonSheet } from './calc'
import logo from './formLogo.png'

const props = defineProps<{
  sheets: PersonSheet[]
  month: string
  orgName: string
  workContent: { am: string; pm: string }
}>()
const monthNum = computed(() => Number(props.month.slice(5)))
/** 서식의 칸 너비(pt) */
const COLS = [35.13, 56.99, 141.89, 121.64, 117.15, 60.55]
const pages = computed(() =>
  props.sheets.flatMap((p) => {
    const { rows, chunks } = docPages(p)
    return chunks.map((lines, i) => ({
      p,
      rows,
      no: i * rows,
      last: i === chunks.length - 1,
      height: docRowHeight(rows) / 100,
      note: docNote(i, chunks.length),
      cells: Array.from({ length: rows }, (_, r) => {
        const l = lines[r]
        return { date: l ? docMd(l.date) : '/', time: l ? docTimeText(l) : '', work: l ? docContent(l, props.workContent) : '' }
      }),
    }))
  }),
)
/** 칸보다 긴 글은 글자를 줄여 줄 높이 안에 넣는다 — 표가 길어지면 한 사람이 두 장이 된다 */
const fit = (text: string, col: number, height: number) => ({ fontSize: `${fitPt(text, COLS[col]! - 7, height - 3)}pt` })
/** 머리줄은 한 줄이라 긴 이름은 글자를 줄여 칸 안에 넣는다 */
const width = (from: number, to: number) => COLS.slice(from, to).reduce((a, w) => a + w, 0) - 7
const fitHead = (text: string, w: number) => ({ fontSize: `${fitHeadPt(text, w)}pt` })
</script>

<template>
  <div>
    <article v-for="pg in pages" :key="`${pg.p.directoryId}-${pg.no}`" class="af-page">
      <h1 class="af-title">( {{ monthNum }} )월 참여자 출근부</h1>
      <table class="af-table">
        <colgroup><col v-for="(w, i) in COLS" :key="i" :style="{ width: `${w}pt` }" /></colgroup>
        <tbody>
          <tr style="height: 26.95pt">
            <td colspan="4" class="af-head af-dash"><span :style="fitHead(`사업단명：${orgName}`, width(0, 4))">사업단명：{{ orgName }}</span></td>
            <td colspan="2" class="af-head"><span :style="fitHead(`참여자 성명: ${pg.p.name}`, width(4, 6))">참여자 성명: {{ pg.p.name }}</span></td>
          </tr>
          <tr style="height: 23.86pt">
            <td rowspan="2"><span>연번</span></td>
            <td rowspan="2"><span>일자</span></td>
            <td rowspan="2"><span>시간</span></td>
            <td rowspan="2"><span>근무내용</span></td>
            <td colspan="2"><span class="whitespace-pre">{{ '확     인' }}</span></td>
          </tr>
          <tr style="height: 23.86pt">
            <td><span>참여자</span></td>
            <td><span>담당자</span></td>
          </tr>
          <tr v-for="(c, i) in pg.cells" :key="i" :style="{ height: `${pg.height}pt` }">
            <td><span>{{ pg.no + i + 1 }}</span></td>
            <td><span>{{ c.date }}</span></td>
            <td><span :style="fit(c.time, 2, pg.height)">{{ c.time }}</span></td>
            <td><span :style="fit(c.work, 3, pg.height)">{{ c.work }}</span></td>
            <td />
            <td />
          </tr>
          <tr class="af-bold" style="height: 25.42pt">
            <td colspan="2"><span>비 고</span></td>
            <td colspan="4" class="af-note"><span>{{ pg.note }}</span></td>
          </tr>
          <tr class="af-bold" style="height: 23.86pt">
            <td colspan="2" rowspan="2"><span>근무<br />결과</span></td>
            <td><span>출근(시간)</span></td>
            <td><span :style="fit(docHours(pg.p), 3, 23.86)">{{ pg.last ? docHours(pg.p) : '' }}</span></td>
            <td colspan="2" rowspan="2" class="af-left"><span>담당자 : </span></td>
          </tr>
          <tr class="af-bold" style="height: 22.19pt">
            <td><span>결근</span></td>
            <td><span>{{ pg.last ? `${pg.p.absentDays}일` : '' }}</span></td>
          </tr>
        </tbody>
      </table>
      <img :src="logo" alt="" class="af-logo" />
    </article>
  </div>
</template>

<style src="./attendanceForm.css" />
