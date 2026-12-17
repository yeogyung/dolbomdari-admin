<!-- HR 현장 한 달 — 근무지 담당·급여 관리자가 현장·달을 골라 근무일 변경(근무표 탭) 또는 출결 확인(출퇴근 기록 탭)을 처리한다 (/dbo/hr query:worksite_month) -->
<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import type { HrWorksiteMonth } from '~/types/hr'

const props = defineProps<{ kind: 'schedule' | 'attendance' }>()
/**
 * 고른 현장·달 — 쓰는 화면이 주소(`useListQuery` 의 `hrWorksite`·`hrMonth`)에 둔다. 이 컴포넌트가 따로 주소를 바꾸면
 * `useListQuery` 가 주소를 통째로 다시 써 서로 지운다
 */
const worksite = defineModel<string>('worksite', { required: true })
const month = defineModel<string>('month', { required: true })

const api = useHrApi()
const hrAccess = useHrAccess()

const today = todaySeoul()
const months = hrMonths(today)
/** 처음 달은 주소의 달(개인별 월 급여의 이동 링크)이 고를 수 있는 달이면 그것, 아니면 이번 달 — 목록 첫째는 다음 달(미리 낸 신청용)이다 */
month.value = monthFromQuery(months, month.value, months[1]!.value)
/** 급여 관리자 기관의 HR 근무지 — 기관마다 `rates` 를 한 번 읽는다(`useHrManagerSites`) */
const managerSites = useHrManagerSites()
const siteError = managerSites.error
const sites = computed(() => {
  const own = operatorSites(hrAccess.access.value ?? [])
  const seen = new Set(own.map((s) => s.value))
  return [...own, ...managerSites.sites.value.filter((s) => !seen.has(s.value))]
})
/** 급여 관리자 근무지를 다시 읽는다 — 일부 기관이 실패했을 때 오류 줄의 [다시 읽기]와 [새로고침]이 쓴다. 열 곳은 아래 `watch(sites)` 가 정한다 */
async function retrySites() {
  await managerSites.load()
}
async function refresh() {
  if (siteError.value) await retrySites()
  await load()
}
const sitesReady = ref(false)
const worksiteId = ref('')

/** 배지의 수는 맡은 근무지 전부의 것이라, 지금 연 근무지·달 밖에서 기다리는 신청이 어디 있는지 알린다 */
const pendingChanges = useHrPendingChanges()
const waitingElsewhere = computed(() =>
  (pendingChanges.items.value ?? []).filter(
    (i) =>
      !(i.worksiteId === worksiteId.value && i.month === month.value) &&
      sites.value.some((s) => s.value === i.worksiteId) &&
      months.some((m) => m.value === i.month),
  ),
)
function openWaiting(i: { worksiteId: string; month: string }) {
  worksiteId.value = i.worksiteId
  month.value = i.month
}

const data = ref<HrWorksiteMonth | null>(null)
const loading = ref(false)
const loadError = ref('')

/** 조회 순번 — 근무지·달을 빨리 바꿔도 마지막 조회만 반영한다 */
let sequence = 0
async function load() {
  if (!worksiteId.value) return
  if (props.kind === 'schedule') pendingChanges.refresh()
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
    // 근무지·달을 바꾸면 아래 watch 가 먼저 비운다. 처리는 서버가 다시 판정하므로 앞 내용으로 눌러도 잘못 저장되지 않는다
    const message = hrFail('worksite.load', e, '근무지 한 달 기록을 불러오지 못했습니다.')
    loadError.value = data.value ? `새로 읽지 못해 아래는 앞서 읽은 내용입니다. ${message}` : message
  } finally {
    if (current === sequence) loading.value = false
  }
}

/** 아직 열지 못한 근무지 — 주소로 들어왔거나(개인별 월 급여의 이동 링크) 보던 곳이 현장 목록 일부를 못 읽어 빠졌으면 다시 읽은 뒤 연다 */
let wantedSite = worksite.value
/** 그 근무지를 못 연 까닭 — 다른 곳을 조용히 열지 않고 알린다 */
const siteMissing = ref('')
/** 목록을 읽은 뒤 열 근무지를 정한다(`pickSite`) */
function applySites() {
  const wanted = worksiteId.value || wantedSite
  const picked = pickSite(sites.value, wanted, !!siteError.value)
  if (picked === null) {
    siteMissing.value = worksiteId.value ? '보던 현장을 다시 불러오지 못했습니다.' : siteMissing.value || '요청한 현장을 불러오지 못했습니다.'
    wantedSite = wanted
    worksiteId.value = ''
    return
  }
  siteMissing.value = ''
  wantedSite = ''
  worksiteId.value = picked
}
// 권한·급여 관리자 근무지를 처음 다 읽기 전(onMounted)에는 고르지 않는다 — 덜 읽은 목록으로 다른 곳을 열게 된다
watch(sites, () => {
  if (sitesReady.value) applySites()
})
watch([worksiteId, month], () => {
  // 새로고침해도 같은 근무지·달이 열리게 주소에 둔다. 근무지를 못 열었으면 주소의 근무지를 그대로 둔다
  if (worksiteId.value) {
    worksite.value = worksiteId.value
    siteMissing.value = ''
  }
  data.value = null
  load()
})

onMounted(async () => {
  await hrAccess.load(true)
  await managerSites.load()
  sitesReady.value = true
  applySites()
})
</script>

<template>
  <div class="flex flex-col gap-6">
    <div v-if="siteError" role="alert" class="flex flex-wrap items-center gap-3 text-sm text-red-600">
      <span v-if="siteMissing" class="font-medium">{{ siteMissing }}</span>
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

      <div v-if="props.kind === 'schedule' && waitingElsewhere.length" class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-body">
        <span>다른 근무지·달에도 기다리는 휴가 신청이 있습니다.</span>
        <button
          v-for="i in waitingElsewhere"
          :key="`${i.worksiteId}:${i.month}`"
          type="button"
          class="font-medium text-brand-500 hover:underline"
          @click="openWaiting(i)"
        >
          {{ i.worksiteName }} {{ monthLabel(i.month) }} {{ i.count }}건
        </button>
      </div>

      <p v-if="loadError" role="alert" class="text-sm text-red-600">{{ loadError }}</p>
      <div v-if="loading && !data" class="flex justify-center py-16"><AppSpinner /></div>

      <template v-if="data">
        <HrSchedulePanel v-if="props.kind === 'schedule'" :data="data" :worksite-id="worksiteId" :today="today" @changed="load" />
        <HrAttendancePanel v-else :data="data" :worksite-id="worksiteId" :month="month" @changed="load" />
      </template>
    </template>
  </div>
</template>
