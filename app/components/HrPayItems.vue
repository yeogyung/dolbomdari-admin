<!-- HR 기관 확인 지급·공제 — 급여 관리자가 사람·달의 추가 지급·공제를 사유와 함께 넣고 빼거나 「없음」을 확인한다 (/dbo/hr/pay:add_item·remove_item·confirm_no_items·clear_no_items) -->
<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import type { HrPayItem, HrPayrollPerson } from '~/types/hr'
import type { PersonKey } from '~/composables/useHrApi'
import { isMaybeSaved } from '~/utils/managerKnowledge'

const props = defineProps<{
  person: HrPayrollPerson
  personKey: PersonKey
  /** 여러 현장(기관 별도 정산)이면 모든 처리를 끈다 */
  locked?: boolean
}>()
/** 처리 중 — 상세 화면이 확정 버튼을 잠근다 */
const busy = defineModel<boolean>('busy', { default: false })
const emit = defineEmits<{ changed: [] }>()

const api = useHrApi()
const toast = useToast()

const KIND_OPTIONS = [
  { label: '추가 지급', value: 'addition' },
  { label: '공제', value: 'deduction' },
]
const KIND_LABELS: Record<HrPayItem['kind'], string> = { addition: '추가 지급', deduction: '공제' }

/** 금액 칸은 글자 칸(숫자 자판)이라 문자열이 온다. number 칸은 마우스 휠로 값이 몰래 바뀌어 쓰지 않는다. `parseAmountWon` 이 정수로 바꾼다. */
const emptyForm = () => ({ kind: null as HrPayItem['kind'] | null, label: '', amount: '' as string | number | null, reason: '' })
const form = ref(emptyForm())
const error = ref('')
/**
 * 입력 칸 검사 오류. 카드 맨 위(`error`)에 두면 폼(카드 맨 아래)에서 눌렀을 때 안 보여 아무 일도 없는 것처럼 보였다
 * (HR QA 2026-12-14 57행) — 「항목 반영」 버튼 바로 위에 둔다
 */
const formError = ref('')
/** 지금 처리 중인 항목 id(빼기)나 'add'·'none' */
const working = ref<string | null>(null)

/**
 * 보낸 항목의 id 와 보낸 내용. 응답을 못 받은 채(네트워크 오류) 같은 내용으로 다시 누르면 같은 id 로 보낸다 —
 * 서버는 같은 id·같은 내용이면 이미 넣은 행을 돌려주므로 두 번 들어가지 않는다. 내용을 고치면 새 id 다
 */
let pending: { id: string; sig: string } | null = null

const hasItems = computed(() => props.person.items.length > 0)

// 응답을 잃은 항목이 다시 읽은 목록에 있으면 들어간 것이다 — 폼과 보낸 id 를 비워, 고쳐 다시 눌러 두 벌이 되지 않게 한다
watch(
  () => props.person.items,
  (items) => {
    if (!pending || !items.some((i) => i.id === pending!.id)) return
    pending = null
    form.value = emptyForm()
    formError.value = '응답은 받지 못했지만 항목이 들어갔습니다. 목록을 확인해 주세요.'
  },
)

async function run(what: string, task: () => Promise<void>) {
  if (busy.value || props.locked) return
  busy.value = true
  working.value = what
  error.value = ''
  formError.value = ''
  try {
    await task()
  } catch (e) {
    // 요청 밖에서 난 예외(예: crypto.randomUUID 가 없는 브라우저) — 말없이 묻히지 않게. 넣기는 폼 자리에 보인다
    console.error('[hr] payroll.items', e)
    if (what === 'add') formError.value = '처리하지 못했습니다.'
    else error.value = '처리하지 못했습니다.'
  } finally {
    busy.value = false
    working.value = null
  }
}

function add() {
  return run('add', async () => {
    const amountWon = parseAmountWon(form.value.amount)
    const problem = itemFormError({ kind: form.value.kind, label: form.value.label, amountWon, reason: form.value.reason })
    if (problem) {
      formError.value = problem
      return
    }
    const body = {
      ...props.personKey,
      kind: form.value.kind!,
      label: form.value.label.trim(),
      amountWon: amountWon!,
      reason: form.value.reason.trim(),
    }
    const sig = JSON.stringify(body)
    if (!pending || pending.sig !== sig) pending = { id: crypto.randomUUID(), sig }
    try {
      await api.addItem({ ...body, itemId: pending.id })
      pending = null
      form.value = emptyForm()
      toast.add({ title: `${KIND_LABELS[body.kind]} 「${body.label}」 ${won(body.amountWon)}을 넣었습니다.`, color: 'success' })
    } catch (e) {
      if (isMaybeSaved(e)) {
        // 들어갔는지 모른다 — 폼과 보낸 id 를 둔다. 같은 내용으로 다시 누르면 같은 id 라 두 번 들어가지 않는다.
        // 다시 읽은 목록에 그 id 가 있으면 위 watch 가 폼을 비운다
        console.error('[hr] payroll.addItem', e)
        formError.value = '넣었는지 확인하지 못했습니다. 목록을 다시 읽으니 같은 항목이 있는지 확인해 주세요. 없으면 내용을 고치지 말고 다시 눌러 주세요.'
      } else if ((e as any)?.data?.error === 'hr_item_conflict') {
        pending = null
        console.error('[hr] payroll.addItem', e)
        formError.value = '같은 항목 번호로 다른 내용이 이미 있어 넣지 않았습니다. 목록을 다시 읽으니 확인한 뒤 다시 넣어 주세요.'
      } else {
        formError.value = hrFail('payroll.addItem', e, '항목을 넣지 못했습니다.')
      }
    }
    // 실패해도 다시 읽는다 — 응답만 잃은 항목이 목록에 보인다
    emit('changed')
  })
}

