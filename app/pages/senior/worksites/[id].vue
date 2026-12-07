<!-- 근무지 상세 — 기본 정보, 월 시급(급여 관리자), 이 근무지의 근무자·근무 시각(QA 2026-10-11). 이름을 누르면 인적사항 -->
<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import type { Assignment, DirectoryEntry, Program, Worksite } from '~/types/dbo'
import type { HrSetupWorksite } from '~/types/hr'
import { fetchAllPages } from '~/utils/paging'
import { worksiteRoster } from '~/utils/worksiteRoster'

const route = useRoute()
const router = useRouter()
const api = useDboAdmin()
const supabase = useSupabase()
const toast = useToast()
const { setHeader } = useAdminHeader()
const { me, load: loadMe } = useAdminRole()
/** 「목록」 — 목록에서 왔으면 뒤로 가서 필터를 지킨다 */
const backToList = useBackToList('/senior/worksites')
const id = computed(() => String(route.params.id))
setHeader('근무지 상세', [{ label: '근무지·수요처', to: '/senior/worksites' }])

const loading = ref(true)
/** master 면 근무자 표·담당자 이름까지, 담당자(급여 관리자)면 기본 정보와 월 시급만 — 명부 조회가 master 전용 API 다 */
const isMaster = ref(false)
const worksite = ref<Worksite | null>(null)
const programs = ref<Program[]>([])
const assignments = ref<Assignment[]>([])
/**
 * 이름을 붙일 명부 — **전체**를 받는다. 서버 `worksiteId` 필터는 오늘 유효한 배정의 사람만 주어
 * (근무지 목록 인원수와 같은 기준) 지난·앞으로의 배정이 「(명부에 없음)」이 됐다(QA 420행 —
 * 11/26·27 교육용 하루 배정 51건). 명부는 100명 안팎이다.
 */
const people = ref<DirectoryEntry[]>([])

const roster = computed(() => worksiteRoster(assignments.value, people.value))
const programName = computed(() => {
  const pid = worksite.value?.program_id
  return pid ? (programs.value.find((p) => p.id === pid)?.name ?? pid) : '—'
})
const personName = (did: string | null) =>
  did ? (people.value.find((p) => p.id === did)?.name ?? did) : '—'

/*
 * 현장별 월 시급(기획서 「기존 현장 관리에서 현장을 선택한 뒤 월 시급 영역으로 진입」, 2026-12-07 목록 창에서 옮김).
 * 고치는 사람은 그 기관의 급여 관리자다 — master 도 권한 행이 있어야 한다(서버 `require_permission`)
 */
const hrAccess = useHrAccess()
const rateSites = useHrManagerSites()
/** 이 근무지가 급여 관리자 기관의 켜진 HR 근무지면 그 현장(기관 id 를 든다). 아니면 null */
const rateSite = computed(() => rateSites.sites.value.find((s) => s.value === id.value) ?? null)
/**
 * HR 설정의 이 근무지 행 — master 가 고칠 수 없는 까닭(꺼짐·권한 없음)을 가를 때만 쓴다.
 * HR 근무지가 아니면 null, 모르면(담당자 · HR 설정 못 읽음) undefined
 */
const hrSite = ref<HrSetupWorksite | null | undefined>(undefined)
/** HR 권한을 못 읽었거나(`useHrAccess` 는 실패를 던지지 않는다) 급여 관리 현장을 못 읽었는가 — 권한 없음과 다르다 */
const accessFailed = computed(() => hrAccess.failed.value && !hrAccess.access.value)
const rateLoadFailed = computed(() => accessFailed.value || !!rateSites.error.value)
const rateArea = computed(() => worksiteRateArea(!!rateSite.value, hrSite.value, rateLoadFailed.value))
const rateMonths = hrMonths(todaySeoul())
/** 급여월 — 주소(`rateMonth`)에 둔다. 개인별 월 급여의 [시급 설정]이 그 달로 온다(`hrRateLink`). 없거나 고를 수 없으면 이번 달 */
const rateMonth = computed({
  get: () => monthFromQuery(rateMonths, route.query.rateMonth, rateMonths[1]!.value),
  set: (v: string) => {
    void router.replace({ query: { ...route.query, rateMonth: v } })
  },
})

/** 권한은 새로 읽는다 — 같은 탭에서 HR 설정으로 급여 관리자 권한을 받고 와도 월 시급이 보이게 */
async function loadRateSites() {
  await hrAccess.load(true)
  await rateSites.load()
}

