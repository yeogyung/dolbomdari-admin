/*
  출근부 한글 파일(.hwpx) 만들기 — 기관 원본 서식(hwpxTemplate.ts)의 표 칸만 채운다.
  hwpx 는 XML 파일 몇 개를 zip 으로 묶은 것이라 브라우저에서 바로 만든다(압축 없이 묶기만 해도 한글이 연다).
  한 사람 = 한 쪽(날짜 20줄). 20줄을 넘으면 같은 사람 쪽이 하나 더 붙는다.
*/
import { hoursText, type DayLine, type PersonSheet } from './calc'

export interface HwpxInput {
  sheets: PersonSheet[]
  month: string // YYYY-MM
  orgName: string
  workContent: { am: string; pm: string }
  plannedAfter: string // 이 날 다음부터 근무 예정
}

const BASE_ROWS = 20 // 기관 서식의 줄 수
const MAX_ROWS = 25 // 한 장에 넣는 최대 줄 수(줄 높이를 줄여 맞춘다)
const FIRST_ROW = 3 // 표에서 1번 줄의 행 번호

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
/** 일자 칸이 좁아(서식 그대로) 요일 없이 월/일만 */
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`

/** 표의 (행, 열) 칸 글자를 바꾼다. 칸에 글자가 여럿이면 마지막 것만 바꾸고 나머지는 비운다. */
export function setCell(xml: string, row: number, col: number, text: string): string {
  const addr = `<hp:cellAddr colAddr="${col}" rowAddr="${row}"/>`
  const at = xml.indexOf(addr)
  if (at < 0) throw new Error(`출근부 서식에 ${row}행 ${col}열 칸이 없습니다`)
  const start = xml.lastIndexOf('<hp:tc ', at)
  const end = xml.indexOf('</hp:tc>', at) + '</hp:tc>'.length
  let tc = xml.slice(start, end)
  // 글자가 바뀌면 줄 배치 정보가 맞지 않으므로 지운다(한글이 열 때 다시 계산)
  tc = tc.replace(/<hp:linesegarray>[\s\S]*?<\/hp:linesegarray>/g, '')
  const ts = [...tc.matchAll(/<hp:t>[^<]*<\/hp:t>|<hp:t\/>/g)]
  if (ts.length) {
    let i = 0
    tc = tc.replace(/<hp:t>[^<]*<\/hp:t>|<hp:t\/>/g, () => (++i === ts.length ? `<hp:t>${esc(text)}</hp:t>` : '<hp:t/>'))
  } else {
    tc = tc.replace(/<hp:run charPrIDRef="(\d+)"\/>/, (_m, id) => `<hp:run charPrIDRef="${id}"><hp:t>${esc(text)}</hp:t></hp:run>`)
  }
  return xml.slice(0, start) + tc + xml.slice(end)
}

/**
 * 날짜 줄을 20줄에서 n줄(최대 25)로 늘린다 — 평일이 20일을 넘는 달에도 1인 1장이 되게.
 * 마지막 날짜 줄을 복사해 붙이고, 그 아래 줄(비고·근무 결과)의 행 번호를 밀고, 날짜 줄 높이를 줄여 표 전체 높이를 지킨다.
 */
export function growRows(page: string, n: number): string {
  const extra = n - BASE_ROWS
  if (extra <= 0) return shrinkDataRows(page, BASE_ROWS)
  const lastData = FIRST_ROW + BASE_ROWS - 1 // 22
  let x = page
  // 1) 아래 줄들의 행 번호를 뒤에서부터 민다(비고 23, 근무 결과 24·25)
  for (let r = lastData + 3; r > lastData; r--) x = x.split(`rowAddr="${r}"/>`).join(`rowAddr="${r + extra}"/>`)
  // 2) 마지막 날짜 줄을 복사
  const rows = [...x.matchAll(/<hp:tr>[\s\S]*?<\/hp:tr>/g)]
  const src = rows[lastData]
  if (!src) throw new Error('출근부 서식의 날짜 줄을 찾지 못했습니다')
  const clones = Array.from({ length: extra }, (_, i) => src[0].split(`rowAddr="${lastData}"/>`).join(`rowAddr="${lastData + 1 + i}"/>`)).join('')
  const at = src.index! + src[0].length
  x = x.slice(0, at) + clones + x.slice(at)
  x = x.replace(/rowCnt="(\d+)"/, (_m, c) => `rowCnt="${Number(c) + extra}"`)
  // 3) 날짜 줄 높이를 줄인다
  x = shrinkDataRows(x, n)
  // 4) 늘어난 줄의 연번
  for (let i = 0; i < extra; i++) x = setCell(x, lastData + 1 + i, 0, String(BASE_ROWS + 1 + i))
  return x
}

/**
 * 날짜 줄 높이를 맞춘다 — 20줄 높이에서 한 줄 남짓(SLACK)을 뺀 만큼을 n줄이 나눠 쓴다.
 * 여유를 두는 이유: 어느 칸의 글자가 두 줄로 넘어가 표가 길어져도 아래 기관 로고가 다음 쪽으로 밀리지 않게.
 */
const SLACK = 2400 // HWPUNIT(1/100pt) — 약 24pt
function shrinkDataRows(x: string, n: number): string {
  const all = [...x.matchAll(/<hp:tr>[\s\S]*?<\/hp:tr>/g)]
  let out = ''
  let pos = 0
  all.forEach((m, i) => {
    out += x.slice(pos, m.index!)
    const isData = i >= FIRST_ROW && i < FIRST_ROW + n
    out += isData
      ? m[0].replace(/(<hp:cellSz width="\d+" height=")(\d+)(")/g, (_m, a, h, b) => `${a}${Math.floor((Number(h) * BASE_ROWS - SLACK) / n)}${b}`)
      : m[0]
    pos = m.index! + m[0].length
  })
  return out + x.slice(pos)
}

/** 근무 결과 칸은 좁다 — 「52시간 30분」은 두 줄이 되므로 「52시간30분」으로 붙여 쓴다 */
const hoursCompact = (min: number) => hoursText(min).replace(' ', '')

function timeText(l: DayLine): string {
  if (l.kind === 'absent') return '/'
  if (l.kind === 'excused') return '인정 결석'
  if (l.kind === 'unknown') return '확인 필요'
  return `${l.inTime}~${l.outTime}` // 아직 오지 않은 날도 시간만 적는다(「(예정)」을 붙이지 않는다)
}

/** 한 쪽(문단 하나 = 제목 + 표)을 채운다 */
function fillPage(page: string, input: HwpxInput, p: PersonSheet, lines: DayLine[], pageIdx: number, pageCount: number, rows: number): string {
  let x = growRows(page, rows).replace('<hp:t>( 9 )</hp:t>', `<hp:t>( ${Number(input.month.slice(5))} )</hp:t>`)
  const extra = rows - BASE_ROWS
  x = setCell(x, 0, 0, `  사업단명：${input.orgName}`)
  x = setCell(x, 0, 4, `  참여자 성명: ${p.name}`)
  // 둘째 쪽부터는 연번을 이어서 센다(26, 27 …)
  if (pageIdx > 0) for (let i = 0; i < rows; i++) x = setCell(x, FIRST_ROW + i, 0, String(pageIdx * rows + i + 1))
  lines.forEach((l, i) => {
    const r = FIRST_ROW + i
    x = setCell(x, r, 1, md(l.date))
    x = setCell(x, r, 2, timeText(l))
    const work = l.kind === 'worked' || l.kind === 'planned'
    x = setCell(x, r, 3, work ? (l.team === 'am' ? input.workContent.am : input.workContent.pm) : '')
  })
  const last = pageIdx === pageCount - 1
  const team = p.teamName
  const notes = [team, pageCount > 1 ? `${pageIdx + 1}/${pageCount}쪽` : '']
  // 비고는 한 줄에 들어가야 한다 — 두 줄이 되면 표가 길어져 아래 기관 로고가 다음 쪽으로 밀린다
  x = setCell(x, 23 + extra, 2, notes.filter(Boolean).join(' · '))
  x = setCell(x, 24 + extra, 3, last ? `${p.workedDays}일/${hoursCompact(p.minutes)}` : '')
  x = setCell(x, 25 + extra, 3, last ? `${p.absentDays}일` : '')
  return x
}

export function buildTimesheetSection(section: string, input: HwpxInput): string {
  // 맨 바깥 문단 두 개: [제목 + 표] [쪽 아래 기관 로고]
  const tops: number[] = []
  let depth = 0
  for (const m of section.matchAll(/<(\/?)hp:p\b[^>]*?(\/?)>/g)) {
    if (m[1]) depth--
    else if (!m[2]) {
      if (depth === 0) tops.push(m.index!)
      depth++
    }
  }
  const close = section.lastIndexOf('</hs:sec>')
  if (tops.length !== 2) throw new Error('출근부 서식 구조가 예상과 다릅니다')
  const [firstP, footerP] = tops as [number, number]
  const head = section.slice(0, firstP)
  const page = section.slice(firstP, footerP)
  const footer = section.slice(footerP, close)
  const footerRest = footer.replace(/<hp:ctrl><hp:footer[\s\S]*?<\/hp:footer><\/hp:ctrl>/, '')
  // 두 번째 쪽부터: 구역 설정(secPr)이 든 첫 글자 묶음을 빼고 쪽 나눔
  const pageNoSec = page
    .replace(/<hp:run charPrIDRef="\d+"><hp:secPr[\s\S]*?<\/hp:run>/, '')
    .replace(/^<hp:p ([^>]*?)pageBreak="0"/, '<hp:p $1pageBreak="1"')

  const out: string[] = []
  let n = 0
  for (const p of input.sheets) {
    const rows = Math.min(MAX_ROWS, Math.max(BASE_ROWS, p.lines.length))
    const chunks: DayLine[][] = []
    for (let i = 0; i < Math.max(p.lines.length, 1); i += rows) chunks.push(p.lines.slice(i, i + rows))
    chunks.forEach((lines, pi) => {
      let x = fillPage(n === 0 ? page : pageNoSec, input, p, lines, pi, chunks.length, rows)
      x = x.replace(/(<hp:tbl id=")(\d+)/, (_m, a, id) => `${a}${Number(id) + n}`)
      out.push(x)
      // 쪽마다 아래에 기관 로고 문단을 붙인다. 쪽 바닥글 정의는 첫 쪽에만 두고, 그림 번호는 겹치지 않게 민다
      out.push(n === 0 ? footer : footerRest.replace(/(<hp:pic id=")(\d+)/, (_m, a, id) => `${a}${Number(id) + n * 10}`).replace(/( instid=")(\d+)/, (_m, a, id) => `${a}${Number(id) + n * 10}`))
      n++
    })
  }
  return head + out.join('') + '</hs:sec>'
}

// ── zip(압축 없이 묶기) ─────────────────────────────────
const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[i] = c >>> 0
  }
  return t
})()
function crc32(b: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]!) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

export function zipStore(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder()
  const parts: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const f of files) {
    const name = enc.encode(f.name)
    const crc = crc32(f.data)
    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true)
    local.setUint16(4, 20, true)
    local.setUint16(6, 0x0800, true) // 파일 이름 UTF-8
    local.setUint16(8, 0, true) // 압축 안 함
    local.setUint16(10, 0, true)
    local.setUint16(12, 0x21, true) // 1980-01-01
    local.setUint32(14, crc, true)
    local.setUint32(18, f.data.length, true)
    local.setUint32(22, f.data.length, true)
    local.setUint16(26, name.length, true)
    local.setUint16(28, 0, true)
    parts.push(new Uint8Array(local.buffer), name, f.data)
    const cen = new DataView(new ArrayBuffer(46))
    cen.setUint32(0, 0x02014b50, true)
    cen.setUint16(4, 20, true)
    cen.setUint16(6, 20, true)
    cen.setUint16(8, 0x0800, true)
    cen.setUint16(10, 0, true)
    cen.setUint16(12, 0, true)
    cen.setUint16(14, 0x21, true)
    cen.setUint32(16, crc, true)
    cen.setUint32(20, f.data.length, true)
    cen.setUint32(24, f.data.length, true)
    cen.setUint16(28, name.length, true)
    cen.setUint32(42, offset, true)
    central.push(new Uint8Array(cen.buffer), name)
    offset += 30 + name.length + f.data.length
  }
  const cenSize = central.reduce((a, b) => a + b.length, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, files.length, true)
  end.setUint16(10, files.length, true)
  end.setUint32(12, cenSize, true)
  end.setUint32(16, offset, true)
  const all = [...parts, ...central, new Uint8Array(end.buffer)]
  const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0))
  let p = 0
  for (const a of all) {
    out.set(a, p)
    p += a.length
  }
  return out
}

function b64(s: string): Uint8Array {
  const bin = atob(s)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/** 출근부 .hwpx 파일 내용(바이트). 서식은 처음 쓸 때만 불러온다. */
export async function buildTimesheetHwpx(input: HwpxInput): Promise<Uint8Array> {
  const { TEXT_FILES, IMAGE1_PNG_BASE64 } = await import('./hwpxTemplate')
  const enc = new TextEncoder()
  const t = (name: string) => ({ name, data: enc.encode(TEXT_FILES[name]!) })
  const section = buildTimesheetSection(TEXT_FILES['Contents/section0.xml']!, input)
  const prv = input.sheets.map((p) => `${p.name} 출근부`).join('\r\n')
  return zipStore([
    { name: 'mimetype', data: enc.encode('application/hwp+zip') }, // 맨 앞, 압축 없이(규칙)
    t('version.xml'),
    t('Contents/header.xml'),
    { name: 'BinData/image1.png', data: b64(IMAGE1_PNG_BASE64) },
    { name: 'Contents/section0.xml', data: enc.encode(section) },
    { name: 'Preview/PrvText.txt', data: enc.encode(prv) },
    t('settings.xml'),
    t('META-INF/container.rdf'),
    t('Contents/content.hpf'),
    t('META-INF/container.xml'),
    t('META-INF/manifest.xml'),
  ])
}
