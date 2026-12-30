<!-- HR 개인 급여 상세 — 급여 관리자가 한 사람·현장·달의 날짜별 시간을 보완하고 지급·공제를 확인한 뒤 명세서와 함께 확정한다 (/dbo/hr/query:payroll_person) -->
<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import type { HrDay, HrPayrollPerson } from '~/types/hr'
import type { PersonKey } from '~/composables/useHrApi'
import type { Column } from '~/types/table'

useAdminHeader().setHeader('개인 급여 상세')

const api = useHrApi()
const hrAccess = useHrAccess()
const managerSites = useHrManagerSites()
const route = useRoute()

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const worksiteId = computed(() => String(route.query.worksite ?? ''))
const directoryId = computed(() => String(route.query.directory ?? ''))
/** 'YYYY-MM' */
const month = computed(() => String(route.query.month ?? '').slice(0, 7))
const validQuery = computed(() => UUID.test(worksiteId.value) && UUID.test(directoryId.value) && /^\d{4}-\d{2}$/.test(month.value))
const personKey = computed<PersonKey>(() => ({
  worksiteId: worksiteId.value,
  directoryId: directoryId.value,
  payrollMonth: payrollMonth(month.value),
}))
const keyText = computed(() => `${worksiteId.value}|${directoryId.value}|${month.value}`)

const institutions = computed(() => institutionsWith(hrAccess.access.value ?? [], 'payroll_manager'))
const accessReady = ref(false)
const worksiteName = computed(() => managerSites.sites.value.find((s) => s.value === worksiteId.value)?.label ?? '')

const person = ref<HrPayrollPerson | null>(null)
const loading = ref(false)
const loadError = ref('')
/** 확정 중(확정 패널) — 시간 보완·항목·위 버튼을 잠근다 */
const confirming = ref(false)
/** 항목 처리 중(지급·공제) — 확정 버튼을 잠근다 */
const itemsBusy = ref(false)
/** 여러 현장 · 기관 별도 정산 — 이 화면의 모든 처리를 끈다 */
const multi = computed(() => person.value?.state === 'multi_worksite')

useBusyLeaveGuard(confirming)

/** 조회 순번 — 늦게 온 앞 응답이 새 값을 덮지 않게 */
let sequence = 0
async function load() {
  if (!validQuery.value) return
  const current = ++sequence
  loading.value = true
  try {
    const res = await api.payrollPerson(worksiteId.value, directoryId.value, payrollMonth(month.value))
    if (current !== sequence) return
    person.value = res
    loadError.value = ''
  } catch (e) {
    if (current !== sequence) return
    // 다시 읽다 실패하면 앞 내용을 두고 그렇다고 알린다. 앞 값으로 확정을 눌러도 서버가 바뀐 값을 막는다(hr_stale_payroll)
    const message = hrFail('payroll.person', e, '개인 급여를 불러오지 못했습니다.')
    loadError.value = person.value ? `새로 읽지 못해 아래는 앞서 읽은 내용입니다. ${message}` : message
  } finally {
    if (current === sequence) loading.value = false
  }
}
watch(keyText, () => {
  person.value = null
  loadError.value = ''
  load()
})

function toList() {
  return navigateTo({ path: '/senior/hr/payroll', query: { worksite: worksiteId.value, month: month.value } })
}
/** 시급 미설정을 풀 곳 — 이 현장 근무지 상세의 월 시급, 이 달로(다른 달에 넣으면 이 달은 계속 미설정이다) */
const ratesLink = computed(() => hrRateLink(worksiteId.value, month.value))
/** 처리 안 된 근무일 변경 신청을 처리할 곳 — 근무표의 「근무일 변경」 탭, 이 현장·달로 */
const scheduleLink = computed(() => hrScheduleLink(worksiteId.value, month.value))

/* ── 날짜별 근무시간 */
const dayColumns: Column[] = [
  { key: 'workDate', label: '근무일', strong: true },
  { key: 'clock', label: '출근/퇴근' },
  { key: 'checked', label: '확인 시간' },
  { key: 'hrState', label: '확인 상태' },
  { key: 'minutes', label: '인정 분', align: 'right' },
]

