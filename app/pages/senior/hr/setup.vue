<!-- HR 설정 — master 가 HR 기관·HR 근무지(시범 근무지)·권한(근무지 담당·급여 관리자)을 넣고 뺀다, 근무지별 이번 달 시급을 본다 (dbo-admin /hr/*) -->
<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import type { Column } from '~/types/table'
import type { Program, Worksite } from '~/types/dbo'
import type { HrPermission, HrSetup, HrSetupWorksite } from '~/types/hr'
import type { InstitutionRates } from '~/utils/hrSetup'

useAdminHeader().setHeader('HR 설정')

const api = useDboAdmin()
const hrApi = useHrApi()
const toast = useToast()

const setup = ref<HrSetup | null>(null)
const worksites = ref<Worksite[]>([])
const programs = ref<Program[]>([])
const loading = ref(false)
const loadError = ref('')
/** 설정 API 가 아직 배포되지 않은 서버 */
const unsupported = ref(false)

/** 근무지·사업 목록을 못 읽었다 — 설정 표는 되지만 「근무지 넣기」 고르기가 빈다 */
const auxError = ref('')

async function load() {
  loading.value = true
  // 설정과 보조 목록(근무지·사업)을 따로 본다 — 보조 목록 실패가 「서버 배포 전」이나 설정 전체 실패로 읽히지 않게
  const [s, w, p] = await Promise.allSettled([api.hrSetup(), api.listAllWorksites(), api.listPrograms()])
  if (s.status === 'fulfilled') {
    setup.value = s.value
    loadError.value = ''
    unsupported.value = false
  } else {
    // 처리 뒤 다시 읽기가 실패하면 처리 전 표가 남아 「거뒀습니다」 뒤에도 그 행이 보인다 — 비우고 까닭을 적는다
    setup.value = null
    unsupported.value = hrSetupUnsupported(s.reason)
    if (!unsupported.value) console.error('[hr] setup.load', s.reason)
    loadError.value = unsupported.value ? '' : hrSetupErrorMessage(s.reason, '설정을 불러오지 못했습니다.')
  }
  if (w.status === 'fulfilled') worksites.value = w.value
  if (p.status === 'fulfilled') programs.value = p.value.items
  const aux = [w, p].find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined
  if (aux) console.error('[hr] setup.aux', aux.reason)
  auxError.value = aux ? `근무지·사업 목록을 불러오지 못했습니다. 「근무지 넣기」의 고르기가 비어 있을 수 있습니다. ${dboErrorMessage(aux.reason)}` : ''
  loading.value = false
  loadRates()
}
onMounted(load)

/*
 * 이번 달 시급 칸 — 기관마다 `rates` 를 이번 달로 읽는다. 급여 관리자만 읽으므로(master 도 권한 행이 있어야 한다)
 * 권한이 없는 기관은 칸에 「급여 관리자만」이 보인다(`setupRateCell`). 고치기는 근무지 상세의 월 시급에서 한다
 */
const rateMonth = todaySeoul().slice(0, 7)
const rates = ref<Record<string, InstitutionRates>>({})
/** 읽기 순번 — 처리 뒤 다시 읽기가 겹쳐도 마지막 읽기만 반영한다 */
let rateSequence = 0
async function loadRates() {
  const current = ++rateSequence
  const institutions = setup.value?.institutions ?? []
  const entries = await Promise.all(
    institutions.map(async (i): Promise<[string, InstitutionRates]> => {
      try {
        return [i.id, { sites: await hrApi.rates(i.id, payrollMonth(rateMonth)) }]
      } catch (e) {
        const failure = ratesFailure(e)
        if (failure === 'failed') console.error('[hr] setup.rates', e)
        return [i.id, { error: failure }]
      }
    }),
  )
  if (current === rateSequence) rates.value = Object.fromEntries(entries)
}

const institutionName = (id: string) => setup.value?.institutions.find((i) => i.id === id)?.name ?? '—'
const institutionOptions = computed(() => (setup.value?.institutions ?? []).map((i) => ({ label: i.name, value: i.id })))

/** 저장 하나를 돌리고 결과를 알린 뒤 다시 읽는다 — 실패해도 다시 읽어 지금 상태를 보인다. 알림 문구는 결과에 따라 고를 수 있다 */
async function run<T>(work: () => Promise<T>, done: string | ((result: T) => string)): Promise<boolean> {
  try {
    const result = await work()
    toast.add({ title: typeof done === 'function' ? done(result) : done, color: 'success' })
    return true
  } catch (e) {
    console.error('[hr] setup.save', e)
    toast.add({ title: hrSetupErrorMessage(e), color: 'error' })
    return false
  } finally {
    load()
  }
}

/* ── 기관 */
const newInstitution = ref('')
async function addInstitution() {
  const name = newInstitution.value.trim()
  if (!name) return
  if (await run(() => api.createHrInstitution(name), `「${name}」 기관을 만들었습니다.`)) newInstitution.value = ''
}
async function renameInstitution(id: string, current: string) {
  const name = prompt('새 기관 이름', current)?.trim()
  if (!name || name === current) return
  await run(() => api.renameHrInstitution(id, name), '기관 이름을 바꿨습니다.')
}
async function deleteInstitution(id: string, name: string) {
  if (!confirm(`「${name}」 기관을 지우시겠습니까? HR 근무지나 권한이 걸려 있으면 지울 수 없습니다.`)) return
  await run(() => api.deleteHrInstitution(id), '기관을 지웠습니다.')
}

/* ── HR 근무지 */
const siteColumns: Column[] = [
  { key: 'worksite_name', label: '근무지', strong: true },
  { key: 'institution', label: '기관' },
  { key: 'program_name', label: '사업' },
  { key: 'enabled', label: '상태' },
  { key: 'rate', label: `${monthLabel(rateMonth)} 시급`, align: 'right' },
]
const siteRows = computed(() => setup.value?.worksites ?? [])
/** 근무지마다 시급 칸 — 기관의 `rates` 결과에서 고른다 */
const rateCells = computed(() =>
  Object.fromEntries(siteRows.value.map((w) => [w.worksite_id, setupRateCell(w, rates.value[w.institution_id])])),
)

const siteOpen = ref(false)
/** 고르지 않은 칸은 null — SelectField 는 null 일 때만 「… 고르기」를 보인다 */
const siteForm = ref<{ worksiteId: string | null; institutionId: string | null; programId: string | null }>({
  worksiteId: null,
  institutionId: null,
  programId: null,
})
const addable = computed(() => addableWorksites(worksites.value, setup.value?.worksites ?? []))
const siteProgramChoices = computed(() =>
  programChoicesFor(
    worksites.value.find((w) => w.id === siteForm.value.worksiteId),
    programs.value,
  ).map((p) => ({ label: p.name, value: p.id })),
)
function openSite() {
  siteForm.value = { worksiteId: null, institutionId: setup.value?.institutions[0]?.id ?? null, programId: null }
  siteOpen.value = true
}
function pickSiteWorksite(id: string | null) {
  siteForm.value.worksiteId = id
  // 근무지에 사업이 적혀 있으면 그것뿐이다 — 미리 골라 둔다
  const only = siteProgramChoices.value.length === 1 ? siteProgramChoices.value[0]!.value : null
  siteForm.value.programId = only
}
async function submitSite() {
  const { worksiteId, institutionId, programId } = siteForm.value
  if (!worksiteId || !institutionId || !programId) {
    toast.add({ title: '근무지·기관·사업을 모두 고르세요.', color: 'warning' })
    return
  }
  if (await run(() => api.addHrWorksite({ worksiteId, institutionId, programId }), 'HR 근무지로 넣었습니다.')) siteOpen.value = false
}
async function toggleSite(worksiteId: string, name: string | null, enabled: boolean) {
  const label = name ?? '이 근무지'
  if (!enabled && !confirm(`${label}의 HR 을 끄시겠습니까? HR 처리와 시니어 근무·급여 조회가 멈춥니다. 기록은 남습니다.`)) return
  await run(() => api.setHrWorksiteEnabled(worksiteId, enabled), enabled ? 'HR 을 켰습니다.' : 'HR 을 껐습니다.')
}
async function removeSite(worksiteId: string, name: string | null) {
  if (!confirm(`「${name ?? '이 근무지'}」 근무지를 HR 근무지에서 빼시겠습니까? 권한·신청·급여 기록이 있으면 뺄 수 없고, 그때는 끄기를 쓰세요.`)) return
  await run(() => api.removeHrWorksite(worksiteId), 'HR 근무지에서 뺐습니다.')
}

/* ── 권한 */
const accessColumns: Column[] = [
  { key: 'institutionName', label: '기관' },
  { key: 'permission', label: '권한' },
  { key: 'worksiteName', label: '근무지' },
  { key: 'personName', label: '이름', strong: true },
]
const accessFilter = ref('')
const accessRows = computed(() => {
  const rows = setup.value ? accessViews(setup.value) : []
  return accessFilter.value ? rows.filter((r) => r.institutionId === accessFilter.value) : rows
})

const grantOpen = ref(false)
const grantForm = ref<{ institutionId: string | null; permission: HrPermission; worksiteId: string | null; profileId: string | null }>({
  institutionId: null,
  permission: 'operator',
  worksiteId: null,
  profileId: null,
})
const grantSites = computed(() =>
  (setup.value?.worksites ?? [])
    .filter((w) => w.institution_id === grantForm.value.institutionId)
    .map((w) => ({ label: w.worksite_name ?? '—', value: w.worksite_id })),
)
const grantPeople = computed(() =>
  grantCandidates(
    setup.value?.people ?? [],
    grantForm.value.permission,
    grantForm.value.permission === 'operator' ? grantForm.value.worksiteId || null : null,
  ),
)
const permissionOptions = (Object.keys(HR_PERMISSION_LABELS) as HrPermission[]).map((p) => ({
  label: HR_PERMISSION_LABELS[p],
  value: p,
}))
function openGrant() {
  grantForm.value = {
    institutionId: accessFilter.value || setup.value?.institutions[0]?.id || null,
    permission: 'operator',
    worksiteId: null,
    profileId: null,
  }
  grantOpen.value = true
}
async function submitGrant() {
  const { institutionId, permission, worksiteId, profileId } = grantForm.value
  const operator = permission === 'operator'
  if (!institutionId || !profileId || (operator && !worksiteId)) {
    toast.add({ title: operator ? '기관·근무지·사람을 모두 고르세요.' : '기관과 사람을 고르세요.', color: 'warning' })
    return
  }
  const ok = await run(
    () =>
      api.grantHrAccess({
        profileId,
        institutionId,
        permission,
        worksiteId: operator ? worksiteId : null,
      }),
    // 서버는 같은 권한이 이미 있으면 새로 만들지 않고 그 행을 duplicate 로 돌려준다
    (res) => (res.duplicate ? '이미 있는 권한입니다. 바뀐 것은 없습니다.' : '권한을 줬습니다.'),
  )
  if (ok) grantOpen.value = false
}
async function revoke(id: string, label: string) {
  if (!confirm(`${label} 권한을 거두시겠습니까?`)) return
  await run(() => api.revokeHrAccess(id), '권한을 거뒀습니다.')
}
</script>

<template>
  <div class="flex flex-col gap-8">
    <EmptyState
      v-if="unsupported"
      icon="i-lucide-info"
      title="서버에 HR 설정 기능이 아직 배포되지 않았습니다."
      description="서버 dbo-admin 함수를 배포한 뒤 다시 열어 주세요."
    />

    <template v-else>
      <p class="text-sm text-muted">
        HR 은 시범 근무지에서만 돕니다. 기관을 만들고, 근무지를 HR 근무지로 넣은 뒤, 근무지마다 근무지 담당을 주고 기관에 급여 관리자를 줍니다.
        급여 관리자는 운영관리자나 담당자 계정이 받을 수 있고(수요처 계정은 받을 수 없습니다), 개인별로 그 달을 확정하고 명세서를 게시합니다.
      </p>
      <p v-if="loadError" role="alert" class="text-sm text-red-600">{{ loadError }}</p>
      <p v-if="auxError" class="text-sm font-medium text-accent">{{ auxError }}</p>

      <!-- 기관 -->
      <AppCard>
        <h2 class="text-base font-semibold text-ink">기관</h2>
        <ul class="mt-3 divide-y divide-hairline">
          <li v-for="i in setup?.institutions ?? []" :key="i.id" class="flex items-center justify-between gap-3 py-2.5">
            <span class="font-medium text-ink">{{ i.name }}</span>
            <span class="flex gap-3">
              <button type="button" class="text-sm font-medium text-brand-500 hover:underline" @click="renameInstitution(i.id, i.name)">
                이름 바꾸기
              </button>
              <button type="button" class="text-sm font-medium text-down hover:underline" @click="deleteInstitution(i.id, i.name)">
                지우기
              </button>
            </span>
          </li>
          <li v-if="setup && setup.institutions.length === 0" class="py-2.5 text-sm text-muted">아직 기관이 없습니다.</li>
        </ul>
        <form class="mt-3 flex gap-2" @submit.prevent="addInstitution">
          <div class="flex-1"><TextField v-model="newInstitution" placeholder="새 기관 이름 (예: 서울노인복지센터)" /></div>
          <AppButton type="submit" variant="outline" :disabled="!newInstitution.trim()">기관 추가</AppButton>
        </form>
      </AppCard>

      <!-- HR 근무지 -->
      <section class="flex flex-col gap-3">
        <div class="flex items-center justify-between">
          <h2 class="text-base font-semibold text-ink">HR 근무지</h2>
          <AppButton icon="i-lucide-plus" size="sm" :disabled="!setup?.institutions.length" @click="openSite">근무지 넣기</AppButton>
        </div>
        <DataTable
          :columns="siteColumns"
          :rows="siteRows"
          row-key="worksite_id"
          :loading="loading"
          :total="siteRows.length"
          :paginated="false"
          empty-text="HR 근무지가 없습니다. 기관을 만든 뒤 근무지를 넣으세요."
        >
          <template #cell-institution="{ row }">{{ institutionName(row.institution_id) }}</template>
          <template #cell-enabled="{ row }">
            <StatusBadge :tone="row.enabled ? 'green' : 'gray'">{{ row.enabled ? '켜짐' : '꺼짐' }}</StatusBadge>
            <span v-if="hrWorksiteWarning(row as HrSetupWorksite)" class="mt-1 block max-w-xs text-xs font-medium text-accent">
              {{ hrWorksiteWarning(row as HrSetupWorksite) }}
            </span>
          </template>
          <template #cell-rate="{ row }">
            <span
              class="tabular-nums"
              :class="{
                'font-medium text-ink': rateCells[row.worksite_id]?.tone === 'value',
                'font-medium text-accent': rateCells[row.worksite_id]?.tone === 'warn',
                'text-muted': rateCells[row.worksite_id]?.tone === 'muted',
              }"
            >
              {{ rateCells[row.worksite_id]?.text }}
            </span>
          </template>
          <template #actions="{ row }">
            <div class="flex items-center justify-end gap-3">
              <!-- 근무지 상세 — 기본 정보·월 시급(급여 관리자가 고친다)·근무자 -->
              <NuxtLink :to="`/senior/worksites/${row.worksite_id}`" class="text-sm font-medium text-brand-500 hover:underline">상세</NuxtLink>
              <button
                type="button"
                class="text-sm font-medium text-brand-500 hover:underline"
                @click="toggleSite(row.worksite_id, row.worksite_name, !row.enabled)"
              >
                {{ row.enabled ? '끄기' : '켜기' }}
              </button>
              <button type="button" class="text-sm font-medium text-down hover:underline" @click="removeSite(row.worksite_id, row.worksite_name)">
                빼기
              </button>
            </div>
          </template>
        </DataTable>
      </section>

      <!-- 권한 -->
      <section class="flex flex-col gap-3">
        <div class="flex items-center justify-between">
          <h2 class="text-base font-semibold text-ink">권한</h2>
          <AppButton icon="i-lucide-plus" size="sm" :disabled="!setup?.institutions.length" @click="openGrant">권한 주기</AppButton>
        </div>
        <DataTable
          :columns="accessColumns"
          :rows="accessRows"
          :loading="loading"
          :total="accessRows.length"
          :paginated="false"
          empty-text="준 권한이 없습니다."
        >
          <template #toolbar>
            <PillSelect v-model="accessFilter" :options="[{ label: '기관 전체', value: '' }, ...institutionOptions]" />
          </template>
          <template #cell-permission="{ row }">{{ HR_PERMISSION_LABELS[row.permission as HrPermission] }}</template>
          <template #cell-worksiteName="{ row }">{{ row.worksiteName ?? '기관 전체' }}</template>
          <template #cell-personName="{ row }">
            <span class="font-medium text-ink">{{ row.personName }}</span>
            <span class="ml-1.5 text-xs text-muted">{{ row.personRole }}</span>
            <span v-if="row.warning" class="mt-1 block max-w-xs text-xs font-medium text-accent">{{ row.warning }}</span>
          </template>
          <template #actions="{ row }">
            <button
              type="button"
              class="text-sm font-medium text-down hover:underline"
              @click="revoke(row.id, `${row.personName}의 ${HR_PERMISSION_LABELS[row.permission as HrPermission]}`)"
            >
              거두기
            </button>
          </template>
        </DataTable>
      </section>
    </template>

    <AppModal v-model:open="siteOpen" title="근무지를 HR 에 넣기" width="max-w-lg">
      <div class="space-y-4">
        <FormField label="근무지" required hint="운영 중이고 아직 HR 이 아닌 근무지입니다.">
          <SelectField
            :model-value="siteForm.worksiteId"
            :options="addable.map((w) => ({ label: w.name, value: w.id }))"
            placeholder="근무지 고르기"
            @update:model-value="(v) => pickSiteWorksite(v == null ? null : String(v))"
          />
        </FormField>
        <FormField label="기관" required>
          <SelectField v-model="siteForm.institutionId" :options="institutionOptions" placeholder="기관 고르기" />
        </FormField>
        <FormField label="사업" required hint="근무지에 사업이 적혀 있으면 그 사업만 고를 수 있습니다. 기관·사업은 넣은 뒤 바꿀 수 없습니다.">
          <SelectField v-model="siteForm.programId" :options="siteProgramChoices" placeholder="사업 고르기" :disabled="!siteForm.worksiteId" />
        </FormField>
      </div>
      <template #footer>
        <AppButton variant="outline" color="neutral" size="sm" @click="siteOpen = false">취소</AppButton>
        <AppButton size="sm" @click="submitSite">넣기</AppButton>
      </template>
    </AppModal>

    <AppModal v-model:open="grantOpen" title="권한 주기" width="max-w-lg">
      <div class="space-y-4">
        <FormField label="기관" required>
          <SelectField
            v-model="grantForm.institutionId"
            :options="institutionOptions"
            placeholder="기관 고르기"
            @update:model-value="
              () => {
                grantForm.worksiteId = null
                grantForm.profileId = null
              }
            "
          />
        </FormField>
        <FormField label="권한" required :hint="HR_PERMISSION_HINTS[grantForm.permission]">
          <SelectField
            v-model="grantForm.permission"
            :options="permissionOptions"
            @update:model-value="
              () => {
                grantForm.worksiteId = null
                grantForm.profileId = null
              }
            "
          />
        </FormField>
        <FormField v-if="grantForm.permission === 'operator'" label="근무지" required>
          <SelectField
            v-model="grantForm.worksiteId"
            :options="grantSites"
            placeholder="HR 근무지 고르기"
            @update:model-value="() => (grantForm.profileId = null)"
          />
        </FormField>
        <FormField label="사람" required :hint="grantForm.permission === 'operator' ? '수요처 계정은 자기 근무지만 담당할 수 있습니다.' : undefined">
          <SelectField
            v-model="grantForm.profileId"
            :options="grantPeople"
            :placeholder="grantPeople.length ? '사람 고르기' : '줄 수 있는 계정이 없습니다'"
            :disabled="grantForm.permission === 'operator' && !grantForm.worksiteId"
          />
        </FormField>
      </div>
      <template #footer>
        <AppButton variant="outline" color="neutral" size="sm" @click="grantOpen = false">취소</AppButton>
        <AppButton size="sm" @click="submitGrant">주기</AppButton>
      </template>
    </AppModal>
  </div>
</template>
