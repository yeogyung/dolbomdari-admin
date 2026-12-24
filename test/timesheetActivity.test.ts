import { describe, expect, it } from 'vitest'
import { buildActivitySheet, dayMinutes, december2026, defaultActivityDays, hoursLabel, planMinutes, planProblems, signerName, type ActivityPlan } from '../app/features/timesheet/activityLog'

const plan = (days = december2026('연희노인복지관')): ActivityPlan => ({ days, content: '도시락 배달', place: '재가대상 가정', client: '', manager: '', managerTel: '' })

describe('활동일지(공익활동)', () => {
  it('2026년 12월 찾아가는도시락 시간표는 20일 30시간(기관 활동일지와 같다)', () => {
    const p = plan()
    expect(p.days).toHaveLength(20)
    expect(planMinutes(p)).toBe(30 * 60)
    expect(p.days.find((d) => d.date === '2026-12-10')).toMatchObject({ start: '09:00', end: '10:00', label: '혹한기교육' })
    expect(p.days.find((d) => d.date === '2026-12-21')).toMatchObject({ start: '11:00', end: '12:00', label: '종결평가회' })
    expect(p.days.at(-1)!.date).toBe('2026-12-29')
  })
  it('서대문종합사회복지관은 교육이 12/9', () => {
    const days = december2026('서대문종합사회복지관')
    expect(days.find((d) => d.label === '혹한기교육')!.date).toBe('2026-12-09')
    expect(dayMinutes(days.find((d) => d.date === '2026-12-10')!)).toBe(120)
    expect(planMinutes(plan(days))).toBe(30 * 60)
  })
  it('교육·행사 날은 활동내용·장소를 비운다', () => {
    const s = buildActivitySheet({ directoryId: 'a', name: '가' }, plan())
    expect(s.rows[7]).toMatchObject({ no: 8, date: '2026-12-10', content: '', place: '', label: '혹한기교육', minutes: 60 })
    expect(s.rows[0]).toMatchObject({ content: '도시락 배달', place: '재가대상 가정', label: '' })
    expect(s.minutes).toBe(1800)
  })
  it('달 중간에 그만둔 사람은 그 뒤 줄을 비우고 시간에서 뺀다(30시간 → 24시간)', () => {
    const s = buildActivitySheet({ directoryId: 'a', name: '가' }, plan(december2026('서대문종합사회복지관')), '2026-12-18')
    expect(s.minutes).toBe(24 * 60)
    expect(s.rows).toHaveLength(20)
    expect(s.rows.filter((r) => r.date)).toHaveLength(14)
    expect(s.rows[14]).toMatchObject({ no: 15, date: '', minutes: 0 })
  })
  it('달 중간에 시작한 사람은 그 앞 줄을 비운다', () => {
    const s = buildActivitySheet({ directoryId: 'a', name: '가' }, plan(), { from: '2026-12-16' })
    expect(s.rows.filter((r) => r.date).map((r) => r.date)[0]).toBe('2026-12-16')
    expect(s.minutes).toBe(9 * 60)
    expect(s.rows[0]).toMatchObject({ no: 1, date: '' })
  })
  it('인쇄 전에 막는 것 — 빈 날짜·다른 달·겹친 날짜·거꾸로 된 시각', () => {
    expect(planProblems(plan(), '2026-12')).toEqual([])
    const bad = plan([
      { date: '', start: '09:30', end: '10:30' },
      { date: '2027-01-04', start: '09:30', end: '10:30' },
      { date: '2026-12-01', start: '09:30', end: '10:30' },
      { date: '2026-12-01', start: '09:30', end: '10:30' },
      { date: '2026-12-02', start: '11:00', end: '09:00' },
    ])
    expect(planProblems(bad, '2026-12')).toHaveLength(4)
  })
  it('담당자 서명 이름은 직함을 뺀다', () => {
    expect(signerName('사회복지사 홍길동')).toBe('홍길동')
    expect(signerName('홍길동 주임')).toBe('홍길동')
    expect(signerName('홍길동')).toBe('홍길동')
    expect(signerName('')).toBe('')
  })
  it('기본 시간표는 평일(공휴일 제외)에 근무표 시간', () => {
    const days = defaultActivityDays('2026-12', ['2026-12-25'], { start: '09:30', end: '10:30' })
    expect(days).toHaveLength(22)
    expect(days.some((d) => d.date === '2026-12-25' || d.date === '2026-12-26')).toBe(false)
  })
  it('20줄보다 적으면 빈 줄로 채우고, 거꾸로 된 시각은 0시간', () => {
    const s = buildActivitySheet({ directoryId: 'a', name: '가' }, plan([{ date: '2026-12-01', start: '11:00', end: '09:00' }]))
    expect(s.rows).toHaveLength(20)
    expect(s.minutes).toBe(0)
    expect(hoursLabel(90)).toBe('1.5')
  })
})

