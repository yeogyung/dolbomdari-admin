import { describe, expect, it } from 'vitest'
import { buildPersonSheet, dayLine, plannedLine, type DayLine } from '../app/features/timesheet/calc'
import { buildTimesheetHwpx, buildTimesheetSection, setCell, zipStore } from '../app/features/timesheet/hwpx'
import { TEXT_FILES } from '../app/features/timesheet/hwpxTemplate'
import { buildPayslipSheet } from '../app/features/timesheet/xlsx'
import * as tpl from '../app/features/timesheet/xlsxTemplate'
import type { HrDay } from '../app/types/hr'

const rec = (date: string): DayLine =>
  dayLine(
    {
      id: date,
      directoryId: 'd',
      workDate: date,
      plannedStart: '06:30:00',
      plannedEnd: '10:30:00',
      status: date === '2026-12-09' ? 'absent' : 'present',
      startedAt: `${date}T06:25:00+09:00`,
      endedAt: `${date}T10:31:00+09:00`,
      method: 'qr',
      memo: null,
      hrState: date === '2026-12-09' ? 'marked_absent' : 'auto',
      minutes: date === '2026-12-09' ? null : 240,
      plannedMinutes: 240,
      latestReview: null,
    } as unknown as HrDay,
    { today: '2026-12-21', nowMinutes: 720 },
  )
const days = ['01', '02', '03', '04', '07', '08', '09', '10', '11', '14', '15', '16', '17', '18', '21']
const next = ['22', '23', '24', '28', '29', '30', '31']
const sheet = (name: string) =>
  buildPersonSheet(
    {
      directoryId: name,
      name,
      lines: [...days.map((d) => rec(`2026-12-${d}`)), ...next.map((d) => plannedLine({ workDate: `2026-12-${d}`, plannedStart: '06:30', plannedEnd: '10:30' }, 0))],
    },
    10500,
  )
const input = (n: number) => ({
  sheets: Array.from({ length: n }, (_, i) => sheet(`참여자${i + 1}`)),
  month: '2026-12',
  orgName: '청춘식당',
  workContent: { am: '오전조 근무', pm: '오후조 근무' },
})
const texts = (xml: string) => [...xml.matchAll(/<hp:t>([^<]*)<\/hp:t>/g)].map((m) => m[1])

describe('출근부 hwpx', () => {
  const section = TEXT_FILES['Contents/section0.xml']!

  it('칸 채우기: 빈 칸에도, 글자 있는 칸에도', () => {
    const x = setCell(setCell(section, 3, 2, '06:30~10:30'), 0, 4, '  참여자 성명: 가<나>')
    expect(texts(x)).toContain('06:30~10:30')
    expect(texts(x)).toContain('  참여자 성명: 가&lt;나&gt;')
  })

  it('1인 1장 — 22줄이면 서식 20줄을 22줄로 늘려 한 장에 넣는다', () => {
    const s = sheet('가')
    expect(s.lines.length).toBe(22) // 12월 평일 22일(성탄절 제외)
    const x = buildTimesheetSection(section, input(2))
    expect(x.match(/<hp:tbl /g)!.length).toBe(2)
    expect(x.match(/<hp:secPr/g)!.length).toBe(1)
    expect(x.match(/pageBreak="1"/g)!.length).toBe(1)
    expect(x.match(/rowCnt="28"/g)!.length).toBe(2) // 26행 + 2줄
    // 늘어난 표: 행 번호가 0~27 로 빠짐없이 이어지고, 날짜 줄 높이가 줄었다
    const first = x.slice(0, x.indexOf('</hp:tbl>'))
    const rows = [...first.matchAll(/rowAddr="(\d+)"/g)].map((m) => Number(m[1]))
    expect([...new Set(rows)].sort((a, b) => a - b)).toEqual(Array.from({ length: 28 }, (_, i) => i))
    expect(first).toContain(`height="${Math.floor((2758 * 20 - 2400) / 22)}"`) // 한 줄 남짓 여유를 둔다
    const t = texts(x)
    expect(t).toContain('( 12 )')
    expect(t).toContain('  사업단명：청춘식당')
    expect(t).toContain('  참여자 성명: 참여자2')
    expect(t).toContain('22') // 연번 22
    expect(t).toContain('12/1')
    expect(t).toContain('12/31')
    expect(t).toContain('06:30~10:30')
    expect(t).toContain('/') // 12/9 결근
    expect(t.join('')).not.toContain('(예정)') // 아직 오지 않은 날에도 붙이지 않는다
    expect(t).not.toContain('오전반') // 비고는 서식대로 빈칸
    expect(x.match(/<hp:pic /g)!.length).toBe(2) // 쪽마다 기관 로고
    expect(x.match(/<hp:footer /g)!.length).toBe(1)
    expect(t).toContain('21일/84시간') // 실제 14일 + 예정 7일
    expect(t).toContain('1일')
    expect(t.join('')).not.toContain('케이터링')
  })

  it('20줄 이하는 서식 그대로, 25줄을 넘으면 다음 장', () => {
    const few = { ...input(1), sheets: [{ ...sheet('가'), lines: sheet('가').lines.slice(0, 12) }] }
    expect(buildTimesheetSection(section, few)).toContain('rowCnt="26"')
    const many = { ...input(1), sheets: [{ ...sheet('가'), lines: [...sheet('가').lines, ...sheet('가').lines.slice(0, 6)] }] }
    const x = buildTimesheetSection(section, many)
    expect(x.match(/<hp:tbl /g)!.length).toBe(2)
    expect(texts(x).some((v) => v.includes('2/2쪽'))).toBe(true)
    expect(texts(x)).toContain('26') // 둘째 쪽 연번은 이어서
  })

  it('zip: mimetype 이 맨 앞, 압축 없음', async () => {
    const z = zipStore([{ name: 'mimetype', data: new TextEncoder().encode('application/hwp+zip') }])
    expect(new TextDecoder().decode(z.slice(30, 38))).toBe('mimetype')
    expect(new TextDecoder().decode(z.slice(38, 57))).toBe('application/hwp+zip')
    const file = await buildTimesheetHwpx(input(1))
    expect(file.length).toBeGreaterThan(100_000)
  })
})

describe('임금명세서 xlsx', () => {
  it('사람마다 한 장, 수식은 장 위치만큼 밀리고, 이름·금액이 들어간다', () => {
    const inp = { ...input(2), hourlyWage: 10500, payDate: '2027-01-05', births: { 참여자2: '1950-01-01' } }
    const { sheet, drawing, printArea } = buildPayslipSheet(tpl, inp)
    expect(sheet).toContain('<c r="B6" s="302" t="inlineStr"><is><t xml:space="preserve">참여자1</t>')
    expect(sheet).toContain('참여자2</t>')
    expect(sheet).toContain('1950-01-01')
    expect(sheet).toContain('<f>SUM(C39:C42)</f>') // 둘째 장 = 28행 아래
    expect(sheet).toContain(`<c r="A5" s="299"><v>${46392}</v></c>`) // 2027-01-05
    expect(sheet).toContain('<brk id="29"')
    expect(sheet).not.toContain('지급내역')
    expect(drawing.match(/<xdr:oneCellAnchor>/g)!.length).toBe(2)
    expect(drawing).toContain('<xdr:row>52</xdr:row>')
    expect(printArea).toBe('급여명세서!$A$2:$F$56')
    // 예정 근무는 시간에만 들어가고 문구는 적지 않는다
    expect(sheet).toContain('84시간 * 10,500원')
    expect(sheet).not.toContain('예정')
  })
})