/** 인정에 쓴 시각 — 보완했으면 보완 시각(휴게 포함), 자동 인정이면 예정 시각(2026-11 까지는 출결 시각), 인정시간만 조정했으면 전후 분, 옮김·중단은 그 문구 */
function checkedTime(d: HrDay): string {
  const r = d.latestReview
  if (d.hrState === 'reviewed' && r) {
    // 출근부에서 인정시간만 조정한 날 — 실제 시각이 없다
    if (r.adjustedFromMinutes != null) {
      const diff = r.workedMinutes - r.adjustedFromMinutes
      return diff ? `인정시간 조정 ${r.adjustedFromMinutes}분 → ${r.workedMinutes}분` : '예정 시간대로 인정'
    }
    if (!r.actualStart || !r.actualEnd) return HR_OUTCOME_LABELS[r.outcome]
    return `${r.actualStart.slice(0, 5)} – ${r.actualEnd.slice(0, 5)}${r.breakMinutes ? ` · 휴게 ${r.breakMinutes}분` : ''}`
  }
  // 2026년 12월부터는 찍힌 시각이 아니라 예정 근무시간을 인정한다
  if ((d.hrState === 'auto' || d.hrState === 'auto_staff') && d.plannedMinutes != null) return `예정 ${hhmm(d.plannedStart)} – ${hhmm(d.plannedEnd)}`
  if (d.hrState === 'auto' || d.hrState === 'auto_staff') return `${fmtClock(d.startedAt)} – ${fmtClock(d.endedAt)}`
  if (d.hrState === 'rescheduled' || d.hrState === 'suspended') return HR_STATE_LABELS[d.hrState]
  return '—'
}

const reviewing = ref<HrDay | null>(null)
const reviewOpen = computed({
  get: () => !!reviewing.value,
  set: (v: boolean) => {
    if (!v) reviewing.value = null
  },
})
const addOpen = ref(false)

