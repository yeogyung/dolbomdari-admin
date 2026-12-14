<!-- HR 급여 계산과 확정 — 계산 근거·고정 가이드를 보이고 지급일·기관 확인 PDF·확인 체크로 확정·명세서 게시(교체)하며 판마다 이력을 연다 (/dbo/hr/pay:statement_upload_path·confirm, query:manager_statement) -->
<script setup lang="ts">
import { ref, computed, watch, useTemplateRef } from 'vue'
import type { HrConfirmation, HrPayrollPerson } from '~/types/hr'
import { StatementStorageError, type PersonKey } from '~/composables/useHrApi'
import { isMaybeSaved } from '~/utils/managerKnowledge'

const props = defineProps<{
  person: HrPayrollPerson
  personKey: PersonKey
  worksiteName: string
  /** 'YYYY-MM' */
  month: string
  /** 항목을 바꾸는 중이거나 다시 읽는 중 — 확정 버튼만 잠근다 */
  disabled?: boolean
  /** 여러 현장(기관 별도 정산)이면 확정하지 않는다 */
  locked?: boolean
}>()
/** 확정 중 — 상세 화면이 다른 영역을 잠근다 */
const busy = defineModel<boolean>('busy', { default: false })
const emit = defineEmits<{ changed: [] }>()

const api = useHrApi()
const toast = useToast()

const firstDay = computed(() => payrollMonth(props.month))
const form = ref({ payDate: '', file: null as File | null, checked: false, reason: '' })
const fileInput = useTemplateRef<HTMLInputElement>('fileInput')
/** 폼 안의 입력 오류 — 폼이 내려가거나 확정본이 바뀌면 지운다 */
const error = ref('')
/**
 * 확정 결과 안내(서버 거절·기존 판 반복). 다시 읽은 뒤 폼이 내려가도 남아야 해서 폼 밖에 둔다.
 * 다음에 누를 때 지운다
 */
const notice = ref('')

/**
 * 올리기는 됐는데 확정이 실패한 명세서. 같은 파일을 고른 채 다시 누르면 다시 올리지 않고 이 경로로 확정한다.
 * 서버는 같은 경로·같은 지급일의 확정본이 이미 있으면 그것을 돌려준다(응답만 잃은 확정도 두 번 생기지 않는다)
 */
const uploaded = ref<{ path: string; fileName: string; fileSize: number } | null>(null)

const hasConfirmation = computed(() => !!props.person.confirmation)
const buttonLabel = computed(() => (hasConfirmation.value ? '확정본 교체' : '확정·명세서 게시'))
// 끝나지 않은 달은 상태와 상관없이 확정하지 않는다(서버도 거부한다). 명세서를 고르기 전에 이유를 먼저 보인다
const blocked = computed(() => monthNotClosed(props.month, todaySeoul()) ?? canConfirm(props.person, form.value))
/**
 * 확정(바뀐 것 없음)에서 [명세서 교체]를 펼쳤는가. 잘못 붙인 명세서를 사유와 함께 새 PDF 로 바꿀 때만 연다(기획서 19쪽).
 * 접으면 폼이 내려가 아래 watch 가 폼을 비운다.
 */
const replacing = ref(false)
const showForm = computed(() => !props.locked && (props.person.state !== 'confirmed' || replacing.value))

// 확정 상태를 벗어나거나 확정본이 바뀌면(교체 저장·다른 창의 교체) [명세서 교체]를 접는다.
watch([() => props.person.state, () => props.person.confirmation?.id ?? null], ([state, id], [, oldId]) => {
  if (state !== 'confirmed' || id !== oldId) replacing.value = false
})

/** 고른 PDF·올려 둔 경로·파일 칸을 버린다. 같은 이름의 파일을 다시 골라도 change 가 안 나므로 칸 값도 비운다 */
function clearStatement() {
  form.value.file = null
  uploaded.value = null
  if (fileInput.value) fileInput.value.value = ''
}

