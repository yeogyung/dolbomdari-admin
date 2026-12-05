<!-- HR 근무지 — 담당(operator)·급여 관리자가 근무지 한 달의 근무일 변경·출결 확인을 한 화면에서 처리한다 (/dbo/hr query:worksite_month) -->
<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import type { HrWorksiteMonth } from '~/types/hr'

useAdminHeader().setHeader('HR 근무지')

type Tab = 'schedule' | 'attendance'
const TABS: { key: Tab; label: string }[] = [
  { key: 'schedule', label: '근무일 변경' },
  { key: 'attendance', label: '출결 확인' },
]

const api = useHrApi()
const hrAccess = useHrAccess()
const route = useRoute()
const router = useRouter()

const today = todaySeoul()
const months = hrMonths(today)
/** 처음 달은 주소의 달(개인별 월 급여의 [출결 확인])이 고를 수 있는 달이면 그것, 아니면 이번 달 — 목록 첫째는 다음 달(미리 낸 신청용)이다 */
const queryMonth = String(route.query.month ?? '')
const month = ref(months.some((m) => m.value === queryMonth) ? queryMonth : months[1]!.value)
/** 급여 관리자 기관의 HR 근무지 — `rates` 응답에서 기관마다 한 번 읽는다 */
const managerSites = ref<{ label: string; value: string }[]>([])
const sites = computed(() => {
  const own = operatorSites(hrAccess.access.value ?? [])
  const seen = new Set(own.map((s) => s.value))
  return [...own, ...managerSites.value.filter((s) => !seen.has(s.value))]
})
async function loadManagerSites() {
  siteError.value = ''
  const institutions = institutionsWith(hrAccess.access.value ?? [], 'payroll_manager')
  const several = (hrAccess.access.value ?? []).reduce((set, a) => set.add(a.institutionId), new Set<string>()).size > 1
  const found: { label: string; value: string }[] = []
  const seen = new Set<string>()
  await Promise.all(
    institutions.map(async (inst) => {
      try {
        for (const w of await api.rates(inst.value, payrollMonth(currentMonth))) {
          if (seen.has(w.worksiteId)) continue
          seen.add(w.worksiteId)
          found.push({ value: w.worksiteId, label: several ? `${w.worksiteName} · ${inst.label}` : w.worksiteName })
        }
      } catch (e) {
        siteError.value = hrFail('worksite.sites', e, '급여 관리 기관의 근무지를 불러오지 못했습니다.')
      }
    }),
  )
  managerSites.value = found.sort((a, b) => a.label.localeCompare(b.label, 'ko'))
}
/** 급여 관리자 근무지를 다시 읽는다 — 일부 기관이 실패했을 때 오류 줄의 [다시 읽기]와 [새로고침]이 쓴다 */
async function retrySites() {
  await loadManagerSites()
  if (!worksiteId.value) worksiteId.value = sites.value[0]?.value ?? ''
}
async function refresh() {
  if (siteError.value) await retrySites()
  await load()
}
const siteError = ref('')
const sitesReady = ref(false)
const currentMonth = today.slice(0, 7)
const worksiteId = ref('')
const tab = ref<Tab>(TABS.some((t) => t.key === route.query.tab) ? (route.query.tab as Tab) : 'schedule')
watch(tab, (t) => router.replace({ query: { ...route.query, tab: t } }))

const data = ref<HrWorksiteMonth | null>(null)
const loading = ref(false)
const loadError = ref('')

/** 조회 순번 — 근무지·달을 빨리 바꿔도 마지막 조회만 반영한다 */
let sequence = 0
async function load() {
  if (!worksiteId.value) return
  const current = ++sequence
  loading.value = true
  try {
    const res = await api.worksiteMonth(worksiteId.value, payrollMonth(month.value))
    if (current !== sequence) return
    data.value = res
    loadError.value = ''
  } catch (e) {
    if (current !== sequence) return
    // 같은 근무지·달을 다시 읽다 실패하면 앞 내용을 둔다 — 비우면 패널이 내려가며 여러 건 대조의 실패 명단·열린 창이 사라진다.
    // 근무지·달을 바꾸면 위 watch 가 먼저 비운다. 처리는 서버가 다시 판정하므로 앞 내용으로 눌러도 잘못 저장되지 않는다
    const message = hrFail('worksite.load', e, '근무지 한 달 기록을 불러오지 못했습니다.')
    loadError.value = data.value ? `새로 읽지 못해 아래는 앞서 읽은 내용입니다. ${message}` : message
  } finally {
    if (current === sequence) loading.value = false
  }
}