function remove(item: HrPayItem) {
  return run(item.id, async () => {
    try {
      await api.removeItem(item.id)
      toast.add({ title: `「${item.label}」 항목을 뺐습니다. 뺀 항목은 기록으로 남습니다.`, color: 'success' })
    } catch (e) {
      const message = hrFail('payroll.removeItem', e, '항목을 빼지 못했습니다.')
      // 빼기는 다시 눌러도 같은 결과라(이미 뺀 항목은 그대로) 남아 있으면 다시 누르게 한다
      error.value = isMaybeSaved(e)
        ? `「${item.label}」 항목을 뺐는지 확인하지 못했습니다. 목록을 다시 읽으니 그 항목이 아직 있는지 확인해 주세요. 있으면 다시 눌러 주세요.`
        : message
    }
    emit('changed')
  })
}

function setNoItems(value: boolean) {
  return run('none', async () => {
    try {
      if (value) await api.confirmNoItems(props.personKey)
      else await api.clearNoItems(props.personKey)
    } catch (e) {
      const message = hrFail('payroll.noItems', e, '「추가 지급·공제 없음」을 바꾸지 못했습니다.')
      error.value = isMaybeSaved(e)
        ? '「추가 지급·공제 없음」을 바꿨는지 확인하지 못했습니다. 다시 읽으니 체크 상태를 확인해 주세요. 바뀌지 않았으면 다시 눌러 주세요.'
        : message
    }
    emit('changed')
  })
}
</script>

<template>
  <section class="flex flex-col gap-4 rounded-[24px] border border-hairline bg-white px-6 py-5">
    <div class="flex flex-wrap items-baseline justify-between gap-2">
      <h2 class="text-base font-semibold text-ink">기관 확인 지급·공제</h2>
      <p class="text-xs font-medium text-accent">항목 입력 또는 없음 확인 · 미확인 0원 처리 금지</p>
    </div>
    <p v-if="error" role="alert" class="text-sm text-red-600">{{ error }}</p>

    <ul v-if="hasItems" class="flex flex-col divide-y divide-hairline text-sm">
      <li v-for="item in person.items" :key="item.id" class="flex items-start justify-between gap-3 py-2">
        <div class="min-w-0">
          <p class="font-medium text-ink">
            <span :class="item.kind === 'deduction' ? 'text-down' : 'text-up'">{{ KIND_LABELS[item.kind] }}</span>
            · {{ item.label }}
            <span class="tabular-nums">{{ item.kind === 'deduction' ? '−' : '+' }}{{ won(item.amountWon) }}</span>
          </p>
          <p class="text-xs text-body">{{ item.reason }}</p>
        </div>
        <AppButton
          size="sm"
          variant="ghost"
          color="down"
          :loading="working === item.id"
          :disabled="busy || locked"
          @click="remove(item)"
        >
          빼기
        </AppButton>
      </li>
    </ul>

    <Checkbox
      :model-value="person.noItems"
      :disabled="hasItems || busy || locked"
      label="기관 확인 결과 추가 지급·공제 없음"
      @update:model-value="setNoItems(!!$event)"
    />
    <p v-if="hasItems" class="-mt-2 text-xs text-muted">넣은 항목이 있으면 「없음」을 확인할 수 없습니다.</p>

    <form v-if="!locked" class="grid gap-3 border-t border-hairline pt-4 sm:grid-cols-2" @submit.prevent="add">
      <FormField label="구분" required>
        <SelectField v-model="form.kind" :options="KIND_OPTIONS" placeholder="지급·공제 고르기" :disabled="busy" />
      </FormField>
      <FormField label="항목명" required>
        <TextField v-model="form.label" :maxlength="ITEM_LABEL_MAX" :disabled="busy" />
      </FormField>
      <FormField label="금액(원)" required>
        <TextField v-model="form.amount" inputmode="numeric" :disabled="busy" />
      </FormField>
      <FormField label="사유·확인 근거" required class="sm:col-span-2">
        <AppTextarea v-model="form.reason" :rows="2" :maxlength="ITEM_REASON_MAX" :disabled="busy" />
      </FormField>
      <p v-if="formError" role="alert" class="text-sm text-red-600 sm:col-span-2">{{ formError }}</p>
      <div class="sm:col-span-2">
        <AppButton type="submit" size="sm" :loading="working === 'add'" :disabled="busy">항목 반영</AppButton>
      </div>
    </form>

    <details v-if="person.removedItems.length" class="text-sm">
      <summary class="cursor-pointer text-muted">뺀 항목 {{ person.removedItems.length }}건</summary>
      <ul class="mt-2 flex flex-col gap-1 text-xs text-muted">
        <li v-for="item in person.removedItems" :key="item.id">
          {{ KIND_LABELS[item.kind] }} · {{ item.label }} {{ won(item.amountWon) }} — {{ item.reason }} (뺀 때 {{ fmtDateTime(item.removedAt) }})
        </li>
      </ul>
    </details>
  </section>
</template>
