<!-- HR 개인별 월 급여 — 급여 관리자가 현장·급여월의 명단마다 확인 근무·지급 예상액·급여 준비 상태를 보고 개인 상세로 가고, 엑셀(급여대장·지급·공제 항목)로 받는다 (/dbo/hr/query:payroll_month) -->
<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import type { HrPayrollRow } from '~/types/hr'
import type { Column } from '~/types/table'

useAdminHeader().setHeader('개인별 월 급여')

const api = useHrApi()
const hrAccess = useHrAccess()
const managerSites = useHrManagerSites()
const route = useRoute()
const router = useRouter()

const months = hrMonths(todaySeoul())
/**
 * 주소의 달(개인 상세에서 돌아올 때)이 고를 수 있는 달이면 그것, 아니면 지난달이다. M월 급여는 M+1월에 처리한다.
 * 목록 첫째는 다음 달, 둘째는 이번 달이다.
 */
const queryMonth = String(route.query.month ?? '')
const month = ref(months.some((m) => m.value === queryMonth) ? queryMonth : months[2]!.value)
const worksiteId = ref('')
const institutions = computed(() => institutionsWith(hrAccess.access.value ?? [], 'payroll_manager'))
const accessReady = ref(false)
const sitesReady = ref(false)
const sites = managerSites.sites
const site = computed(() => sites.value.find((s) => s.value === worksiteId.value) ?? null)

const rows = ref<HrPayrollRow[] | null>(null)
const loading = ref(false)
const loadError = ref('')

const columns: Column[] = [
  { key: 'name', label: '대상', strong: true },
  { key: 'site', label: '기준 현장' },
  { key: 'minutes', label: '확인 근무' },
  { key: 'pay', label: '지급 예상액', align: 'right' },
  { key: 'state', label: '상태' },
]
const tableRows = computed(() => (rows.value ?? []).map((r) => ({ ...r, site: site.value?.label ?? '' })))

const toast = useToast()
/** 보고 있는 현장·달의 목록을 엑셀로 — 첫 시트 급여대장, 둘째 시트 지급·공제 항목(HR QA 2026-12-14 67행) */
function exportExcel() {
  if (!rows.value?.length || !site.value) return
  try {
    downloadWorkbook(payrollExcelFileName(site.value.label, month.value), payrollExcelSheets(rows.value))
  } catch (e) {
    console.error('[hr] 개인별 월 급여 엑셀 실패', e)
    toast.add({ title: '엑셀 내보내기 실패', description: e instanceof Error ? e.message : undefined, color: 'error' })
  }
}

/** 조회 순번 — 현장·달을 빨리 바꿔도 마지막 조회만 반영한다 */
let sequence = 0
async function load() {
  if (!worksiteId.value) return
  const current = ++sequence
  loading.value = true
  try {
    const res = await api.payrollMonth(worksiteId.value, payrollMonth(month.value))
    if (current !== sequence) return
    rows.value = res
    loadError.value = ''
  } catch (e) {
    if (current !== sequence) return
    // 같은 현장·달을 다시 읽다 실패하면 앞 내용을 두고 그렇다고 알린다. 현장·달을 바꾸면 아래 watch 가 먼저 비운다
    const message = hrFail('payroll.month', e, '개인별 월 급여를 불러오지 못했습니다.')
    loadError.value = rows.value ? `새로 읽지 못해 아래는 앞서 읽은 내용입니다. ${message}` : message
  } finally {
    if (current === sequence) loading.value = false
  }
}