// 계산 값(인정 분·시급·항목·없음 확인)이 바뀌면 「확인 완료」 체크를 풀고 고른 PDF·올려 둔 경로도 버린다 — 본 적 없는 값으로,
// 또 예전 금액에 맞춰 고른 명세서로 확정하지 않게. 지급일·교체 사유는 금액과 상관없어 둔다.
// 응답을 잃은 확정이 실제로 저장됐다면 다시 읽을 때 확정본 id 가 바뀌어 아래 watch 가 폼을 통째로 비운다
watch(
  () => confirmKey(props.person),
  () => {
    form.value.checked = false
    if (form.value.file || uploaded.value) error.value = '금액이 바뀌어 고른 명세서 PDF를 비웠습니다. 바뀐 금액에 맞는 PDF를 다시 골라 주세요.'
    clearStatement()
  },
)

/** 기본급 칸 — 인정 분과 시급이 모두 있을 때만 식을, 아니면 왜 아직인지 */
const baseText = computed(() => {
  const p = props.person
  if (p.state === 'multi_worksite') return '확인 전 · 여러 현장 · 기관 별도 정산'
  if (!p.rate) return '확인 전 · 이 달 시급 미설정'
  if (p.recognizedMinutes === null || p.basePayWon === null) return '확인 전 · 출결 보완 필요'
  return basePayLine(p.recognizedMinutes, p.rate.hourlyRateWon, p.basePayWon)
})

function pickFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0] ?? null
  error.value = ''
  // 다른 파일을 고르면 앞서 올린 경로는 쓰지 않는다
  uploaded.value = null
  if (!file) {
    form.value.file = null
    return
  }
  const problem = statementFileError(file)
  if (problem) {
    error.value = problem
    form.value.file = null
    input.value = ''
    return
  }
  form.value.file = file
}

function resetForm() {
  form.value = { payDate: '', file: null, checked: false, reason: '' }
  error.value = ''
  clearStatement()
}

// 폼이 내려가거나(확정·여러 현장·[명세서 교체] 접기) 확정본이 바뀌면 고른 파일·올려 둔 경로·체크·지급일·사유·입력 오류를 모두 버린다.
// 폼은 v-if 라 다시 보일 때 파일 칸이 빈 칸으로 새로 생기는데, 남은 `form.file`·`uploaded` 로 [확정본 교체]가 켜져
// 예전 금액에 맞춰 고른 PDF 나 이미 확정에 쓴 경로가 나가지 않게 한다
watch([showForm, () => props.person.confirmation?.id ?? null], ([shown, id], [, oldId]) => {
  if (!shown || id !== oldId) resetForm()
})

/**
 * 응답을 잃은 확정(네트워크·5xx)을 누를 때 알던 판. 다시 읽은 값에 그때 없던 판이 있으면 확정은 저장된 것이다 —
 * 안내를 「저장됐습니다」로 바꾼다. 없으면 「모름」 안내와 올려 둔 경로를 그대로 두어 같은 파일로 다시 누르게 한다
 */
let lostFrom: Pick<HrPayrollPerson, 'confirmation' | 'confirmations'> | null = null
watch(
  () => props.person,
  (p) => {
    if (!lostFrom) return
    const id = p.confirmation?.id
    if (id && isNewConfirmation(id, lostFrom)) notice.value = '응답은 받지 못했지만 확정이 저장됐습니다. 아래 확정 이력을 확인해 주세요.'
    lostFrom = null
  },
)

/** 누르기 전 검사. 통과하면 보낼 명세서 파일, 막히면 null(이유는 `error`) */
function checkForm(): File | null {
  const f = form.value
  error.value = blocked.value ?? ''
  if (!error.value && f.payDate < firstDay.value) error.value = HR_ERROR_TEXT.hr_invalid_pay_date!
  if (!error.value && hasConfirmation.value && f.reason.trim().length > CORRECTION_REASON_MAX) {
    error.value = `교체 사유는 ${CORRECTION_REASON_MAX}자 안으로 적어 주세요.`
  }
  const file = f.file
  if (!error.value && file) error.value = statementFileError(file) ?? ''
  return error.value || !file ? null : file
}

