<!-- 「?」 도움말 — 마우스를 올리거나 키보드로 포커스하면 설명이 뜬다. 화면에 설명문을 늘어놓지 않으려고 쓴다 -->
<script setup lang="ts">
withDefaults(defineProps<{ align?: 'center' | 'left' | 'right' }>(), { align: 'center' })
</script>

<template>
  <span class="group relative inline-flex align-middle">
    <button
      type="button"
      aria-label="도움말"
      class="grid size-4 place-items-center rounded-full bg-slate-200 text-[10px] font-bold leading-none text-slate-600 hover:bg-slate-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
    >
      ?
    </button>
    <span
      role="tooltip"
      class="pointer-events-none invisible absolute top-full z-40 mt-1.5 w-64 rounded-lg bg-slate-900 px-3 py-2 text-left text-xs font-normal leading-relaxed text-white opacity-0 shadow-lg transition group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100"
      :class="align === 'left' ? 'left-0' : align === 'right' ? 'right-0' : 'left-1/2 -translate-x-1/2'"
    >
      <slot />
    </span>
  </span>
</template>
