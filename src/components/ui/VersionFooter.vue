<script setup lang="ts">
const version = import.meta.env.APP_VERSION as string;
const hideFooter = import.meta.env.VITE_HIDE_VERSION_FOOTER === 'true';
</script>

<template>
  <div
    v-if="!hideFooter"
    class="fixed bottom-2 left-2 text-xs font-mono text-gray-50/40 hover:text-gray-50/80 transition-opacity pointer-events-none select-none z-10"
    :title="$t('ui.footer.versionTitle', { version })"
    :aria-label="$t('ui.footer.versionLabel')"
  >
    v{{ version }}
  </div>
</template>
