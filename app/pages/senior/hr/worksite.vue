<!-- HR 근무지 — 담당(operator)이 근무지 한 달의 근무일 변경·출결 대조·급여 작성을 한 화면에서 처리한다 (/dbo/hr query:worksite_month) -->
<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import type { HrWorksiteMonth } from '~/types/hr'

useAdminHeader().setHeader('HR 근무지')

type Tab = 'schedule' | 'attendance' | 'payroll'
const TABS: { key: Tab; label: string }[] = [
  { key: 'schedule', label: '근무일 변경' },
  { key: 'attendance', label: '출결 대조' },
  { key: 'payroll', label: '급여' },
]

const api = useHrApi()
const hrAccess = useHrAccess()
const route = useRoute()
const router = useRouter()

const today = todaySeoul()
const months = hrMonths(today)
/** 처음 달은 이번 달 — 목록 첫째는 다음 달(미리 낸 신청용)이다 */
const month = ref(months[1]!.value)
const sites = computed(() => operatorSites(hrAccess.access.value ?? []))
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
    data.value = null
    loadError.value = hrErrorMessage(e, '근무지 한 달 기록을 불러오지 못했습니다.')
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
  if (!worksiteId.value) worksiteId.value = sites.value[0]?.value ?? ''
})
</script>

<template>
  <div class="flex flex-col gap-6">
    <EmptyState
      v-if="hrAccess.access.value && sites.length === 0"
      icon="i-lucide-briefcase"
      title="맡은 HR 근무지가 없습니다."
      description="HR 담당 권한은 운영관리자가 「HR 설정」에서 줍니다."
    />
    <p v-else-if="hrAccess.failed.value && !hrAccess.access.value" role="alert" class="text-sm text-red-600">
      HR 권한을 확인하지 못했습니다. 잠시 뒤 새로고침해 주세요.
    </p>

    <template v-else>
      <div class="flex flex-wrap items-center gap-2">
        <PillSelect v-model="worksiteId" :options="sites" />
        <PillSelect v-model="month" :options="months" />
        <AppButton variant="outline" :loading="loading" @click="load">새로고침</AppButton>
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
        <HrAttendancePanel v-else-if="tab === 'attendance'" :data="data" :today="today" @changed="load" />
        <HrPayrollPanel
          v-else
          :data="data"
          :worksite-id="worksiteId"
          :month="month"
          :today="today"
          @changed="load"
          @go-tab="(t: Tab) => (tab = t)"
        />
      </template>
    </template>
  </div>
</template>
