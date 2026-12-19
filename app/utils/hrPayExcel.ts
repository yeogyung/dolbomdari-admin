// HR 개인별 월 급여 엑셀(급여대장 · 지급·공제 항목 두 시트)의 행과 파일 이름을 만든다(HR QA 2026-12-14 67행)
import type { HrPayrollRow } from '~/types/hr'
import { excelStamp, fileStamp, type ExcelSheet } from './excel'
import { minutesText, monthLabel } from './hr'
import { PAY_STATE_LABELS } from './hrPay'

/** 화면의 지급 예상액과 같은 기준 — 이 상태들만 금액을 싣는다. 나머지는 「확인 전」이라 비운다 */
const PAYABLE = new Set<HrPayrollRow['state']>(['ready', 'confirmed', 'changed_after_confirm'])

/** 값이 없으면 빈 칸('') */
const blank = (v: number | string | null | undefined) => (v === null || v === undefined ? '' : v)

/**
 * 첫 시트 「급여대장」은 사람마다 한 줄, 둘째 시트 「지급·공제 항목」은 항목마다 한 줄이다. 금액은 숫자 칸이라 엑셀에서
 * 바로 더할 수 있다. 실수령은 목록의 지급 예상액과 같다(확정이면 확정액). 확정본이 있으면 그 금액은 「확정 실수령」에 따로 둔다 —
 * 확정 뒤 바뀐 줄에서 판·지급일만 남고 실제 확정액이 빠지지 않게(화면도 두 금액을 함께 보인다)
 */
export function payrollExcelSheets(rows: HrPayrollRow[]): ExcelSheet[] {
  const ledger = rows.map((r) => {
    const payable = PAYABLE.has(r.state)
    const amount = (v: number | null) => (payable ? blank(v) : '')
    return {
      name: r.name,
      state: PAY_STATE_LABELS[r.state],
      hours: r.recognizedMinutes === null ? '' : minutesText(r.recognizedMinutes),
      minutes: blank(r.recognizedMinutes),
      rate: blank(r.rate?.hourlyRateWon),
      base: amount(r.basePayWon),
      addition: amount(r.additionWon),
      deduction: amount(r.deductionWon),
      gross: amount(r.grossWon),
      net: r.state === 'confirmed' ? blank(r.confirmation?.netWon) : amount(r.netWon),
      confirmedNet: blank(r.confirmation?.netWon),
      revision: blank(r.confirmation?.revision),
      payDate: blank(r.confirmation?.payDate),
      confirmedAt: excelStamp(r.confirmation?.confirmedAt),
    }
  })
  const items = rows.flatMap((r) =>
    r.items.map((i) => ({
      name: r.name,
      kind: i.kind === 'addition' ? '지급' : '공제',
      label: i.label,
      amount: i.amountWon,
      reason: i.reason,
      createdAt: excelStamp(i.createdAt),
    })),
  )
  return [
    {
      name: '급여대장',
      rows: ledger,
      columns: [
        { key: 'name', label: '이름' },
        { key: 'state', label: '상태' },
        { key: 'hours', label: '인정 시간' },
        { key: 'minutes', label: '인정 분' },
        { key: 'rate', label: '시급' },
        { key: 'base', label: '기본급' },
        { key: 'addition', label: '추가 지급' },
        { key: 'deduction', label: '공제' },
        { key: 'gross', label: '지급 총액' },
        { key: 'net', label: '실수령' },
        { key: 'confirmedNet', label: '확정 실수령' },
        { key: 'revision', label: '확정 판' },
        { key: 'payDate', label: '지급일' },
        { key: 'confirmedAt', label: '확정 시각' },
      ],
    },
    {
      name: '지급·공제 항목',
      rows: items,
      columns: [
        { key: 'name', label: '이름' },
        { key: 'kind', label: '구분' },
        { key: 'label', label: '항목' },
        { key: 'amount', label: '금액' },
        { key: 'reason', label: '사유' },
        { key: 'createdAt', label: '넣은 때' },
      ],
    },
  ]
}

/** 「개인별월급여_가 식당_2026년 11월_2612181002.xlsx」. 파일 이름에 못 쓰는 글자(\ / : * ? " < > |)는 밑줄로 바꾼다 */
export function payrollExcelFileName(siteLabel: string, month: string, now: Date = new Date()): string {
  const site = siteLabel.replace(/[\\/:*?"<>|]/g, '_').trim()
  return `개인별월급여_${site}_${monthLabel(month)}_${fileStamp(now)}.xlsx`
}
