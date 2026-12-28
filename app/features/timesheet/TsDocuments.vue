<!-- 출근부·임금명세서 A4 문서. 화면 미리보기와 인쇄가 같은 마크업을 쓴다. -->
<script setup lang="ts">
import type { PersonSheet } from './calc'
import TsAttendanceForm from './TsAttendanceForm.vue'
import TsPayslipForm from './TsPayslipForm.vue'

defineProps<{
  kind: 'timesheet' | 'payslip'
  sheets: PersonSheet[]
  month: string
  orgName: string
  hourlyWage: number
  workContent: { am: string; pm: string }
  payDate: string
  births: Record<string, string | undefined>
}>()
</script>

<template>
  <TsAttendanceForm v-if="kind === 'timesheet'" :sheets="sheets" :month="month" :org-name="orgName" :work-content="workContent" />
  <TsPayslipForm v-else :sheets="sheets" :month="month" :org-name="orgName" :hourly-wage="hourlyWage" :pay-date="payDate" :births="births" />
</template>
