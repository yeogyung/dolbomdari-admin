// HR 사람별 급여 유틸 — 급여 상태 문구·색, 기본급 미리 계산, 지급·공제 항목 입력 검사, 확정 조건과 서버에 보낼 기대값
import type { HrPayItem, HrPayState, HrPersonMonth } from '~/types/hr'
import { HR_ERROR_TEXT, minutesText, monthEnd, monthLabel, parseWonText, won } from './hr'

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

/**
 * 「60시간 × 12,000원 = 720,000원」. 정시간이 아니면 「56시간 50분 × …」로 쓴다 — 소수 시간(56.83시간)은 곱해 봐도
 * 기본급과 맞지 않는다. 금액은 서버가 계산한 기본급을 그대로 받는다(화면이 따로 계산한 값을 보이지 않는다)
 */
export function basePayLine(minutes: number, rateWon: number, baseWon: number): string {
  return `${minutesText(minutes)} × ${won(rateWon)} = ${won(baseWon)}`
}

/**
 * 목록·상세의 지급 예상액. 확정할 수 있는 상태(확인 중·확정 후 변경)만 계산 값을, 확정이면 확정액을 보인다.
 * 나머지는 「확인 전」이다 — 출결·항목이 확인되지 않은 금액을 0원이나 확정 금액처럼 보이지 않는다
 */
export function expectedPayText(p: HrPersonMonth): string {
  if (p.state === 'ready' || p.state === 'changed_after_confirm') return won(p.netWon)
  if (p.state === 'confirmed') return won(p.confirmation?.netWon)
  return '확인 전'
}

/**
 * 확정 응답이 이번 누름으로 새로 생긴 판인가. 서버는 같은 명세서 경로·지급일로 다시 부르면 이미 있는 확정본을 그대로
 * 돌려준다(반복 클릭·응답 유실 재시도). 누르기 전 화면이 알던 판(현재 확정본·이력)이 돌아왔으면 교체는 일어나지 않았다
 */
export function isNewConfirmation(
  returnedId: string,
  before: { confirmation: { id: string } | null; confirmations: { id: string }[] },
): boolean {
  return before.confirmation?.id !== returnedId && !before.confirmations.some((c) => c.id === returnedId)
}

/**
 * 확정본이 있는데 상태가 확정·확정 후 변경이 아니다(출결 보완 필요·시급 미설정 등). 시니어는 그 확정본을 계속 본다 —
 * 상태 문구에 가려 교체가 필요하다는 것을 놓치지 않게 「확정본 있음」을 붙인다
 */
export function hasEarlierConfirmation(p: HrPersonMonth): boolean {
  return p.confirmation !== null && p.state !== 'confirmed' && p.state !== 'changed_after_confirm'
}

export const ITEM_LABEL_MAX = 100
export const ITEM_REASON_MAX = 500
export const ITEM_AMOUNT_MAX = 2_147_483_647
export const CORRECTION_REASON_MAX = 1000

/** 지급·공제 금액 입력(숫자 칸은 number 로 올 수 있다) → 1~2,147,483,647 정수. 비었거나 소수·0 이하·범위 밖이면 null */
export function parseAmountWon(v: unknown): number | null {
  const n = parseWonText(v)
  return n !== null && n >= 1 && n <= ITEM_AMOUNT_MAX ? n : null
}

/** 명세서 버킷이 받는 파일 — PDF, 5MB 까지(`dbo-hr-statements`) */
export const STATEMENT_MAX_BYTES = 5 * 1024 * 1024

/** 명세서로 고른 파일 검사. 보내기 전에 거른다. 문제가 없으면 null */
export function statementFileError(file: { type: string; size: number }): string | null {
  if (file.type !== 'application/pdf') return 'PDF 파일만 올릴 수 있습니다.'
  if (file.size === 0) return '빈 파일입니다. 기관이 확인한 PDF를 다시 골라 주세요.'
  if (file.size > STATEMENT_MAX_BYTES) return '명세서 파일은 5MB까지입니다.'
  return null
}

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

/**
 * 확정·명세서 게시(교체) 직전의 마지막 확인창(HR QA 2026-12-14 26행). 확정은 되돌릴 수 없고 누르는 즉시 시니어 앱에
 * 공개·알림이 가므로, 체크박스와 별도로 무엇을 누구에게 공개하는지 한 번 더 보인다. 금액은 지금 계산 값이다 —
 * 서버가 같은 값을 다시 계산해 확정본으로 고정한다(다르면 `hr_stale_payroll`)
 */
