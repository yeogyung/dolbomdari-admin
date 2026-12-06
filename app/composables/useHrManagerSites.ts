// 급여 관리자 기관의 HR 현장 고르기 — 기관마다 `rates` 를 한 번 읽어 모은다(개인별 월 급여·근무지 상세의 월 시급·HR 탭)
import { ref } from 'vue'
import type { Choice } from '~/utils/hr'

/**
 * 켜진 HR 근무지는 달과 상관없다 — `rates` 는 달이 필요해 이번 달로 읽는다. 기관이 둘 이상이면 이름에 기관을 붙인다.
 * 한 기관이 실패해도 나머지는 보이고 `error` 에 까닭을 둔다(화면이 [다시 읽기]를 단다)
 */
export function useHrManagerSites() {
  const api = useHrApi()
  const hrAccess = useHrAccess()
  /** 현장마다 기관을 든다 — 근무지 상세의 월 시급이 그 기관으로 `rates` 를 읽는다 */
  const sites = ref<(Choice & { institutionId: string })[]>([])
  const error = ref('')

  /** 읽기 순번 — [다시 읽기]를 거듭 눌러 겹쳐도 마지막 읽기만 반영한다 */
  let sequence = 0
  async function load() {
    const current = ++sequence
    const institutions = institutionsWith(hrAccess.access.value ?? [], 'payroll_manager')
    const found: (Choice & { institutionId: string })[] = []
    const seen = new Set<string>()
    let failed = 0
    let message = ''
    await Promise.all(
      institutions.map(async (inst) => {
        try {
          for (const w of await api.rates(inst.value, payrollMonth(todaySeoul()))) {
            if (seen.has(w.worksiteId)) continue
            seen.add(w.worksiteId)
            found.push({
              value: w.worksiteId,
              label: institutions.length > 1 ? `${w.worksiteName} · ${inst.label}` : w.worksiteName,
              institutionId: inst.value,
            })
          }
        } catch (e) {
          failed++
          message = hrFail('payroll.sites', e, '급여 관리 기관의 현장을 불러오지 못했습니다.')
        }
      }),
    )
    if (current !== sequence) return
    sites.value = found.sort((a, b) => a.label.localeCompare(b.label, 'ko'))
    // 여러 기관이 실패하면 마지막 까닭 하나로 한 기관만 탓하지 않는다
    error.value = failed > 1 ? '급여 관리 기관 여러 곳의 현장을 불러오지 못했습니다.' : message
  }

  return { sites, error, load }
}