onMounted(async () => {
  await hrAccess.load(true)
  accessReady.value = true
  if (institutions.value.length === 0 || !validQuery.value) return
  await Promise.all([load(), managerSites.load()])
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
    <EmptyState
      v-else-if="!validQuery"
      icon="i-lucide-link-2-off"
      title="주소가 올바르지 않습니다."
      description="개인별 월 급여 목록에서 [개인 상세]로 다시 들어와 주세요."
    >
      <template #action>
        <NuxtLink to="/senior/hr/payroll" class="text-sm font-medium text-brand-500 hover:underline">개인별 월 급여로</NuxtLink>
      </template>
    </EmptyState>

    <template v-else-if="accessReady">
      <div class="flex flex-wrap items-center gap-2" :inert="confirming" :class="confirming ? 'opacity-60' : ''">
        <AppButton variant="outline" color="neutral" icon="i-lucide-arrow-left" @click="toList">목록</AppButton>
        <AppButton variant="outline" :loading="loading" @click="load">새로고침</AppButton>
      </div>

      <div v-if="loadError" role="alert" class="flex flex-wrap items-center gap-3 text-sm text-red-600">
        <span>{{ loadError }}</span>
        <AppButton size="sm" variant="outline" @click="load">다시 읽기</AppButton>
      </div>
      <div v-if="managerSites.error.value" role="alert" class="flex flex-wrap items-center gap-3 text-sm text-red-600">
        <span>{{ managerSites.error.value }} 현장 이름이 비어 보일 수 있습니다.</span>
        <AppButton size="sm" variant="outline" @click="managerSites.load()">다시 읽기</AppButton>
      </div>
      <div v-if="loading && !person" class="flex justify-center py-16"><AppSpinner /></div>

      <template v-if="person">
        <div class="flex flex-wrap items-center gap-3">
          <h2 class="text-xl font-semibold text-ink">{{ person.name }}</h2>
          <span class="text-sm text-muted">{{ worksiteName || '—' }} · {{ monthLabel(month) }}</span>
          <StatusBadge :tone="payStateTone(person.state)">{{ PAY_STATE_LABELS[person.state] }}</StatusBadge>
          <StatusBadge v-if="hasEarlierConfirmation(person)" tone="red">확정본 있음</StatusBadge>
        </div>

        <div v-if="multi" role="status" class="rounded-lg border border-hairline bg-surface-soft px-4 py-3 text-sm text-body">
          <p class="font-semibold text-ink">여러 현장 · 기관 별도 정산</p>
          <p class="mt-1">이 분은 같은 달 다른 HR 현장에도 근무 기록이 있습니다. 시스템은 금액을 만들지 않으니 기관에서 따로 정산해 주세요. 이 화면에서는 보완·항목·확정을 할 수 없습니다.</p>
        </div>
        <p v-else-if="person.state === 'rate_missing'" role="status" class="text-sm text-accent">
          이 달 이 현장의 시급이 아직 없습니다.
          <NuxtLink :to="ratesLink" class="font-medium text-brand-500 hover:underline">시급 설정</NuxtLink>
          에서 먼저 정해 주세요.
        </p>
        <p v-if="person.pendingSchedule && !multi" role="status" class="text-sm text-accent">
          처리하지 않은 근무일 변경 신청이 이 달에 있어 확정할 수 없습니다.
          <NuxtLink :to="scheduleLink" class="font-medium text-brand-500 hover:underline">근무표 「근무일 변경」</NuxtLink>
          에서 먼저 처리해 주세요.
        </p>

        <div class="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div class="flex min-w-0 flex-col gap-6" :inert="confirming" :class="confirming ? 'opacity-60' : ''">
            <section class="flex flex-col gap-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h2 class="text-base font-semibold text-ink">날짜별 근무시간</h2>
                <AppButton size="sm" variant="outline" icon="i-lucide-plus" :disabled="multi" @click="addOpen = true">누락 근무일 추가</AppButton>
              </div>
              <p v-if="person.recognizedMinutes !== null || person.checkCount > 0" class="text-sm text-body tabular-nums">
                <template v-if="person.recognizedMinutes !== null">
                  인정 합계 {{ minutesText(person.recognizedMinutes) }}({{ person.recognizedMinutes.toLocaleString('ko-KR') }}분)
                </template>
                <template v-else-if="person.checkCount > 0">
                  <span class="font-medium text-accent">확인 필요 근무 {{ person.checkCount }}건</span> — 모두 보완해야 인정 합계와 금액이 잡힙니다.
                </template>
              </p>

              <p v-if="person.days.length === 0" class="rounded-lg bg-surface-soft px-4 py-6 text-center text-sm text-body">
                <template v-if="multi">이 달 이 현장 근무 기록이 없습니다.</template>
                <template v-else>이 달 근무 기록이 없습니다. 근무했다면 [누락 근무일 추가]로 넣어 주세요.</template>
              </p>
              <DataTable v-else :columns="dayColumns" :rows="person.days" :total="person.days.length" :paginated="false">
                <template #cell-workDate="{ row }">
                  <span class="tabular-nums">{{ dayLabel(row.workDate) }}</span>
                  <span class="block text-xs font-normal text-muted tabular-nums">예정 {{ hhmm(row.plannedStart) }} – {{ hhmm(row.plannedEnd) }}</span>
                </template>
                <template #cell-clock="{ row }">
                  <span class="tabular-nums">{{ fmtClock(row.startedAt) }} / {{ row.endedAt ? fmtClock(row.endedAt) : '—' }}</span>
                </template>
                <template #cell-checked="{ row }">
                  <span class="tabular-nums">{{ checkedTime(row as HrDay) }}</span>
                </template>
                <template #cell-hrState="{ row }">
                  <StatusBadge :tone="hrStateTone(row.hrState)">{{ HR_STATE_LABELS[row.hrState as HrDay['hrState']] }}</StatusBadge>
                </template>
                <template #cell-minutes="{ row }">
                  <span v-if="row.minutes === null" class="font-medium text-accent">확인 필요</span>
                  <span v-else class="tabular-nums">{{ row.minutes.toLocaleString('ko-KR') }}분</span>
                </template>
                <template #actions="{ row }">
                  <button
                    v-if="row.hrState !== 'future'"
                    type="button"
                    class="text-sm font-medium text-brand-500 hover:underline disabled:cursor-not-allowed disabled:text-muted disabled:no-underline"
                    :disabled="multi"
                    @click="reviewing = row as HrDay"
                  >
                    시간 보완
                  </button>
                </template>
              </DataTable>
            </section>

            <HrPayItems v-model:busy="itemsBusy" :person="person" :person-key="personKey" :locked="multi" @changed="load" />
          </div>

          <HrConfirmPanel
            :key="keyText"
            v-model:busy="confirming"
            :person="person"
            :person-key="personKey"
            :worksite-name="worksiteName"
            :month="month"
            :disabled="itemsBusy || loading"
            :locked="multi"
            @changed="load"
          />
        </div>

        <HrReviewModal
          v-if="reviewing"
          :key="reviewing.id"
          v-model:open="reviewOpen"
          :day="reviewing"
          :person-name="person.name"
          :rate-won="person.rate?.hourlyRateWon ?? null"
          @saved="load"
        />
        <HrAddDayModal
          v-model:open="addOpen"
          :worksite-id="worksiteId"
          :directory-id="directoryId"
          :month="month"
          :person-name="person.name"
          @saved="load"
        />
      </template>
    </template>
    <div v-else class="flex justify-center py-16"><AppSpinner /></div>
  </div>
</template>