/**
 * 마지막 확인창(HR QA 2026-12-14 26행). 확정은 되돌릴 수 없고 누르는 즉시 시니어 앱에 공개·알림이 가서, 검사를 통과해도
 * 바로 보내지 않고 대상·금액·지급일을 한 번 더 보인다. 연 때의 내용을 둔다
 */
const ask = ref<ReturnType<typeof confirmAsk> | null>(null)
const askOpen = ref(false)

function submit() {
  if (busy.value || props.disabled || props.locked) return
  // 지난 확정 안내(`notice`)는 여기서 지우지 않는다 — 확인창을 열었다 취소하면 다시 누르는 방법이 사라진다. `confirmNow` 가 지운다
  if (!checkForm()) return
  ask.value = confirmAsk(props.person, form.value, {
    name: props.person.name,
    worksiteName: props.worksiteName,
    month: props.month,
  })
  askOpen.value = true
}

async function confirmNow() {
  askOpen.value = false
  if (busy.value || props.disabled || props.locked) return
  // 누를 때의 사람 값 — 응답이 이 값이 알던 판이면 새 판이 아니다(`isNewConfirmation`)
  const p = props.person
  const f = form.value
  const replaced = !!p.confirmation
  notice.value = ''
  lostFrom = null
  // 확인창이 열린 사이 계산 값이 바뀌었으면 위 watch 가 체크·PDF 를 풀어 여기서 막힌다
  const file = checkForm()
  if (!file) return

  busy.value = true
  /** 앞서 올려 둔 경로를 다시 쓰는 누름인가 — 앞선 확정이 응답만 잃고 저장됐을 수 있다 */
  const reused = !!uploaded.value
  /** 확정 요청을 보냈는가 — 그 전(올리기 주소·저장소)에 난 실패는 확정과 상관없다 */
  let sent = false
  try {
    let path = uploaded.value?.path
    if (!path) {
      const target = await api.statementUploadTarget(props.personKey)
      await api.putStatement(target, file)
      uploaded.value = { path: target.path, fileName: file.name, fileSize: file.size }
      path = target.path
    }
    sent = true
    const result = await api.confirmPay({
      ...props.personKey,
      expected: confirmExpected(p),
      payDate: f.payDate,
      statementPath: path,
      ...(replaced ? { correctionReason: f.reason.trim() } : {}),
    })
    if (!isNewConfirmation(result.id, p)) {
      // 같은 경로로 다시 부른 것이라 서버가 이미 있는 판을 돌려줬다 — 교체는 일어나지 않았다
      resetForm()
      notice.value = '이미 확정된 판이 그대로 있습니다. 교체하려면 새 PDF를 골라 다시 눌러 주세요.'
      emit('changed')
      return
    }
    toast.add({ title: confirmDoneText(p.name, props.month, replaced), color: 'success' })
    resetForm()
    replacing.value = false
    emit('changed')
  } catch (e) {
    if (e instanceof StatementStorageError) {
      console.error('[hr] 명세서 저장소 올리기 실패', e.storageError)
      error.value = statementStorageMessage(e.storageError)
      return
    }
    const code: string | undefined = (e as any)?.data?.error
    const message = hrFail('payroll.confirm', e, '확정하지 못했습니다.')
    if (sent && isMaybeSaved(e)) {
      // 확정을 보냈는데 응답이 없거나 5xx 다 — 저장됐는지 모른다. 올려 둔 경로를 두고 다시 읽는다. 같은 경로·지급일로 다시 누르면
      // 서버가 이미 만든 판을 돌려주므로 두 번 생기지 않는다. 다시 읽은 값에 새 판이 있으면 위 watch 가 안내를 바꾼다
      lostFrom = p
      notice.value =
        '확정이 저장됐는지 확인하지 못했습니다. 화면을 다시 읽으니 아래 확정 이력을 확인해 주세요. 이번 확정이 없으면 같은 파일을 고른 채 다시 눌러 주세요.'
      emit('changed')
      return
    }
    if (!code) {
      // 확정을 보내기 전에 실패했거나 보내지 못했다(세션·오프라인) — 확정은 일어나지 않았다
      error.value = message
      return
    }
    // 서버가 거절했다. 지금 상태를 다시 읽고, 다시 읽은 뒤 폼이 내려가도 보이게 결과는 폼 밖 안내로 둔다.
    // 다시 읽기가 실패할 수 있어 「다시 읽었다」고 하지 않는다(읽기 실패는 화면 위 오류 줄이 알린다)
    if (code === 'hr_stale_payroll') {
      form.value.checked = false
      clearStatement()
      notice.value =
        '화면을 연 뒤 근무·시급·항목이 바뀌어 확정하지 않았습니다. 최신 값을 다시 읽습니다. 바뀐 금액에 맞는 명세서 PDF를 새로 고르고 다시 체크해 주세요.'
    } else if (code === 'hr_already_confirmed') {
      uploaded.value = null
      notice.value = '이미 확정된 급여라 확정하지 않았습니다(다른 창이나 다른 사람이 먼저 확정했습니다). 최신 값을 다시 읽으니 아래 확정 이력을 확인해 주세요.'
    } else if (code === 'hr_invalid_statement' && reused) {
      // 올려 둔 경로로 다시 눌렀는데 그 경로의 확정본이 지급일만 다르게 이미 있다 — 앞선 확정이 응답만 잃고 저장됐다
      uploaded.value = null
      notice.value =
        '앞서 누른 확정이 이미 저장됐습니다(그때 고른 지급일로). 아래 확정 이력을 확인하고, 바꾸려면 새 PDF를 골라 확정본을 교체해 주세요.'
    } else {
      // 경로가 이 사람·달의 것이 아니거나 저장소에 없으면 다음에 누를 때 새로 올린다
      if (code === 'hr_invalid_statement' || code === 'hr_statement_missing') uploaded.value = null
      notice.value = message
    }
    emit('changed')
  } finally {
    busy.value = false
  }
}

