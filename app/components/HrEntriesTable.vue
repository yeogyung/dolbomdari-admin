<!-- HR 급여 차수의 사람별 금액 표(읽기) — 급여 탭(제출 뒤)·급여 승인·지급·명세서가 같은 칸으로 본다 -->
<script setup lang="ts">
import { computed } from 'vue'
import type { Column } from '~/types/table'
import type { HrEntry } from '~/types/hr'

const props = defineProps<{ entries: HrEntry[]; emptyText?: string }>()

const columns: Column[] = [
  { key: 'participant_name', label: '이름', strong: true },
  { key: 'recognized_minutes', label: '인정 시간', align: 'right' },
  { key: 'base_pay_won', label: '기본급', align: 'right' },
  { key: 'education_pay_won', label: '교육비', align: 'right' },
  { key: 'adjust', label: '가산 / 공제', align: 'right' },
  { key: 'gross_won', label: '총액', align: 'right' },
  { key: 'net_won', label: '실지급', align: 'right' },
]

function sumOf(e: HrEntry, kind: 'addition' | 'deduction'): number {
  return e.adjustments.filter((a) => a.kind === kind).reduce((s, a) => s + a.amountWon, 0)
}

const totals = computed(() => ({
  gross: props.entries.reduce((s, e) => s + e.gross_won, 0),
  deduction: props.entries.reduce((s, e) => s + e.deduction_won, 0),
  net: props.entries.reduce((s, e) => s + e.net_won, 0),
  subsidy: props.entries.reduce((s, e) => s + e.subsidy_won, 0),
  revenue: props.entries.reduce((s, e) => s + e.earned_revenue_won, 0),
}))
</script>

<template>
  <div class="flex flex-col gap-2">
    <DataTable :columns="columns" :rows="entries" :total="entries.length" :paginated="false" :empty-text="emptyText ?? '검토한 사람이 없습니다.'">
      <template #cell-recognized_minutes="{ row }"><span class="tabular-nums">{{ minutesText(row.recognized_minutes) }}</span></template>
      <template #cell-base_pay_won="{ row }"><span class="tabular-nums">{{ won(row.base_pay_won) }}</span></template>
      <template #cell-education_pay_won="{ row }">
        <span class="tabular-nums">{{ won(row.education_pay_won) }}</span>
        <span v-if="row.education_minutes" class="block text-xs text-muted tabular-nums">{{ minutesText(row.education_minutes) }}</span>
      </template>
      <template #cell-adjust="{ row }">
        <span class="tabular-nums">+{{ won(sumOf(row as HrEntry, 'addition')) }} / −{{ won(row.deduction_won) }}</span>
      </template>
      <template #cell-gross_won="{ row }"><span class="font-medium text-ink tabular-nums">{{ won(row.gross_won) }}</span></template>
      <template #cell-net_won="{ row }"><span class="font-semibold text-ink tabular-nums">{{ won(row.net_won) }}</span></template>
      <template v-if="$slots.actions" #actions="{ row }"><slot name="actions" :row="row as HrEntry" /></template>
    </DataTable>
    <p v-if="entries.length" class="text-right text-sm text-body tabular-nums">
      {{ entries.length }}명 · 총액 {{ won(totals.gross) }} · 공제 {{ won(totals.deduction) }} · 실지급
      <span class="font-semibold text-ink">{{ won(totals.net) }}</span>
      <span class="text-muted"> (보조금 {{ won(totals.subsidy) }} · 자체 수익 {{ won(totals.revenue) }})</span>
    </p>
  </div>
</template>
