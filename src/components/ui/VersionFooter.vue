<script setup lang="ts">
const version = import.meta.env.APP_VERSION as string;
const branch = import.meta.env.BRANCH as string;
</script>

<template>
  <div
    v-if="branch !== 'main'"
    class="fixed bottom-2 left-2 text-xs font-mono text-gray-50/40 hover:text-gray-50/80 transition-opacity pointer-events-none select-none z-10"
    :title="`P2Pix ${version}`"
    aria-label="Versão do aplicativo"
  >
    v{{ version }}
  </div>
</template>