/** 아직 열지 못한 현장 — 주소로 들어왔거나 보던 현장이 현장 목록 일부를 못 읽어 빠졌으면 다시 읽은 뒤 연다 */
let wantedSite = String(route.query.worksite ?? '')
/** 그 현장을 못 연 까닭 — 다른 현장을 조용히 열지 않고 알린다 */
const siteMissing = ref('')
/** 현장 목록을 읽은 뒤 열 현장을 정한다(`pickSite`) */
function applySites() {
  const wanted = worksiteId.value || wantedSite
  const picked = pickSite(sites.value, wanted, !!managerSites.error.value)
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
async function retrySites() {
  await managerSites.load()
  applySites()
}
async function refresh() {
  if (managerSites.error.value) await retrySites()
  await load()
}

watch([worksiteId, month], () => {
  // 개인 상세에서 뒤로 오면 같은 현장·달이 열리게 주소에 둔다. 현장을 못 열었으면 주소의 현장을 그대로 둔다(새로고침하면 다시 찾는다)
  router.replace({ query: { ...route.query, worksite: worksiteId.value || route.query.worksite, month: month.value } })
  if (worksiteId.value) siteMissing.value = ''
  rows.value = null
  loadError.value = ''
  load()
})

/** 출결 보완 필요의 이동처 — 출퇴근 기록의 「출결 확인」 탭. 확인할 근무 없이 처리 안 된 근무일 변경만 막고 있으면 근무표의 「근무일 변경」 탭으로 */
function attendanceLink(r: HrPayrollRow) {
  return r.checkCount === 0 && r.pendingSchedule
    ? hrScheduleLink(worksiteId.value, month.value)
    : hrAttendanceLink(worksiteId.value, month.value)
}
/** 시급 미설정의 이동처 — 이 현장 근무지 상세의 월 시급, 이 달로(다른 달에 넣으면 이 달은 계속 미설정이다) */
const ratesLink = computed(() => hrRateLink(worksiteId.value, month.value))
function personLink(r: HrPayrollRow) {
  return { path: '/senior/hr/payroll/person', query: { worksite: worksiteId.value, directory: r.directoryId, month: month.value } }
}
/** 확인 근무 밑에 붙일 까닭 — 인정 분이 없는 줄만. 확인 필요 근무가 없는데 인정 분이 없으면 그 달 근무 행이 하나도 없다(서버 `person_month`) */
function minutesNote(r: HrPayrollRow): string | null {
  if (r.recognizedMinutes !== null) return null
  if (r.checkCount === 0) return '이 달 근무 기록 없음'
  // 이번 달은 아직 오지 않은 근무일(예정)도 확인 필요로 센다(서버 `person_month`).
  return month.value === months[1]!.value ? `확인 필요 근무 ${r.checkCount}건(이번 달 남은 근무일 포함)` : `확인 필요 근무 ${r.checkCount}건`
}

onMounted(async () => {
  await hrAccess.load(true)
  accessReady.value = true
  if (institutions.value.length === 0) return
  await managerSites.load()
  sitesReady.value = true
  applySites()
})
</script>

<template>
  <div class="flex flex-col gap-6">
    <p v-if="hrAccess.failed.value && !hrAccess.access.value" role="alert" class="text-sm text-red-600">
      HR 권한을 확인하지 못했습니다. 잠시 뒤 새로고침해 주세요.
    </p>
    <EmptyState
      v-else-if="accessReady && hrAccess.access.value && institutions.length === 0"
      icon="i-lucide-banknote"
      title="급여 관리자 권한이 없습니다."
      description="급여 관리자 권한은 운영관리자가 「HR 설정」에서 줍니다."
    />

    <template v-else-if="sitesReady">
      <div v-if="managerSites.error.value" role="alert" class="flex flex-wrap items-center gap-3 text-sm text-red-600">
        <span v-if="siteMissing" class="font-medium">{{ siteMissing }}</span>
        <span>{{ managerSites.error.value }} 현장 목록이 일부만 보일 수 있습니다.</span>
        <AppButton size="sm" variant="outline" @click="retrySites">다시 읽기</AppButton>
      </div>
      <EmptyState
        v-if="sites.length === 0 && !managerSites.error.value"
        icon="i-lucide-briefcase"
        title="켜진 HR 근무지가 없습니다."
        description="HR 근무지는 운영관리자가 「HR 설정」에서 켭니다."
      />

      <template v-else-if="sites.length">
        <div class="flex flex-wrap items-center gap-2">
          <PillSelect v-model="month" :options="months" />
          <PillSelect v-model="worksiteId" :options="sites" />
          <AppButton variant="outline" :loading="loading" @click="refresh">새로고침</AppButton>
          <AppButton variant="outline" color="neutral" icon="i-lucide-download" :disabled="!rows?.length || loading" @click="exportExcel">
            엑셀 다운로드
          </AppButton>
        </div>
        <p class="text-sm text-muted">
          사람마다 출결 확인 → 지급·공제 확인 → 명세서와 함께 확정합니다. 지급 예상액은 확정할 수 있는 상태에서만 보이고, 확정한 달은 확정액입니다.
        </p>

        <div v-if="loadError" role="alert" class="flex flex-wrap items-center gap-3 text-sm text-red-600">
          <span>{{ loadError }}</span>
          <AppButton size="sm" variant="outline" @click="load">다시 읽기</AppButton>
        </div>
        <div v-if="loading && !rows" class="flex justify-center py-16"><AppSpinner /></div>

        <DataTable
          v-else-if="rows"
          :columns="columns"
          :rows="tableRows"
          row-key="directoryId"
          :total="tableRows.length"
          :paginated="false"
          empty-text="이 달 이 현장 명단에 있는 분이 없습니다."
        >
          <template #cell-minutes="{ row }">
            <span v-if="row.recognizedMinutes === null" class="font-medium text-accent">확인 필요</span>
            <span v-else class="tabular-nums">{{ minutesText(row.recognizedMinutes) }}</span>
            <span v-if="minutesNote(row as HrPayrollRow)" class="block text-xs text-muted">{{ minutesNote(row as HrPayrollRow) }}</span>
          </template>
          <template #cell-pay="{ row }">
            <span class="tabular-nums" :class="expectedPayText(row as HrPayrollRow) === '확인 전' ? 'text-muted' : 'font-semibold text-ink'">
              {{ expectedPayText(row as HrPayrollRow) }}
            </span>
            <span v-if="row.state === 'confirmed'" class="block text-xs text-muted">확정액</span>
            <span v-else-if="row.state === 'changed_after_confirm' && row.confirmation" class="block text-xs text-muted tabular-nums">
              확정본 {{ won(row.confirmation.netWon) }}
            </span>
          </template>
          <template #cell-state="{ row }">
            <div class="flex flex-wrap items-center gap-1.5">
              <StatusBadge :tone="payStateTone(row.state)">{{ PAY_STATE_LABELS[row.state as HrPayrollRow['state']] }}</StatusBadge>
              <StatusBadge v-if="hasEarlierConfirmation(row as HrPayrollRow)" tone="red">확정본 있음</StatusBadge>
            </div>
            <!-- 확인할 출결과 함께 남아도 신청으로 바로 가게 문구를 근무일 변경 탭 링크로 둔다(HR QA 2026-12-14 55행) -->
            <NuxtLink
              v-if="row.pendingSchedule"
              :to="hrScheduleLink(worksiteId, month)"
              class="mt-1 block text-xs text-brand-500 hover:underline"
            >
              처리 안 된 근무일 변경 신청
            </NuxtLink>
          </template>
          <template #actions="{ row }">
            <div class="flex justify-end gap-3 text-sm font-medium">
              <template v-if="row.state === 'multi_worksite'">
                <button type="button" disabled class="cursor-not-allowed text-muted" title="여러 현장 · 기관 별도 정산">개인 상세</button>
              </template>
              <template v-else>
                <NuxtLink v-if="row.state === 'attendance_needed'" :to="attendanceLink(row as HrPayrollRow)" class="text-brand-500 hover:underline">
                  출결 확인
                </NuxtLink>
                <NuxtLink v-if="row.state === 'rate_missing'" :to="ratesLink" class="text-brand-500 hover:underline">시급 설정</NuxtLink>
                <NuxtLink :to="personLink(row as HrPayrollRow)" class="text-brand-500 hover:underline">개인 상세</NuxtLink>
              </template>
            </div>
          </template>
        </DataTable>
      </template>
    </template>
    <div v-else class="flex justify-center py-16"><AppSpinner /></div>
  </div>
</template>
