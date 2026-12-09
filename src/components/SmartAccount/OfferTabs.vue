<script setup lang="ts">
import { useRoute } from 'vue-router';
import { t } from '@/i18n';

const TABS = [
  { route: 'home', label: t('buy.tabBuy'), selling: false },
  { route: 'seller', label: t('buy.tabSell'), selling: true },
] as const;

const route = useRoute();
</script>

<template>
  <nav :aria-label="$t('buy.tabsLabel')" class="grid grid-cols-2 gap-2 w-full">
    <RouterLink
      v-for="tab in TABS"
      :key="tab.route"
      :to="{ name: tab.route }"
      class="tab"
      :class="{ 'is-active': tab.selling === (route.name === 'seller') }"
      :aria-current="
        tab.selling === (route.name === 'seller') ? 'page' : undefined
      "
    >
      {{ tab.label }}
    </RouterLink>
  </nav>
</template>

<style scoped>
@reference "tailwindcss";

.tab {
  @apply flex items-center justify-center min-h-11 rounded-lg border border-gray-500 font-semibold text-white transition-colors;
}

.tab:hover {
  @apply bg-white/10;
}

.tab.is-active {
  @apply bg-white border-white text-gray-900;
}
</style>
