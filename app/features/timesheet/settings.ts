// 출근부 설정(근무지·월마다 서버에 저장) — 근무내용(오전·오후)과 하루 무급 휴게. 입력 검사와 안내 문구만 둔다
import { fmtStamp } from '../../utils/dbo'

export interface TimesheetSettings {
  /** 값이 저장된 달(YYYY-MM). 보고 있는 달과 다르면 앞 달 값을 이어 쓰는 중이고, null 이면 저장한 적이 없다 */
  month: string | null
  workContentAm: string
  workContentPm: string
  unpaidBreakMinutes: number
  /** 보고 있는 달의 저장 번호. 저장할 때 그대로 돌려보낸다 */
  version: number
  updatedAt?: string | null
  updatedByName?: string | null
}

/** 휴게는 입력 중 빈칸일 수 있다 */
export interface SettingsDraft {
  am: string
  pm: string
  breakMinutes: number | ''
}

export const WORK_CONTENT_MAX = 200
export const BREAK_MAX = 240

export const draftOf = (s: TimesheetSettings | null): SettingsDraft => ({
  am: s?.workContentAm ?? '',
  pm: s?.workContentPm ?? '',
  breakMinutes: s?.unpaidBreakMinutes ?? 0,
})

export function draftChanged(d: SettingsDraft, s: TimesheetSettings | null): boolean {
  const saved = draftOf(s)
  return d.am.trim() !== saved.am || d.pm.trim() !== saved.pm || d.breakMinutes !== saved.breakMinutes
}

export function draftError(d: SettingsDraft): string | null {
  if (d.am.trim().length > WORK_CONTENT_MAX || d.pm.trim().length > WORK_CONTENT_MAX) return `근무내용은 ${WORK_CONTENT_MAX}자 안으로 적어 주세요.`
  if (typeof d.breakMinutes !== 'number' || !Number.isInteger(d.breakMinutes) || d.breakMinutes < 0 || d.breakMinutes > BREAK_MAX)
    return `하루 무급 휴게는 0분에서 ${BREAK_MAX}분 사이로 넣어 주세요.`
  return null
}

const monthText = (m: string) => `${Number(m.slice(0, 4))}년 ${Number(m.slice(5))}월`

/** 저장 버튼 옆 한 줄 — 앞 달 값을 이어 쓰는 중이면 그 사실을, 아니면 마지막으로 저장한 사람과 시각을 알린다 */
export function savedText(s: TimesheetSettings | null, month: string): string {
  if (!s?.month) return '아직 저장한 적이 없습니다.'
  if (s.month !== month) return `${monthText(s.month)}에 저장한 값입니다. 이 달에 저장하면 이 달부터 바뀝니다.`
  return ['마지막 저장', s.updatedByName, s.updatedAt ? fmtStamp(s.updatedAt) : ''].filter(Boolean).join(' · ')
}