async function loadForMaster() {
  // 근무지 단건 API 가 없다. 목록은 300곳 안팎이라 전부 받아 고른다.
  const [all, pg, asg, ppl, setupSite] = await Promise.all([
    api.listAllWorksites(),
    api.listPrograms(),
    fetchAllPages(
      (page, size) => api.listAssignments({ page, size, worksiteId: id.value }),
      (a) => a.id,
    ),
    fetchAllPages((page, size) => api.listDirectory({ page, size }), (d) => d.id),
    // HR 설정을 못 읽으면 HR 근무지인지 모른다 — 급여 관리자가 아니면 월 시급 카드가 빠질 뿐 상세 전체를 막지 않는다
    api
      .hrSetup()
      .then((s) => s.worksites.find((w) => w.worksite_id === id.value) ?? null)
      .catch((e) => {
        console.error('[hr] worksite.setup', e)
        return undefined
      }),
    loadRateSites(),
  ])
  worksite.value = all.find((w) => w.id === id.value) ?? null
  programs.value = pg.items
  assignments.value = asg
  people.value = ppl
  hrSite.value = setupSite
}

/**
 * 담당자 — 급여 관리자 기관의 켜진 HR 근무지만 연다. 근무지 목록(과 RLS `dbo_can_read_worksite`)은 맡은 근무지만 주므로
 * 급여 관리만 하는 현장이면 기본 정보 없이 월 시급만 보인다. 사업 이름은 목록과 같이 RLS 로 읽는다(`dbo_can_read_program`).
 * 권한·현장을 못 읽었으면 돌려보내지 않고 월 시급 카드에 까닭과 [다시 읽기]를 둔다
 */
async function loadForManager(): Promise<boolean> {
  await loadRateSites()
  if (!rateSite.value && !rateLoadFailed.value) {
    toast.add({
      title: '이 근무지 상세를 열 수 없습니다.',
      description: '급여 관리자 권한이 있는 켜진 HR 근무지만 열 수 있습니다.',
      color: 'warning',
    })
    void navigateTo('/senior/worksites')
    return false
  }
  const [all, pg] = await Promise.all([api.listAllWorksites(), supabase.from('dbo_programs').select('id, name')])
  if (pg.error) toast.add({ title: '사업 이름을 불러오지 못했습니다.', description: dboErrorMessage(pg.error), color: 'warning' })
  worksite.value = all.find((w) => w.id === id.value) ?? null
  programs.value = (pg.data ?? []) as Program[]
  return true
}

