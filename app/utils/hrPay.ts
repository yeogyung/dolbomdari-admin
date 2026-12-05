// HR 사람별 급여 유틸 — 급여 상태 문구·색, 기본급 미리 계산, 지급·공제 항목 입력 검사, 확정 조건과 서버에 보낼 기대값
import type { HrPayItem, HrPayState, HrPersonMonth } from '~/types/hr'

export const PAY_STATE_LABELS: Record<HrPersonMonth['state'], string> = {
  multi_worksite: '여러 현장 · 기관 별도 정산',
  rate_missing: '시급 미설정',
  attendance_needed: '출결 보완 필요',
  items_needed: '지급·공제 확인 필요',
  ready: '확인 중',
  confirmed: '확정',
  changed_after_confirm: '확정 후 변경',
}

export function payStateTone(state: HrPayState): 'green' | 'amber' | 'blue' | 'red' | 'gray' {
  if (state === 'confirmed') return 'green'
  if (state === 'ready') return 'blue'
  if (state === 'changed_after_confirm') return 'red'
  if (state === 'multi_worksite') return 'gray'
  return 'amber'
}

/** 기본급 = round(인정 분 × 시급 / 60). 서버(`person_month`)와 같이 0.5원은 올린다 */
export function basePay(minutes: number, hourlyRate: number): number {
  return Math.round((minutes * hourlyRate) / 60)
}

export const ITEM_LABEL_MAX = 100
export const ITEM_REASON_MAX = 500
export const ITEM_AMOUNT_MAX = 2_147_483_647

export type ItemForm = { kind: HrPayItem['kind'] | null; label: string; amountWon: number | null; reason: string }

/** 서버 `add_item` 검사와 같은 입력 검사. 문제가 없으면 null */
export function itemFormError(f: ItemForm): string | null {
  if (f.kind !== 'addition' && f.kind !== 'deduction') return '지급인지 공제인지 고르세요.'
  const label = f.label.trim()
  if (!label || label.length > ITEM_LABEL_MAX) return `항목 이름을 ${ITEM_LABEL_MAX}자 안으로 적어 주세요.`
  if (!Number.isInteger(f.amountWon) || (f.amountWon as number) < 1 || (f.amountWon as number) > ITEM_AMOUNT_MAX) {
    return '금액은 1원 이상 정수로 적어 주세요.'
  }
  const reason = f.reason.trim()
  if (!reason || reason.length > ITEM_REASON_MAX) return `사유·확인 근거를 ${ITEM_REASON_MAX}자 안으로 적어 주세요.`
  return null
}

/** 서버 `confirm` 이 지금 값과 맞춰 보는 기대값 — 화면이 본 값이 그 사이 바뀌었으면 서버가 `hr_stale_payroll` 로 막는다 */
export function confirmExpected(p: HrPersonMonth): {
  recognizedMinutes: number
  rateId: string
  itemIds: string[]
  noItems: boolean
} {
  return {
    recognizedMinutes: p.recognizedMinutes ?? 0,
    rateId: p.rate?.id ?? '',
    itemIds: p.items.map((i) => i.id).sort(),
    noItems: p.noItems,
  }
}

/** 계산 값이 바뀌면 달라지는 문자열 — 「근무·금액·명세서 확인 완료」 체크를 풀 때 본다 */
export function confirmKey(p: HrPersonMonth): string {
  const e = confirmExpected(p)
  return [e.recognizedMinutes, e.rateId, e.itemIds.join(','), e.noItems].join('|')
}

export type ConfirmForm = { payDate: string; file: File | null; checked: boolean; reason: string }

/**
 * 확정·명세서 게시를 막는 이유. 통과하면 null.
 * 확정본이 이미 있으면(확정 후 변경 포함) 교체 사유가 필요하다 — 서버는 `hr_missing_correction_reason` 으로 막는다
 */
export function canConfirm(p: HrPersonMonth, f: ConfirmForm): string | null {
  switch (p.state) {
    case 'multi_worksite':
      return '여러 현장에 기록이 있어 기관에서 따로 정산합니다.'
    case 'rate_missing':
      return '이 달 시급이 아직 없습니다. 현장별 월 시급을 먼저 설정해 주세요.'
    case 'attendance_needed':
      return '확인이 필요한 출결이 남아 있습니다. 출결 확인을 먼저 마쳐 주세요.'
    case 'items_needed':
      return '지급·공제 항목을 넣거나 「추가 지급·공제 없음」을 확인해 주세요.'
    case 'confirmed':
      return '이미 확정했고 바뀐 것이 없습니다.'
  }
  if (!f.payDate) return '지급일을 골라 주세요.'
  if (!f.file) return '기관이 확인한 개인 명세서 PDF를 골라 주세요.'
  if (p.confirmation && !f.reason.trim()) return '확정본을 교체하는 사유를 적어 주세요.'
  if (!f.checked) return '근무·금액·개인 명세서 확인 완료에 체크해 주세요.'
  return null
}