watch(sites, (list) => {
  if (!list.some((s) => s.value === worksiteId.value)) worksiteId.value = list[0]?.value ?? ''
})
watch([worksiteId, month], () => {
  data.value = null
  load()
})

/** 기다리는 근무일 변경 수 — 탭에 붙인다 */
const pendingCount = computed(() => data.value?.schedule.filter((r) => r.status === 'pending').length ?? 0)

onMounted(async () => {
  await hrAccess.load(true)
  await loadManagerSites()
  sitesReady.value = true
  // 주소의 근무지(개인별 월 급여의 [출결 확인])가 고를 수 있는 곳이면 그것을 연다
  const wanted = String(route.query.worksite ?? '')
  if (sites.value.some((s) => s.value === wanted)) worksiteId.value = wanted
  else if (!worksiteId.value) worksiteId.value = sites.value[0]?.value ?? ''
})
</script>

<template>
  <div class="flex flex-col gap-6">
    <div v-if="siteError" role="alert" class="flex flex-wrap items-center gap-3 text-sm text-red-600">
      <span>{{ siteError }} 목록이 일부만 보일 수 있습니다.</span>
      <AppButton size="sm" variant="outline" @click="retrySites">다시 읽기</AppButton>
    </div>
    <EmptyState
      v-if="hrAccess.access.value && sitesReady && sites.length === 0 && !siteError"
      icon="i-lucide-briefcase"
      title="맡은 HR 근무지가 없습니다."
      description="HR 담당 권한은 운영관리자가 「HR 설정」에서 줍니다."
    />
    <p v-else-if="hrAccess.failed.value && !hrAccess.access.value" role="alert" class="text-sm text-red-600">
      HR 권한을 확인하지 못했습니다. 잠시 뒤 새로고침해 주세요.
    </p>

    <template v-else-if="sitesReady && sites.length">
      <div class="flex flex-wrap items-center gap-2">
        <PillSelect v-model="worksiteId" :options="sites" />
        <PillSelect v-model="month" :options="months" />
        <AppButton variant="outline" :loading="loading" @click="refresh">새로고침</AppButton>
      </div>

      <div role="tablist" class="flex gap-1 border-b border-hairline">
        <button
          v-for="t in TABS"
          :key="t.key"
          type="button"
          role="tab"
          :aria-selected="tab === t.key"
          class="relative flex items-center gap-1.5 px-4 py-2.5 text-sm transition-colors"
          :class="tab === t.key ? 'font-semibold text-brand-500' : 'font-medium text-muted hover:text-body'"
          @click="tab = t.key"
        >
          <span v-if="tab === t.key" class="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-brand-500" aria-hidden="true" />
          {{ t.label }}
          <span
            v-if="t.key === 'schedule' && pendingCount > 0"
            class="rounded-full bg-down-soft px-2 py-0.5 text-[11px] font-semibold text-down tabular-nums"
            :aria-label="`기다리는 신청 ${pendingCount}건`"
          >
            {{ pendingCount }}
          </span>
        </button>
      </div>

      <p v-if="loadError" role="alert" class="text-sm text-red-600">{{ loadError }}</p>
      <div v-if="loading && !data" class="flex justify-center py-16"><AppSpinner /></div>

      <template v-if="data">
        <HrSchedulePanel v-if="tab === 'schedule'" :data="data" :worksite-id="worksiteId" :today="today" @changed="load" />
        <HrAttendancePanel v-else :data="data" :worksite-id="worksiteId" :month="month" @changed="load" />
      </template>
    </template>
  </div>
</template>
