<script setup lang="ts">
// The click, its label (aria-labelledby, title) and any other attribute fall
// through to the button: the parent decides what a press does.
defineProps<{ checked: boolean }>();
</script>

<template>
  <button
    type="button"
    role="switch"
    :aria-checked="checked"
    class="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer"
    :class="checked ? 'bg-gray-900' : 'bg-gray-300'"
  >
    <span
      class="inline-block h-5 w-5 rounded-full bg-white transition-transform"
      :class="checked ? 'translate-x-5' : 'translate-x-0.5'"
    />
  </button>
</template>
