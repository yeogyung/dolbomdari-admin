/*
  임금명세서 엑셀(.xlsx) — 기관 「급여명세서」 시트 한 장(2~29행)의 모양을 사람 수만큼 아래로 이어 붙이고 값을 넣는다.
  한 사람 = 한 장(장마다 쪽 나눔). 원본처럼 합계 칸은 수식으로 두어, 엑셀에서 금액을 고치면 합계가 따라 바뀐다.
*/
import { hoursText, type PersonSheet } from './calc'
import { zipStore } from './hwpx'

export interface PayslipInput {
  sheets: PersonSheet[]
  month: string // YYYY-MM
  orgName: string
  hourlyWage: number
  payDate: string // YYYY-MM-DD
  births: Record<string, string | undefined>
}

const BLOCK = 28 // 2~29행
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
/** 엑셀 날짜 번호(1900 체계) */
const serial = (ymd: string) => Math.round((Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 86400000)
const won = (n: number) => n.toLocaleString('ko-KR')

type Val = string | number | { f: string; v: number }

/** 한 사람 몫의 값. 키는 원본 칸 주소(2~29행 기준) */
function valuesFor(p: PersonSheet, input: PayslipInput): Record<string, Val> {
  const pay = p.pay
  const wage = won(input.hourlyWage)
  // 시간은 「73시간 25분」처럼 그대로 적는다 — 소수(73.42시간)로 줄이면 곱한 값이 금액과 어긋난다
  const hours = hoursText(p.minutes + p.plannedMinutes)
  const eduH = p.educationMinutes ? hoursText(p.educationMinutes) : ''
  return {
    F3: Number(input.month.slice(5)),
    A5: serial(input.payDate),
    B6: p.name,
    E6: input.births[p.directoryId] ?? '',
    B7: input.orgName,
    C11: pay.base,
    E11: pay.health,
    C12: pay.holiday,
    E12: pay.employment,
    C13: pay.night,
    E13: pay.other,
    C14: pay.education,
    E14: 0,
    C15: { f: 'SUM(C11:C14)', v: pay.gross },
    E15: { f: 'SUM(E11:F14)', v: pay.deduction },
    E16: { f: 'C15-E15', v: pay.net },
    A18: p.workedDays + p.plannedDays,
    // 원본 칸 서식이 정수 「0시간」이라 73.5 가 74 로 보인다 → 글자로 넣는다
    C18: hours,
    D18: eduH || '0시간',
    E18: { f: 'E16', v: pay.net },
    C21: `${hours} * ${wage}원${p.plannedDays ? ` (근무 예정 ${p.plannedDays}일 포함)` : ''}`,
    E21: { f: 'C11', v: pay.base },
    C22: pay.holiday ? '(주 소정 근로시간/40) * 8 * 시급' : '-',
    E22: { f: 'C12', v: pay.holiday },
    C23: pay.night ? '야간 근로시간 * 시급 * 0.5' : '-',
    E23: { f: 'C13', v: pay.night },
    C24: eduH ? `${eduH} * ${wage}원` : '-',
    E24: { f: 'C14', v: pay.education },
  }
}

/** 수식 안의 행 번호를 장 위치만큼 밀기 */
const shiftFormula = (f: string, by: number) => f.replace(/([A-Z]+)(\d+)/g, (_m, c, r) => `${c}${Number(r) + by}`)

function cellXml(ref: string, s: string | null, v: Val | null | undefined): string {
  const st = s ? ` s="${s}"` : ''
  if (v == null || v === '') return `<c r="${ref}"${st}/>`
  if (typeof v === 'number') return `<c r="${ref}"${st}><v>${v}</v></c>`
  if (typeof v === 'string') return `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`
  return `<c r="${ref}"${st}><f>${esc(v.f)}</f><v>${v.v}</v></c>`
}

export function buildPayslipSheet(tpl: typeof import('./xlsxTemplate'), input: PayslipInput) {
  const rows: string[] = ['<row r="1" ht="30" customHeight="1"/>']
  const merges: string[] = []
  const breaks: string[] = []
  const anchors: string[] = []
  input.sheets.forEach((p, k) => {
    const by = BLOCK * k
    const vals = valuesFor(p, input)
    for (const row of tpl.BLOCK_ROWS) {
      const cells = row.cells.map((c) => {
        const key = `${c.c}${row.r}`
        let v: Val | null = key in vals ? vals[key]! : c.f ? null : c.v
        if (v && typeof v === 'object') v = { f: shiftFormula(v.f, by), v: v.v }
        return cellXml(`${c.c}${row.r + by}`, c.s, v)
      })
      rows.push(`<row r="${row.r + by}"${row.a ? ` ${row.a}` : ''}>${cells.join('')}</row>`)
    }
    for (const [c1, r1, c2, r2] of tpl.BLOCK_MERGES) merges.push(`<mergeCell ref="${c1}${r1 + by}:${c2}${r2 + by}"/>`)
    if (k < input.sheets.length - 1) breaks.push(`<brk id="${29 + by}" max="16383" man="1"/>`)
    anchors.push(
      tpl.LOGO_ANCHOR.replace('<xdr:row>24</xdr:row>', `<xdr:row>${24 + by}</xdr:row>`).replace(/<xdr:cNvPr id="\d+" name="[^"]*"/, `<xdr:cNvPr id="${k + 2}" name="로고 ${k + 1}"`),
    )
  })
  const last = 29 + BLOCK * (input.sheets.length - 1)
  const sheet =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    tpl.SHEET_HEAD.replace(/<selection [^>]*\/>/, '<selection activeCell="A2" sqref="A2"/>') +
    `<sheetData>${rows.join('')}</sheetData>` +
    `<mergeCells count="${merges.length}">${merges.join('')}</mergeCells>` +
    tpl.SHEET_TAIL +
    (breaks.length ? `<rowBreaks count="${breaks.length}" manualBreakCount="${breaks.length}">${breaks.join('')}</rowBreaks>` : '') +
    '<drawing r:id="rId1"/></worksheet>'
  const drawing = tpl.DRAWING_HEAD + anchors.join('') + '</xdr:wsDr>'
  return { sheet, drawing, printArea: `급여명세서!$A$2:$F$${last - 1}` }
}

const CT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/><Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>`
const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`
const WB_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/></Relationships>`
const SHEET_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>`
const DRAWING_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/logo.png"/></Relationships>`
const workbook = (printArea: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets><sheet name="급여명세서" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">${esc(printArea)}</definedName></definedNames><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`

function b64(s: string): Uint8Array {
  const bin = atob(s)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/** 임금명세서 .xlsx 파일 내용(바이트). 서식은 처음 쓸 때만 불러온다. */
export async function buildPayslipXlsx(input: PayslipInput): Promise<Uint8Array> {
  const tpl = await import('./xlsxTemplate')
  const { sheet, drawing, printArea } = buildPayslipSheet(tpl, input)
  const enc = new TextEncoder()
  const f = (name: string, text: string) => ({ name, data: enc.encode(text) })
  return zipStore([
    f('[Content_Types].xml', CT),
    f('_rels/.rels', ROOT_RELS),
    f('xl/workbook.xml', workbook(printArea)),
    f('xl/_rels/workbook.xml.rels', WB_RELS),
    f('xl/styles.xml', tpl.STYLES_XML),
    f('xl/theme/theme1.xml', tpl.THEME_XML),
    f('xl/worksheets/sheet1.xml', sheet),
    f('xl/worksheets/_rels/sheet1.xml.rels', SHEET_RELS),
    f('xl/drawings/drawing1.xml', drawing),
    f('xl/drawings/_rels/drawing1.xml.rels', DRAWING_RELS),
    { name: 'xl/media/logo.png', data: b64(tpl.LOGO_PNG_BASE64) },
  ])
}