/* ── 확정 이력 */
const opening = ref<string | null>(null)
async function openStatement(c: HrConfirmation) {
  if (opening.value) return
  // 주소를 받기 전에 창을 연다 — 비동기 뒤에 열면 팝업 차단에 걸린다. 막혔으면 이 탭을 옮기지 않고 알린다
  const win = window.open('', '_blank')
  if (!win) {
    toast.add({ title: '팝업이 막혔습니다. 팝업을 허용한 뒤 다시 눌러 주세요.', color: 'warning' })
    return
  }
  // 열린 창(저장소 주소)이 이 화면을 되짚지 못하게 끊는다
  win.opener = null
  opening.value = c.id
  try {
    const { url } = await api.managerStatementUrl(c.id)
    win.location.href = url
  } catch (e) {
    win.close()
    toast.add({ title: hrFail('payroll.statement', e, '명세서를 열지 못했습니다.'), color: 'error' })
  } finally {
    opening.value = null
  }
}
const dotted = (date: string) => date.replaceAll('-', '.')
</script>

<template>
  <section class="flex flex-col gap-5 rounded-[24px] border border-hairline bg-white px-6 py-5">
    <h2 class="text-base font-semibold text-ink">급여 계산과 확정</h2>

    <dl class="flex flex-col gap-2 text-sm">
      <div class="flex justify-between gap-3"><dt class="text-muted">기준 현장 / 급여월</dt><dd class="text-right text-body">{{ worksiteName || '—' }} / {{ monthLabel(month) }}</dd></div>
      <div class="flex justify-between gap-3">
        <dt class="text-muted">월 기본 시급</dt>
        <dd class="tabular-nums" :class="person.rate ? 'text-body' : 'text-accent'">{{ person.rate ? won(person.rate.hourlyRateWon) : '미설정' }}</dd>
      </div>
      <div class="flex justify-between gap-3">
        <dt class="text-muted">기본급</dt>
        <dd class="text-right tabular-nums text-body">{{ baseText }}</dd>
      </div>
      <div class="flex justify-between gap-3">
        <dt class="text-muted">수동 지급·공제</dt>
        <dd v-if="person.items.length === 0" class="text-right text-body">{{ person.noItems ? '없음(기관 확인)' : '확인 전' }}</dd>
        <dd v-else class="flex flex-col items-end gap-0.5 text-right tabular-nums text-body">
          <span v-for="item in person.items" :key="item.id">
            {{ item.label }} {{ item.kind === 'deduction' ? '−' : '+' }}{{ won(item.amountWon) }}
          </span>
        </dd>
      </div>
      <div class="flex items-baseline justify-between gap-3 border-t border-hairline pt-2">
        <dt class="font-semibold text-ink">실수령액</dt>
        <dd class="text-lg font-semibold tabular-nums" :class="expectedPayText(person) === '확인 전' ? 'text-muted' : 'text-ink'">
          {{ expectedPayText(person) }}
        </dd>
      </div>
      <p v-if="person.state === 'changed_after_confirm' && person.confirmation" class="text-xs text-down">
        확정본({{ person.confirmation.revision }}판, 실수령액 {{ won(person.confirmation.netWon) }})과 지금 계산이 다릅니다. 시니어 앱에는 확정본이 계속 보입니다.
      </p>
      <p v-else-if="hasEarlierConfirmation(person) && person.confirmation" class="text-xs text-down">
        확정본({{ person.confirmation.revision }}판, 실수령액 {{ won(person.confirmation.netWon) }})이 있습니다. 시니어 앱에는 그 확정본이 보입니다. 보완을 마친 뒤 확정본을 교체하세요.
      </p>
    </dl>

    <ul class="flex flex-col gap-1 rounded-lg bg-surface-soft px-4 py-3 text-xs text-body">
      <li><span class="font-semibold text-ink">근무 사실 확인</span> — 출결 기록과 보완 내역으로 근무한 날과 시간을 확인합니다.</li>
      <li><span class="font-semibold text-ink">미확인 0원 금지</span> — 확인하지 않은 근무·수당·공제를 0원이나 결근으로 처리하지 않습니다.</li>
      <li><span class="font-semibold text-ink">기관 확인 금액 입력</span> — 지급·공제는 기관이 확인한 금액과 근거만 넣습니다.</li>
    </ul>

    <p v-if="locked" class="text-sm text-muted">여러 현장 · 기관 별도 정산 — 이 분의 이 달 급여는 시스템에서 확정하지 않습니다.</p>
    <div v-else-if="person.state === 'confirmed'" class="flex flex-col items-start gap-2">
      <p class="text-sm text-up">
        확정했습니다. 근무·시급·항목이 바뀌면 [확정본 교체]가 열립니다. 바뀐 것 없이 명세서를 잘못 붙였으면 [명세서 교체]에서 교체 사유를 적고 새 PDF로 바꿀 수 있습니다.
      </p>
      <AppButton size="sm" variant="outline" color="neutral" :aria-expanded="replacing" :disabled="busy" @click="replacing = !replacing">
        {{ replacing ? '명세서 교체 접기' : '명세서 교체' }}
      </AppButton>
    </div>
    <p v-if="notice" role="alert" class="text-sm text-red-600">{{ notice }}</p>

    <form v-if="showForm" class="flex flex-col gap-3" :inert="busy" @submit.prevent="submit">
      <FormField label="지급일" required hint="기관이 확인한 지급일. 급여 달 1일 이후">
        <DateField v-model="form.payDate" :min="firstDay" />
      </FormField>
      <FormField label="기관 확인 PDF" required hint="이 분의 개인 명세서 PDF(5MB까지)">
        <input
          ref="fileInput"
          type="file"
          accept="application/pdf"
          aria-label="기관 확인 PDF"
          class="block w-full text-sm text-body file:mr-3 file:rounded-full file:border file:border-hairline file:bg-white file:px-4 file:py-2 file:text-sm file:font-medium file:text-body hover:file:bg-surface-soft"
          @change="pickFile"
        />
      </FormField>
      <p v-if="uploaded" class="text-xs text-muted">
        올려 둔 명세서 「{{ uploaded.fileName }}」 — 이 파일을 고른 채 다시 누르면 다시 올리지 않고 확정합니다.
      </p>
      <FormField v-if="hasConfirmation" label="교체 사유" required>
        <AppTextarea v-model="form.reason" :rows="2" :maxlength="CORRECTION_REASON_MAX" />
      </FormField>
      <Checkbox v-model="form.checked" label="근무·금액·개인 명세서 확인 완료" />
      <p v-if="error" role="alert" class="text-sm text-red-600">{{ error }}</p>
      <div class="flex flex-wrap items-center gap-3">
        <AppButton type="submit" :loading="busy" :disabled="!!blocked || disabled">{{ buttonLabel }}</AppButton>
        <span v-if="blocked && !busy" class="text-xs text-muted">{{ blocked }}</span>
      </div>
    </form>

    <div class="flex flex-col gap-2 border-t border-hairline pt-4">
      <h3 class="text-sm font-semibold text-body">확정 이력</h3>
      <p v-if="person.confirmations.length === 0" class="text-sm text-muted">아직 확정한 적이 없습니다.</p>
      <ul v-else class="flex flex-col divide-y divide-hairline text-sm">
        <li v-for="(c, i) in person.confirmations" :key="c.id" class="flex items-start justify-between gap-3 py-2">
          <div class="flex min-w-0 flex-col gap-0.5">
            <p class="font-semibold text-ink">
              {{ c.revision }}판
              <StatusBadge v-if="i === 0" tone="green">현재 확정본</StatusBadge>
            </p>
            <p class="text-body tabular-nums">
              실수령액 {{ won(c.net_won) }} · 지급일 {{ dotted(c.pay_date) }}
            </p>
            <p class="text-xs text-muted tabular-nums">확정 {{ fmtDateTime(c.confirmed_at) }} · {{ c.confirmed_by_name ?? '—' }}</p>
            <p class="text-xs text-body">사유: {{ c.correction_reason ?? '첫 확정' }}</p>
          </div>
          <AppButton size="sm" variant="outline" color="neutral" :loading="opening === c.id" :disabled="!!opening" @click="openStatement(c)">
            명세서 열기
          </AppButton>
        </li>
      </ul>
    </div>

    <AppModal v-model:open="askOpen" :title="ask?.title ?? ''" width="max-w-md" :before-close="() => !busy">
      <div v-if="ask" class="space-y-3 text-sm text-body">
        <dl class="flex flex-col gap-1.5 rounded-lg border border-hairline bg-surface-soft px-4 py-3">
          <div v-for="line in ask.lines" :key="line.label" class="flex justify-between gap-3">
            <dt class="text-muted">{{ line.label }}</dt>
            <dd class="text-right font-medium tabular-nums text-ink">{{ line.value }}</dd>
          </div>
        </dl>
        <p v-for="note in ask.notes" :key="note">{{ note }}</p>
      </div>
      <template #footer>
        <AppButton variant="outline" color="neutral" size="sm" :disabled="busy" @click="askOpen = false">취소</AppButton>
        <AppButton size="sm" :loading="busy" @click="confirmNow">{{ ask?.action }}</AppButton>
      </template>
    </AppModal>
  </section>
</template>
