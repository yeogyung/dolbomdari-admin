/*
  활동일지 한글 파일(.hwpx) — 기관 원본 파일이 없어 표를 직접 그린다(인쇄용 TsActivityLog.vue 와 같은 배치).
  글꼴·쪽 설정은 출근부 서식(hwpxTemplate.ts)의 것을 빌려 쓰고, 필요한 글자 모양·칸 테두리만 덧붙인다.
  한 사람 = 한 쪽. 표 네 개: 참여자 정보 / 날짜별 활동 / 안전사고 / 확인 문구와 담당자 서명.
*/
import { WEEKDAY_KO, weekdayOf } from './calc'
import { ACTIVITY_ROWS, hoursLabel, signerName, type ActivityPlan, type ActivitySheet } from './activityLog'
import { zipStore } from './hwpx'

export interface ActivityHwpxInput {
  sheets: ActivitySheet[]
  month: string // YYYY-MM
  orgName: string
  siteName: string
  plan: ActivityPlan
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const md = (d: string) => `${d.slice(5, 7)}/${d.slice(8)}(${WEEKDAY_KO[weekdayOf(d)]})`

// 덧붙이는 글자 모양(출근부 서식에는 0~25 가 있다)
const CH = { body: 26, head: 27, title: 28, name: 29, event: 30, small: 31, meta: 32 } as const
// 덧붙이는 칸 테두리(서식에는 1~19) — 20: 서명 칸(옅은 노랑 바탕)
const BF = { none: 1, line: 10, sign: 20 } as const
const PARA = { center: 28, left: 27, table: 14 } as const
const WIDTH = 53500

/** 출근부 서식의 header.xml 에 활동일지용 글자 모양 7개·칸 테두리 1개를 더한다 */
export function patchHeader(header: string): string {
  const base = header.match(/<hh:charPr id="0"[\s\S]*?<\/hh:charPr>/)?.[0]
  const line = header.match(/<hh:borderFill id="10"[\s\S]*?<\/hh:borderFill>/)?.[0]
  if (!base || !line) throw new Error('한글 서식에서 기본 글자 모양을 찾지 못했습니다')
  const ch = (id: number, height: number, o: { bold?: boolean; color?: string; underline?: boolean; spacing?: number } = {}) => {
    let x = base.replace('id="0" height="1000"', `id="${id}" height="${height}"`)
    if (o.color) x = x.replace('textColor="#000000"', `textColor="${o.color}"`)
    if (o.spacing) x = x.replace(/<hh:spacing [^>]*\/>/, (m) => m.replace(/="0"/g, `="${o.spacing}"`))
    if (o.bold) x = x.replace('<hh:underline ', '<hh:bold/><hh:underline ')
    if (o.underline) x = x.replace('<hh:underline type="NONE" shape="SOLID"', '<hh:underline type="BOTTOM" shape="DOUBLE_SLIM"')
    return x
  }
  const chars = [
    ch(CH.body, 1050),
    ch(CH.head, 1150, { bold: true }),
    ch(CH.title, 1900, { bold: true, underline: true }),
    ch(CH.name, 1700, { bold: true, spacing: 30 }),
    ch(CH.event, 1300, { color: '#C0392B' }),
    ch(CH.small, 950),
    ch(CH.meta, 1200),
  ].join('')
  const sign = line
    .replace('id="10"', `id="${BF.sign}"`)
    .replace('</hh:borderFill>', '<hc:fillBrush><hc:winBrush faceColor="#FDF6E3" hatchColor="#FF000000" alpha="0"/></hc:fillBrush></hh:borderFill>')
  return header
    .replace(/<hh:charProperties itemCnt="(\d+)"/, (_m, n) => `<hh:charProperties itemCnt="${Number(n) + 7}"`)
    .replace('</hh:charProperties>', `${chars}</hh:charProperties>`)
    .replace(/<hh:borderFills itemCnt="(\d+)"/, (_m, n) => `<hh:borderFills itemCnt="${Number(n) + 1}"`)
    .replace('</hh:borderFills>', `${sign}</hh:borderFills>`)
}

interface Cell {
  /** 줄마다 글자(빈 배열이면 빈 칸) */
  text: string | string[]
  w: number
  ch?: number
  bf?: number
  cs?: number
  rs?: number
  left?: boolean
}
const para = (text: string, ch: number, pp: number) =>
  `<hp:p id="2147483648" paraPrIDRef="${pp}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="${ch}">${text ? `<hp:t>${esc(text)}</hp:t>` : ''}</hp:run></hp:p>`
function tc(c: Cell, col: number, row: number, h: number): string {
  const lines = Array.isArray(c.text) ? c.text : [c.text]
  const pp = c.left ? PARA.left : PARA.center
  return (
    `<hp:tc name="" header="0" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="${c.bf ?? BF.line}">` +
    '<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">' +
    lines.map((t) => para(t, c.ch ?? CH.body, pp)).join('') +
    `</hp:subList><hp:cellAddr colAddr="${col}" rowAddr="${row}"/><hp:cellSpan colSpan="${c.cs ?? 1}" rowSpan="${c.rs ?? 1}"/>` +
    `<hp:cellSz width="${c.w}" height="${h * (c.rs ?? 1)}"/><hp:cellMargin left="141" right="141" top="141" bottom="141"/></hp:tc>`
  )
}
/** rows: 줄마다 [칸, 열 번호]. 합쳐져 가려진 칸은 넣지 않는다 */
function table(id: number, cols: number, rows: { h: number; cells: [Cell, number][] }[]): string {
  const height = rows.reduce((a, r) => a + r.h, 0)
  return (
    `<hp:tbl id="${id}" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="NONE" repeatHeader="0" rowCnt="${rows.length}" colCnt="${cols}" cellSpacing="0" borderFillIDRef="5" noAdjust="0">` +
    `<hp:sz width="${WIDTH}" widthRelTo="ABSOLUTE" height="${height}" heightRelTo="ABSOLUTE" protect="0"/>` +
    '<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>' +
    '<hp:outMargin left="0" right="0" top="0" bottom="0"/><hp:inMargin left="140" right="140" top="140" bottom="140"/>' +
    rows.map((r, ri) => `<hp:tr>${r.cells.map(([c, col]) => tc(c, col, ri, r.h)).join('')}</hp:tr>`).join('') +
    '</hp:tbl>'
  )
}
const holder = (tbl: string, first = '') =>
  `<hp:p id="2147483648" paraPrIDRef="${PARA.table}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">${first}<hp:run charPrIDRef="${CH.small}">${tbl}<hp:t/></hp:run></hp:p>`

// 열 너비(합 53500)
const W_META = [5900, 8600, 5900, 14500, 5900, 12700] as const
const W_GRID = [2950, 6450, 4550, 4550, 4850, 8050, 8050, 7500, 6550] as const
const W_FOOT = [11300, 9100, 18200, 14900] as const
const W_SIGN = [33700, 6000, 13800] as const

/** 한 사람의 한 쪽. secRun: 문서 첫 쪽에만 넣는 구역 설정 */
function page(input: ActivityHwpxInput, p: ActivitySheet, n: number, secRun: string): string {
  const { plan } = input
  const id = 1300000000 + n * 10
  const title =
    `<hp:p id="${n === 0 ? 0 : 2147483648}" paraPrIDRef="${PARA.center}" styleIDRef="0" pageBreak="${n === 0 ? 0 : 1}" columnBreak="0" merged="0">${secRun}` +
    `<hp:run charPrIDRef="${CH.title}"><hp:t>${esc(`${input.orgName} ( ${Number(input.month.slice(5))}월 ) 활동일지`)}</hp:t></hp:run></hp:p>`
  const meta = table(id + 1, 6, [
    {
      h: 3700,
      cells: [
        [{ text: '참여자', w: W_META[0], ch: CH.meta }, 0],
        [{ text: p.name, w: W_META[1], ch: CH.name }, 1],
        [{ text: '수요처', w: W_META[2], ch: CH.meta }, 2],
        [{ text: [input.siteName, plan.client].filter(Boolean), w: W_META[3], ch: CH.meta }, 3],
        [{ text: '담당자', w: W_META[4], ch: CH.meta }, 4],
        [{ text: [plan.manager, plan.managerTel].filter(Boolean), w: W_META[5], ch: CH.meta }, 5],
      ],
    },
  ])
  const g = W_GRID
  const rowH = Math.min(2650, Math.floor((2650 * ACTIVITY_ROWS) / Math.max(ACTIVITY_ROWS, p.rows.length)))
  const head = (text: string | string[], w: number, o: Partial<Cell> = {}): Cell => ({ text, w, ch: CH.head, ...o })
  const grid = table(id + 2, 9, [
    {
      h: 2100,
      cells: [
        [head(['연', '번'], g[0], { rs: 2 }), 0],
        [head('활동일', g[1], { rs: 2 }), 1],
        [head('활동시간', g[2] + g[3], { cs: 2 }), 2],
        [{ text: `${hoursLabel(p.minutes)}  H`, w: g[4], ch: CH.meta }, 4],
        [head('활동내용', g[5], { rs: 2 }), 5],
        [head('활동장소', g[6], { rs: 2 }), 6],
        [head(['참여자', '서명'], g[7], { rs: 2, bf: BF.sign }), 7],
        [head(['수요처', '담당자', '서명'], g[8], { rs: 2 }), 8],
      ],
    },
    { h: 2100, cells: [[head('시작', g[2]), 2], [head('종료', g[3]), 3], [head('총시간', g[4]), 4]] },
    ...p.rows.map((r) => ({
      h: rowH,
      cells: [
        [{ text: String(r.no), w: g[0] }, 0],
        [{ text: r.date ? md(r.date) : '', w: g[1] }, 1],
        [{ text: r.start, w: g[2] }, 2],
        [{ text: r.end, w: g[3] }, 3],
        [{ text: r.date ? `${hoursLabel(r.minutes)}  H` : '', w: g[4] }, 4],
        [{ text: r.content, w: g[5] }, 5],
        [{ text: r.place, w: g[6], ch: CH.small }, 6],
        ...(r.label
          ? ([[{ text: r.label, w: g[7] + g[8], cs: 2, ch: CH.event, bf: BF.sign }, 7]] as [Cell, number][])
          : ([
              [{ text: '', w: g[7], bf: BF.sign }, 7],
              [{ text: '', w: g[8] }, 8],
            ] as [Cell, number][])),
      ] as [Cell, number][],
    })),
  ])
  const foot = table(id + 3, 4, [
    {
      h: 2500,
      cells: [
        [{ text: '안전사고발생', w: W_FOOT[0], ch: CH.meta }, 0],
        [{ text: '유  /  무', w: W_FOOT[1], ch: CH.meta }, 1],
        [{ text: ` 발생일자 : ${input.month.slice(0, 4)}.    .    .`, w: W_FOOT[2], ch: CH.meta, left: true }, 2],
        [{ text: ' 내용 :', w: W_FOOT[3], ch: CH.meta, left: true }, 3],
      ],
    },
  ])
  const sign = table(id + 4, 3, [
    {
      h: 3300,
      cells: [
        [{ text: ['※ 활동 내역이 사실과 틀림없음을 확인하였으며,', '   추후 보조금 부정수급으로 인한 제재 등의 조치에 동의합니다. □'], w: W_SIGN[0], ch: CH.small, bf: BF.none, left: true }, 0],
        [{ text: ['담당자', '서명'], w: W_SIGN[1] }, 1],
        [{ text: signerName(plan.manager).split('').join(' '), w: W_SIGN[2], ch: CH.meta }, 2],
      ],
    },
  ])
  const gap = para('', CH.small, PARA.table)
  return title + holder(meta) + holder(grid) + holder(foot) + gap + holder(sign)
}

/** 출근부 서식의 section0.xml 에서 머리(네임스페이스)와 구역 설정만 빌려 활동일지 본문을 만든다 */
export function buildActivitySection(templateSection: string, input: ActivityHwpxInput): string {
  const head = templateSection.slice(0, templateSection.indexOf('<hp:p '))
  const secRun = templateSection.match(/<hp:run charPrIDRef="\d+"><hp:secPr[\s\S]*?<\/hp:run>/)?.[0]
  if (!secRun) throw new Error('한글 서식에서 쪽 설정을 찾지 못했습니다')
  return head + input.sheets.map((p, n) => page(input, p, n, n === 0 ? secRun : '')).join('') + '</hs:sec>'
}

function b64(s: string): Uint8Array {
  const bin = atob(s)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/** 활동일지 .hwpx 파일 내용(바이트) */
export async function buildActivityHwpx(input: ActivityHwpxInput): Promise<Uint8Array> {
  const { TEXT_FILES, IMAGE1_PNG_BASE64 } = await import('./hwpxTemplate')
  const enc = new TextEncoder()
  const t = (name: string) => ({ name, data: enc.encode(TEXT_FILES[name]!) })
  return zipStore([
    { name: 'mimetype', data: enc.encode('application/hwp+zip') },
    t('version.xml'),
    { name: 'Contents/header.xml', data: enc.encode(patchHeader(TEXT_FILES['Contents/header.xml']!)) },
    { name: 'BinData/image1.png', data: b64(IMAGE1_PNG_BASE64) }, // 쓰지 않지만 서식의 목록(content.hpf)에 있어 그대로 둔다
    { name: 'Contents/section0.xml', data: enc.encode(buildActivitySection(TEXT_FILES['Contents/section0.xml']!, input)) },
    { name: 'Preview/PrvText.txt', data: enc.encode(input.sheets.map((p) => `${p.name} 활동일지`).join('\r\n')) },
    t('settings.xml'),
    t('META-INF/container.rdf'),
    t('Contents/content.hpf'),
    t('META-INF/container.xml'),
    t('META-INF/manifest.xml'),
  ])
}
