<script setup lang="ts">
import { computed, ref } from 'vue';
import { useUser } from '@/composables/useUser';
import { useActivityQuery, useAnalyticsQuery } from '@/queries/activity';
import FormCard from '@/components/ui/FormCard.vue';
import LoadingComponent from '@/components/ui/LoadingComponent.vue';
import AnalyticsCard from '@/components/Explorer/AnalyticsCard.vue';
import TransactionTable from '@/components/Explorer/TransactionTable.vue';
import { t } from '@/i18n';

const user = useUser();
const { network } = user;

// The feed and the analytics are two independent queries; `searchAddress`
// and `selectedType` filter the cached feed, so typing never refetches the
// analytics.
const searchAddress = ref('');
const selectedType = ref('all');

const activityQuery = useActivityQuery(network, searchAddress);
const analyticsQuery = useAnalyticsQuery(network);

const transactions = computed(() => {
  let filtered = activityQuery.data.value ?? [];

  if (selectedType.value !== 'all') {
    filtered = filtered.filter((tx) => tx.type === selectedType.value);
  }

  if (searchAddress.value) {
    const searchLower = searchAddress.value.toLowerCase();
    filtered = filtered.filter(
      (tx) =>
        tx.seller?.toLowerCase().includes(searchLower) ||
        tx.buyer?.toLowerCase().includes(searchLower),
    );
  }

  return filtered;
});

const analytics = computed(
  () =>
    analyticsQuery.data.value ?? {
      totalVolume: '0',
      totalTransactions: '0',
      totalLocks: '0',
      totalDeposits: '0',
      totalReleases: '0',
    },
);
const loading = activityQuery.isPending;
const error = computed(() => activityQuery.error.value?.message ?? null);
const analyticsLoading = analyticsQuery.isPending;

const transactionTypes = [
  { key: 'all', label: t('exp.filterAll') },
  { key: 'deposit', label: t('exp.filterDeposits') },
  { key: 'lock', label: t('exp.filterLocks') },
  { key: 'release', label: t('exp.filterReleases') },
  { key: 'return', label: t('exp.filterReturns') },
];

const handleTypeFilter = (type: string) => {
  selectedType.value = type;
};
</script>

<template>
  <div class="min-h-screen">
    <div class="container mx-auto px-4 py-8">
      <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4 mb-8">
        <AnalyticsCard
          :title="$t('exp.volume')"
          :value="analytics.totalVolume"
          :loading="analyticsLoading"
        />

        <AnalyticsCard
          :title="$t('exp.txTotal')"
          :value="analytics.totalTransactions"
          :loading="analyticsLoading"
        />

        <AnalyticsCard
          :title="$t('exp.locksTotal')"
          :value="analytics.totalLocks"
          :loading="analyticsLoading"
        />

        <AnalyticsCard
          :title="$t('exp.depositsTotal')"
          :value="analytics.totalDeposits"
          :loading="analyticsLoading"
        />

        <AnalyticsCard
          :title="$t('exp.releasesTotal')"
          :value="analytics.totalReleases"
          :loading="analyticsLoading"
        />
      </div>

      <!-- Search and Filters -->
      <FormCard padding="lg" class="mb-6">
        <div class="space-y-4">
          <!-- Search Input -->
          <div class="flex-1">
            <input
              v-model="searchAddress"
              type="text"
              :placeholder="$t('exp.searchPlaceholder')"
              class="w-full px-4 py-3 bg-gray-50 border border-gray-300 rounded-lg text-gray-900 placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-amber-400 focus:border-transparent"
            />
          </div>

          <!-- Type Filters -->
          <div class="flex flex-wrap gap-2">
            <button
              v-for="type in transactionTypes"
              :key="type.key"
              @click="handleTypeFilter(type.key)"
              :class="[
                'px-4 py-2 rounded-lg text-sm font-medium transition-colors',
                selectedType === type.key
                  ? 'bg-amber-400 text-gray-900'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200',
              ]"
            >
              {{ type.label }}
            </button>
          </div>
        </div>
      </FormCard>

      <!-- Loading State -->
      <div v-if="loading" class="text-center py-12">
        <LoadingComponent :title="$t('exp.loading')" />
      </div>

      <!-- Error State -->
      <div v-else-if="error" class="text-center py-12">
        <div class="text-red-600 text-lg mb-2">⚠️</div>
        <p class="text-red-600 mb-2">{{ $t('exp.loadError') }}</p>
        <p class="text-gray-600 text-sm">{{ error }}</p>
      </div>

      <!-- Transactions Table -->
      <FormCard v-else padding="lg">
        <div class="mb-6">
          <h2 class="text-xl font-semibold text-gray-900 mb-2">
            {{ $t('exp.recent') }}
          </h2>
          <p class="text-gray-600">
            {{ $t('exp.count', { count: transactions.length }) }}
          </p>
        </div>

        <TransactionTable
          :transactions="transactions"
          :network-explorer-url="network.blockExplorers?.default.url || ''"
          :token-symbol="user.selectedToken.value"
        />
      </FormCard>
    </div>
  </div>
</template>

<style scoped>
.container {
  max-width: 1200px;
}
</style>