import { writeFileSync } from 'node:fs'
import { buildActivityHwpx, buildActivitySection, patchHeader } from '../app/features/timesheet/activityHwpx'
import { TEXT_FILES } from '../app/features/timesheet/hwpxTemplate'

describe('활동일지 한글 파일', () => {
  const p = plan()
  const input = {
    sheets: [buildActivitySheet({ directoryId: 'a', name: '김하나' }, p), buildActivitySheet({ directoryId: 'b', name: '이두리' }, p, '2026-12-18')],
    month: '2026-12',
    orgName: '찾아가는도시락',
    siteName: '연희노인복지관',
    plan: { ...p, client: '홍길동 주임', manager: '사회복지사 김담당', managerTel: '02-000-0000' },
  }
  const x = buildActivitySection(TEXT_FILES['Contents/section0.xml']!, input)
  it('사람마다 한 쪽, 표 네 개', () => {
    expect(x.match(/<hp:tbl /g)).toHaveLength(8)
    expect(x.match(/pageBreak="1"/g)).toHaveLength(1)
    expect(x.match(/<hp:secPr /g)).toHaveLength(1)
    expect(x).toContain('찾아가는도시락 ( 12월 ) 활동일지')
    expect(x).toContain('<hp:t>30  H</hp:t>')
    expect(x).toContain('<hp:t>24  H</hp:t>')
    expect(x).toContain('<hp:t>혹한기교육</hp:t>')
  })
  it('표마다 줄 수·칸 주소가 맞다(합친 칸 포함)', () => {
    for (const t of x.match(/<hp:tbl [\s\S]*?<\/hp:tbl>/g)!) {
      const rowCnt = Number(t.match(/rowCnt="(\d+)"/)![1])
      const colCnt = Number(t.match(/colCnt="(\d+)"/)![1])
      const rows = t.match(/<hp:tr>[\s\S]*?<\/hp:tr>/g)!
      expect(rows).toHaveLength(rowCnt)
      const filled = new Set<string>()
      rows.forEach((r, ri) => {
        for (const c of r.matchAll(/colAddr="(\d+)" rowAddr="(\d+)"\/><hp:cellSpan colSpan="(\d+)" rowSpan="(\d+)"/g)) {
          expect(Number(c[2])).toBe(ri)
          for (let i = 0; i < Number(c[3]); i++) for (let j = 0; j < Number(c[4]); j++) filled.add(`${ri + j}:${Number(c[1]) + i}`)
        }
      })
      expect(filled.size).toBe(rowCnt * colCnt)
    }
  })
  it('글자 모양·칸 테두리를 서식에 덧붙인다', () => {
    const h = patchHeader(TEXT_FILES['Contents/header.xml']!)
    expect(h).toContain('<hh:charProperties itemCnt="33"')
    expect(h).toContain('<hh:borderFills itemCnt="20"')
    expect(h.match(/<hh:charPr id="/g)).toHaveLength(33)
    expect(h).toContain('<hh:borderFill id="20"')
  })
  it('파일로 묶인다', async () => {
    const bytes = await buildActivityHwpx(input)
    expect(new TextDecoder().decode(bytes.slice(30, 38))).toBe('mimetype')
    if (process.env.ACTIVITY_SAMPLE) writeFileSync(process.env.ACTIVITY_SAMPLE, bytes)
  })
})