async function load() {
  loading.value = true
  try {
    const who = me.value ?? (await loadMe())
    isMaster.value = who?.role === 'master'
    // 수요처 계정은 목록으로 돌려보낸다. 목록의 「상세」 링크는 master 와 급여 관리 근무지의 담당자에게만 보인다
    if (!isMaster.value && who?.role !== 'manager') {
      void navigateTo('/senior/worksites')
      return
    }
    if (isMaster.value) await loadForMaster()
    else if (!(await loadForManager())) return
    const name = worksite.value?.name ?? rateSite.value?.label
    if (name) setHeader(name, [{ label: '근무지·수요처', to: '/senior/worksites' }])
  } catch (e: any) {
    toast.add({ title: '근무지 조회 실패', description: dboErrorMessage(e), color: 'error' })
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>

<template>
  <div class="space-y-6">
    <Teleport to="#admin-topbar-actions">
      <AppButton variant="outline" color="neutral" icon="i-lucide-arrow-left" @click="backToList">
        목록
      </AppButton>
    </Teleport>

    <AppSpinner v-if="loading" label="불러오는 중…" />
    <EmptyState v-else-if="!worksite && rateArea === 'none'" description="근무지를 찾을 수 없습니다." />

    <template v-else>
      <AppCard v-if="worksite" padding="lg">
        <template #header>
          <div class="flex items-center gap-3">
            <h2 class="text-[18px] font-semibold text-ink">기본 정보</h2>
            <StatusBadge :tone="lifeStatusTone(worksite.status)">
              {{ lifeStatusLabel(worksite.status) }}
            </StatusBadge>
          </div>
        </template>
        <dl class="grid gap-5 md:grid-cols-2">
          <div>
            <dt class="text-[13px] font-semibold text-muted">사업</dt>
            <dd class="mt-1 text-[15px] text-ink">{{ programName }}</dd>
          </div>
          <div>
            <dt class="text-[13px] font-semibold text-muted">주소</dt>
            <dd class="mt-1 text-[15px] text-ink">{{ worksite.address || '—' }}</dd>
          </div>
          <template v-if="isMaster">
            <div>
              <dt class="text-[13px] font-semibold text-muted">근무지 담당자</dt>
              <dd class="mt-1 text-[15px] text-ink">{{ personName(worksite.care_manager_directory_id) }}</dd>
            </div>
            <div>
              <dt class="text-[13px] font-semibold text-muted">수요처 담당자</dt>
              <dd class="mt-1 text-[15px] text-ink">{{ worksiteContactNames(worksite, people).join(', ') || '—' }}</dd>
            </div>
          </template>
        </dl>
      </AppCard>

      <p v-if="!worksite && !isMaster" class="text-sm text-muted">
        맡은 근무지가 아니어서 기본 정보는 보이지 않습니다.
      </p>

      <!-- 월 시급 — HR 근무지만. 급여 관리자면 고치고, 아니면 까닭을 적는다 -->
      <AppCard v-if="rateArea !== 'none'" padding="lg">
        <template #header>
          <h2 class="text-[18px] font-semibold text-ink">월 시급</h2>
        </template>
        <HrRatePanel
          v-if="rateSite"
          v-model:month="rateMonth"
          :worksite-id="id"
          :institution-id="rateSite.institutionId"
        />
        <p v-else-if="rateArea === 'disabled'" class="text-sm text-body">
          HR 이 꺼진 근무지라 월 시급을 정할 수 없습니다. 「HR 설정」에서 켜 주세요.
        </p>
        <!-- 다시 읽기는 상세 전체를 — 담당자면 그 뒤 권한이 없다고 확인될 때 목록으로 돌아간다 -->
        <div v-else-if="rateArea === 'failed'" role="alert" class="flex flex-wrap items-center gap-3 text-sm text-red-600">
          <span>{{ accessFailed ? 'HR 권한을 확인하지 못했습니다.' : rateSites.error.value }}</span>
          <AppButton size="sm" variant="outline" @click="load">다시 읽기</AppButton>
        </div>
        <p v-else class="text-sm text-body">
          이 근무지 기관의 급여 관리자만 월 시급을 보고 정할 수 있습니다. 「HR 설정」에서 급여 관리자 권한을 받아 주세요.
        </p>
      </AppCard>

      <AppCard v-if="isMaster" padding="none">
        <template #header>
          <h2 class="text-[18px] font-semibold text-ink">근무자</h2>
          <span class="text-sm text-muted tabular-nums">배정 {{ roster.length }}건</span>
        </template>
        <div class="px-8 pt-2 pb-6">
          <EmptyState v-if="!roster.length" description="이 근무지에 배정된 근무자가 없습니다." />
          <table v-else class="w-full border-collapse">
            <thead>
              <tr class="text-[13px] font-semibold text-muted">
                <th class="pr-3 pb-3 text-left">이름</th>
                <th class="pr-3 pb-3 text-left">요일</th>
                <th class="pr-3 pb-3 text-left">시간</th>
                <th class="pr-3 pb-3 text-left">기간</th>
                <th class="pb-3 text-left">명부 상태</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in roster" :key="r.assignment.id">
                <td class="border-t border-hairline py-[15px] pr-3 text-[15px] font-semibold">
                  <!-- 이름을 누르면 인적사항(명부 상세) -->
                  <NuxtLink
                    :to="`/senior/workers/${r.assignment.directory_id}`"
                    class="text-brand-500 hover:underline"
                  >
                    {{ r.name }}
                  </NuxtLink>
                </td>
                <td class="border-t border-hairline py-[15px] pr-3 text-[15px] text-body">
                  {{ weekdaysLabel(r.assignment.weekdays) }}
                </td>
                <td class="border-t border-hairline py-[15px] pr-3 text-[15px] text-body">
                  {{ hhmm(r.assignment.start_time) }} – {{ hhmm(r.assignment.end_time) }}
                </td>
                <td class="border-t border-hairline py-[15px] pr-3 text-[15px] text-body">
                  {{ r.assignment.period_start || '—' }} ~ {{ r.assignment.period_end || '무기한' }}
                </td>
                <td class="border-t border-hairline py-[15px] text-[15px]">
                  <StatusBadge v-if="r.status" :tone="lifeStatusTone(r.status)">
                    {{ lifeStatusLabel(r.status) }}
                  </StatusBadge>
                  <span v-else class="text-muted">—</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </AppCard>
    </template>
  </div>
</template>