export function confirmAsk(
  p: HrPersonMonth,
  f: { payDate: string; reason: string },
  who: { name: string; worksiteName: string; month: string },
): { title: string; lines: { label: string; value: string }[]; notes: string[]; action: string } {
  const lines = [
    { label: '대상', value: `${who.name} · ${who.worksiteName || '—'}` },
    { label: '급여월', value: monthLabel(who.month) },
    { label: '실수령액', value: won(p.netWon) },
    { label: '지급일', value: f.payDate.replaceAll('-', '.') },
  ]
  if (!p.confirmation) {
    return {
      title: '급여를 확정하고 명세서를 게시할까요?',
      lines,
      notes: [
        '확정하면 시니어 앱 「내 급여」에 금액과 명세서가 바로 보이고 알림이 갑니다.',
        '확정본은 지울 수 없습니다. 고칠 때는 새 판으로 교체합니다.',
      ],
      action: '확정·명세서 게시',
    }
  }
  return {
    title: '확정본을 교체할까요?',
    lines: [...lines, { label: '교체 사유', value: f.reason.trim() }],
    notes: [
      '교체하면 시니어 앱 「내 급여」에 새 금액과 명세서가 보이고 알림이 다시 갑니다.',
      `지금 확정본(${p.confirmation.revision}판)은 지워지지 않고 확정 이력에 남습니다.`,
    ],
    action: '확정본 교체',
  }
}

/** 확정 완료 안내(HR QA 2026-12-14 29행) — 교체도 첫 확정과 같은 문구라 교체된 건지 헷갈렸다 */
export function confirmDoneText(name: string, month: string, replaced: boolean): string {
  return replaced
    ? `${name} ${monthLabel(month)} 확정본을 교체했습니다. 시니어 앱 「내 급여」에 새 명세서가 보입니다.`
    : `${name} ${monthLabel(month)} 급여를 확정하고 명세서를 게시했습니다. 시니어 앱 「내 급여」에 보입니다.`
}

/** 계산 값이 바뀌면 달라지는 문자열 — 「근무·금액·명세서 확인 완료」 체크를 풀 때 본다 */
export function confirmKey(p: HrPersonMonth): string {
  const e = confirmExpected(p)
  return [e.recognizedMinutes, e.rateId, e.itemIds.join(','), e.noItems].join('|')
}

export type ConfirmForm = { payDate: string; file: File | null; checked: boolean; reason: string }

/**
 * 확정·명세서 게시를 막는 이유. 통과하면 null.
 * 확정본이 이미 있으면(확정 후 변경, 바뀐 것 없는 확정의 명세서 교체) 교체 사유가 필요하다 — 서버는 확정 후 변경이면
 * `hr_missing_correction_reason`, 확정이면 `hr_already_confirmed` 로 막는다.
 */
/**
 * 그 달이 아직 끝나지 않았으면 확정을 막는 문구, 끝났으면 null. 서버 `hr_month_not_closed` 와 같은 기준이다 —
 * 한국 날짜로 말일까지는 열린 달이다. `month` 는 'YYYY-MM'(또는 'YYYY-MM-DD'), `today` 는 한국 날짜 'YYYY-MM-DD'
 */
export function monthNotClosed(month: string, today: string): string | null {
  return today <= monthEnd(month) ? HR_ERROR_TEXT.hr_month_not_closed! : null
}

export function canConfirm(p: HrPersonMonth, f: ConfirmForm): string | null {
  switch (p.state) {
    case 'multi_worksite':
      return '여러 현장에 기록이 있어 기관에서 따로 정산합니다.'
    case 'rate_missing':
      return '이 달 시급이 아직 없습니다. 근무지 상세의 「월 시급」에서 먼저 설정해 주세요.'
    case 'attendance_needed':
      return '확인이 필요한 출결이 남아 있습니다. 출결 확인을 먼저 마쳐 주세요.'
    case 'items_needed':
      return '지급·공제 항목을 넣거나 「추가 지급·공제 없음」을 확인해 주세요.'
  }
  // 확정할 수 있는 상태만 통과시킨다. 확정(바뀐 것 없음)은 사유를 적고 명세서만 교체할 수 있다(기획서 19쪽).
  // 서버가 나중에 새 상태를 내도 그 상태로는 확정하지 않는다.
  if (p.state !== 'ready' && p.state !== 'changed_after_confirm' && p.state !== 'confirmed') {
    return '지금 상태에서는 확정할 수 없습니다. 새로고침해 상태를 확인해 주세요.'
  }
  // 서버는 실수령액이 0원 아래면 `hr_invalid_amount` 로 거절한다. 명세서를 먼저 올리고 거절당하지 않게 여기서 막는다.
  if (p.netWon !== null && p.netWon < 0) return '공제가 지급보다 많아 실수령액이 0원 아래입니다. 지급·공제 항목을 확인해 주세요.'
  if (!f.payDate) return '지급일을 골라 주세요.'
  if (!f.file) return '기관이 확인한 개인 명세서 PDF를 골라 주세요.'
  if ((p.confirmation || p.state === 'confirmed') && !f.reason.trim()) return '확정본을 교체하는 사유를 적어 주세요.'
  if (!f.checked) return '근무·금액·개인 명세서 확인 완료에 체크해 주세요.'
  return null
}
