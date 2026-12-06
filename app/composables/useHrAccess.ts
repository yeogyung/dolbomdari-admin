// 로그인한 사람의 HR 권한(`query:access`) — 사이드바 「개인별 월 급여」·근무표와 출퇴근 기록의 HR 탭 표시와 HR 화면의 근무지·기관 고르기가 같은 값을 본다
import type { HrAccess } from '~/types/hr'

/** 같은 계정이 동시에 부르면 한 번만 묻는다(SPA 라 모듈 변수로 충분하다) */
let inflight: Promise<void> | null = null

export function useHrAccess() {
  const api = useHrApi()
  const { me } = useAdminRole()
  /** 권한 목록. 모르면 null. `owner` 가 지금 계정과 다르면(같은 탭에서 계정을 바꿈) 다시 묻는다 */
  const state = useState<{ owner: string; items: HrAccess[] } | null>('hr-access', () => null)
  const failed = useState<boolean>('hr-access-failed', () => false)

  const owner = () => me.value?.email || me.value?.name || ''
  const access = computed<HrAccess[] | null>(() => (state.value && state.value.owner === owner() ? state.value.items : null))

  /** 실패는 던지지 않고 `failed` 로 둔다 — 메뉴는 그때 보이고(일을 막지 않는다), 화면은 까닭을 알린다 */
  async function load(force = false) {
    if (!force && access.value) return
    if (inflight) return inflight
    const who = owner()
    inflight = (async () => {
      try {
        const items = await api.access()
        state.value = { owner: who, items }
        failed.value = false
      } catch (e) {
        console.error('[hr] 권한 조회 실패', e)
        failed.value = true
      } finally {
        inflight = null
      }
    })()
    return inflight
  }

  return { access, failed, load }
}
