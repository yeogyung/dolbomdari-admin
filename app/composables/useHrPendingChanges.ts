// 처리할 휴가 신청 수(`query:pending_changes`) — 사이드바 「근무표」와 「근무일 변경」 탭의 배지, 탭 안의 근무지·달 안내가 같은 값을 본다(HR QA 2026-12-14 14행)
import type { HrPendingChange } from '~/types/hr'

/** 늦게 온 옛 응답이 새 수를 덮지 않게 마지막 조회만 반영한다(SPA 라 모듈 변수로 충분하다) */
let sequence = 0

export function useHrPendingChanges() {
  const api = useHrApi()
  /** 근무지·달마다 기다리는 신청 수. 모르면 null — 배지를 숨긴다 */
  const items = useState<HrPendingChange[] | null>('hr-pending-changes', () => null)
  const count = computed(() => pendingChangeCount(items.value))

  async function refresh() {
    const current = ++sequence
    try {
      const res = await api.pendingChanges()
      if (current === sequence) items.value = res
    } catch (e: any) {
      if (current !== sequence) return
      const status: number | undefined = e?.status ?? e?.statusCode
      // 이 조회를 모르는 옛 서버(400)·권한 없음이면 수를 숨긴다
      if (status === 400 || status === 403 || status === 404) items.value = null
      // 일시 오류는 앞 수를 둔다 — 지우면 「기다리는 신청 없음」으로 읽힌다
      else console.error('[hr] 기다리는 휴가 신청 수 조회 실패', e)
    }
  }

  /** 로그아웃·HR 일을 하지 않는 롤 — 앞 계정의 수를 남기지 않는다 */
  function clear() {
    sequence++
    items.value = null
  }

  return { items, count, refresh, clear }
}
