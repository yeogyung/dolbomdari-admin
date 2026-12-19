<!-- 유기체: 좌측 사이드바 — 앱 스위처 + 앱별 네비게이션 (디자인 시안 기준) -->
<script setup lang="ts">
import { getApps, appKeyForPath, phoneAllows, hrMenuVisible, hrWorkVisible, ATTENDANCE_REQUESTS_PATH, ROSTER_PATH } from '#shared/nav'

const route = useRoute()
const supabase = useSupabase()
const { me, clear } = useAdminRole()

/* 「조정 요청」 메뉴의 기다림 수(QA 2026-11-02 PARTNER-02). 확정하는 담당자·master 만 센다. 옛 서버(404)·실패면 숨는다 */
const pendingRequests = useAttendanceRequestCount()
watch(
  () => me.value?.role,
  (role) => {
    if (role === 'master' || role === 'manager') pendingRequests.refresh()
    else pendingRequests.count.value = null
  },
  { immediate: true },
)
function badgeOf(to: string): string | null {
  if (to === ATTENDANCE_REQUESTS_PATH) return pendingBadge(pendingRequests.count.value)
  return to === ROSTER_PATH ? pendingBadge(pendingChanges.count.value) : null
}
/** 휴대폰 폭에서는 출퇴근 기록만 연다. 나머지 메뉴는 눌리지 않고 「PC에서만 이용」을 적는다(QA 2026-11-02 MOBILE-02) */
const phone = usePhoneWidth()

// 롤을 받기 전에는 메뉴를 그리지 않는다 — 잠깐이라도 권한 밖 메뉴를 보여 주면
// 눌렀을 때 404 를 받고 고장난 것처럼 보인다.
const apps = computed(() => (me.value ? getApps(me.value.role) : []))
const activeKey = computed(() => appKeyForPath(route.path))
const activeApp = computed(
  () => apps.value.find((a) => a.key === activeKey.value) ?? apps.value[0] ?? null,
)

/*
 * HR 메뉴는 HR 권한 행에 따라 보인다(R21, `hrMenuVisible`). 「개인별 월 급여」는 담당자에게 급여 관리자 권한이 있을 때만이다.
 * 근무표·출퇴근 기록의 HR 탭도 같은 권한을 본다(`hrWorkVisible`) — 여기서 읽어 둔다. 대부분의 근무지는 HR 이 아니라
 * 메뉴만 있고 빈 화면이 된다. 권한을 아직 모르거나 못 읽었으면 보인다 — 못 읽었다고 일을 막지 않는다
 */
const hrAccess = useHrAccess()
const hrScoped = computed(() => me.value?.role === 'manager' || me.value?.role === 'worksite')
watch(hrScoped, (scoped) => scoped && hrAccess.load(), { immediate: true })

/*
 * 「근무표」 메뉴의 기다리는 휴가 신청 수 — 시니어가 신청해도 담당에게 알림이 가지 않는다(HR QA 2026-12-14 14행). 내가 처리할 수 있는
 * 것만 서버가 센다. 화면을 켜 둔 채 일하는 담당이 새 신청을 놓치지 않게 화면을 옮길 때와 창으로 돌아올 때도 다시 센다
 */
const pendingChanges = useHrPendingChanges()
const hrWork = computed(() => !!me.value && hrWorkVisible(me.value.role, hrAccess.access.value))
function countPendingChanges() {
  if (hrWork.value) pendingChanges.refresh()
  else pendingChanges.clear()
}
watch([hrWork, () => route.path], countPendingChanges, { immediate: true })
function onVisible() {
  if (document.visibilityState === 'visible') countPendingChanges()
}
onMounted(() => document.addEventListener('visibilitychange', onVisible))
onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisible))
const sections = computed(() =>
  (activeApp.value?.sections ?? [])
    .map((s) => ({
      ...s,
      items: s.items.filter((i) => !me.value || hrMenuVisible(me.value.role, i.to, hrScoped.value ? hrAccess.access.value : null)),
    }))
    .filter((s) => s.items.length > 0),
)

const ROLE_LABEL: Record<string, string> = {
  master: '운영관리자',
  worksite: '수요처 담당자',
  manager: '담당자',
  org: '기관 관리자',
}
const roleLabel = computed(() => ROLE_LABEL[me.value?.role ?? ''] ?? '관리자')

const displayName = computed(() => me.value?.name || '관리자')

/** 로그아웃 중복 클릭 방지 */
const logoutGuard = createClickGuard()

async function logout() {
  clear()
  // 이 브라우저만 로그아웃한다. 기본값(global)은 같은 계정의 앱 세션까지 서버에서 끊는다(QA 2026-11-12 399행)
  await supabase.auth.signOut({ scope: 'local' })
  await navigateTo('/login')
}

function isActive(to: string): boolean {
  if (to === '/' || to === '/senior') return route.path === to
  return route.path === to || route.path.startsWith(to + '/')
}
</script>

<template>
  <aside class="flex h-full w-[232px] shrink-0 flex-col border-r border-hairline bg-white px-3 py-5">
    <!-- 브랜드 -->
    <div class="flex items-center gap-2 px-2">
      <span class="flex size-[26px] items-center justify-center rounded-lg bg-brand-500 text-xs font-bold text-white">돌</span>
      <span class="text-[17px] font-semibold tracking-tight text-ink">돌봄다리 어드민</span>
    </div>

    <!-- 앱 스위처 — 앱이 하나뿐인 롤에게는 고를 것이 없으므로 숨긴다 -->
    <div v-if="apps.length > 1" class="mt-5 grid grid-cols-2 gap-1 rounded-xl bg-surface-soft p-1">
      <NuxtLink
        v-for="a in apps"
        :key="a.key"
        :to="a.home"
        class="flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors"
        :class="activeKey === a.key ? 'bg-white text-brand-500 shadow-sm' : 'text-muted hover:text-body'"
      >
        <UIcon :name="a.icon" class="size-4" />
        {{ a.label }}
      </NuxtLink>
    </div>

    <!-- 네비게이션 -->
    <nav class="mt-5 flex-1 space-y-5 overflow-y-auto">
      <div v-for="(section, si) in sections" :key="si">
        <p v-if="section.label" class="mb-1.5 px-3 text-[11px] font-semibold tracking-wide text-muted-soft uppercase">
          {{ section.label }}
        </p>
        <ul class="space-y-0.5">
          <li v-for="item in section.items" :key="item.to">
            <span
              v-if="phone && !phoneAllows(item.to)"
              aria-disabled="true"
              class="flex cursor-not-allowed items-center gap-2.5 rounded-lg px-3 py-[11px] text-[15px] font-medium text-muted-soft"
            >
              <UIcon :name="item.icon" class="size-[18px] shrink-0" />
              <span class="min-w-0 flex-1 truncate">{{ item.label }}</span>
              <span class="shrink-0 text-[11px] font-semibold">PC에서만 이용</span>
            </span>
            <NuxtLink
              v-else
              :to="item.to"
              class="flex items-center gap-2.5 rounded-lg px-3 py-[11px] text-[15px] transition-colors"
              :class="
                isActive(item.to)
                  ? 'bg-brand-soft font-semibold text-brand-500'
                  : 'font-medium text-body hover:bg-surface-soft'
              "
            >
              <UIcon
                :name="item.icon"
                class="size-[18px] shrink-0"
                :class="isActive(item.to) ? 'text-brand-500' : 'text-body'"
              />
              <span class="truncate">{{ item.label }}</span>
              <!-- 색은 상태 배지(StatusBadge red), 크기는 「PC에서만 이용」 표시를 따른다 -->
              <span
                v-if="badgeOf(item.to)"
                class="ml-auto shrink-0 rounded-full bg-down-soft px-2 py-0.5 text-[11px] font-semibold text-down tabular-nums"
                :aria-label="`기다리는 요청 ${badgeOf(item.to)}건`"
              >
                {{ badgeOf(item.to) }}
              </span>
            </NuxtLink>
          </li>
        </ul>
      </div>
    </nav>

    <!-- 계정 (하단) -->
    <div class="mt-2 flex items-center gap-2.5 border-t border-hairline px-2 pt-3">
      <span class="flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-strong text-xs font-semibold text-muted">
        {{ displayName[0] }}
      </span>
      <div class="min-w-0 flex-1">
        <p class="truncate text-sm font-semibold text-ink">{{ displayName }}</p>
        <p class="text-xs text-muted">{{ roleLabel }}</p>
      </div>
      <button
        type="button"
        class="inline-flex size-7 items-center justify-center rounded-lg text-muted hover:bg-surface-soft"
        aria-label="로그아웃"
        title="로그아웃"
        :disabled="logoutGuard.pending.value"
        @click="logoutGuard.run(logout)"
      >
        <UIcon name="i-lucide-log-out" class="size-4" />
      </button>
    </div>
  </aside>
</template>
