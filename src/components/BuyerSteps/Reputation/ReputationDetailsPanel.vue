<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue';
import { useMediaQuery } from '@vueuse/core';
import {
  buildLimitChart,
  CHART_NARROW,
  CHART_WIDE,
  formatBrl,
  formatTokens,
  LOCKAMOUNT_UPPERBOUND_TOKENS,
  maxFill,
  REPUTATION_LOWERBOUND_TOKENS,
} from '@/utils/reputation';
import type {
  AccountKind,
  PanelTag,
  ReputationSnapshot,
} from '@/utils/reputation';
import ReputationChart from './ReputationChart.vue';
import ReputationHowItWorks from './ReputationHowItWorks.vue';
import ReputationTagGroup from './ReputationTagGroup.vue';
import ReputationVerification from './ReputationVerification.vue';
import { t } from '@/i18n';

const props = defineProps<{
  snapshot: ReputationSnapshot;
  networkName: string;
  accountKind: AccountKind;
  amountCents: bigint;
  maxOfferCents: bigint | null;
  limitChanged: boolean; // P9: the contract refused an amount the last read said fits
  tag: PanelTag | null;
}>();

const emit = defineEmits<{
  'update:tag': [tag: PanelTag | null];
  close: [];
}>();

// Built once, for the layout on screen (sm, the breakpoint the rest of the amount card uses): the
// same build decides whether the Gráfico tag shows and is what the chart draws.
const wide = useMediaQuery('(min-width: 640px)');
const limitChart = computed(() =>
  buildLimitChart(
    {
      curve: props.snapshot.curve,
      creditTokens: props.snapshot.creditTokens,
      limitTokens: props.snapshot.limitTokens,
      amountCents: props.amountCents,
    },
    wide.value ? CHART_WIDE : CHART_NARROW,
  ),
);

const chartAvailable = computed(() => limitChart.value.kind !== 'none');

const tags = computed(() =>
  (['chart', 'howItWorks', 'verification'] as const).filter(
    (item) => item !== 'chart' || chartAvailable.value,
  ),
);

const activeTag = computed(() =>
  props.tag !== null && tags.value.includes(props.tag) ? props.tag : null,
);

const excessCents = computed(() => {
  const excess = props.amountCents - props.snapshot.limitTokens * 100n;
  return excess > 0n ? excess : 0n;
});

// A smaller offer is what one purchase can reach: the Máx "offer" binding.
const offerCents = computed(() => {
  const fill = maxFill(props.snapshot.limitTokens, props.maxOfferCents);
  return fill.binding === 'offer' ? fill.cents : null;
});

// On the document: the panel opens from the row's chevron, so focus is usually outside it.
const onKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Escape') emit('close');
};

onMounted(() => document.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown));

// At most one of limit changed > new account > cap; the offer note may follow it.
const leadNote = computed(() => {
  if (props.limitChanged) return 'limitChanged';
  if (props.snapshot.creditTokens === 0n) return 'newAccount';
  return props.snapshot.limitTokens === LOCKAMOUNT_UPPERBOUND_TOKENS
    ? 'cap'
    : null;
});

const accountNoun = computed(() =>
  props.accountKind === 'smartAccount'
    ? t('rep.panel.accountSmart')
    : t('rep.panel.accountWallet'),
);
</script>

<template>
  <div class="flex flex-col pt-2">
    <div
      aria-hidden="true"
      class="w-0 h-0 border-x-8 border-x-transparent border-b-8 border-b-gray-100"
    ></div>
    <div
      id="rep-details"
      role="region"
      :aria-label="$t('rep.panel.regionLabel')"
      class="flex flex-col p-3 sm:p-4 rounded-lg bg-gray-100"
    >
      <template v-if="activeTag === null">
        <p class="m-0 text-sm font-medium text-gray-600">
          {{ $t('rep.panel.limitTitle', { networkName }) }}
        </p>
        <p class="mt-0.5 text-xl font-semibold text-gray-900 whitespace-nowrap">
          R$ {{ formatTokens(snapshot.limitTokens) }}
        </p>
        <div
          aria-hidden="true"
          class="h-1.5 mt-2.5 rounded-[3px] overflow-hidden bg-gray-300"
        >
          <div class="w-full h-1.5 bg-red-700"></div>
        </div>
        <p class="mt-2 text-sm text-red-700">
          {{ $t('rep.panel.excessStart') }}
          <span class="whitespace-nowrap">R$ {{ formatBrl(excessCents) }}</span>
          {{ $t('rep.panel.excessEnd') }}
        </p>
        <div aria-hidden="true" class="h-px my-3 bg-gray-300"></div>
        <p class="m-0 text-sm text-gray-600">
          {{ $t('rep.panel.intro') }}
        </p>
        <p
          v-if="leadNote === 'limitChanged'"
          class="mt-2 text-sm text-gray-600"
        >
          {{ $t('rep.panel.limitChanged') }}
          <span class="whitespace-nowrap">R$ 100</span>).
        </p>
        <p
          v-else-if="leadNote === 'newAccount'"
          class="mt-2 text-sm text-gray-600"
        >
          {{ $t('rep.panel.newAccount', { accountNoun, networkName }) }}
          <template
            v-if="snapshot.newWalletLimitTokens > REPUTATION_LOWERBOUND_TOKENS"
            >{{ $t('rep.panel.newWalletStart') }}
            <span class="whitespace-nowrap"
              >R$ {{ formatTokens(snapshot.newWalletLimitTokens) }}</span
            >
            {{ $t('rep.panel.newWalletEnd') }}</template
          >
          <template v-else
            >{{ $t('rep.panel.smallPurchasesStart') }}
            <span class="whitespace-nowrap">R$ 100</span>
            {{ $t('rep.panel.smallPurchasesEnd') }}</template
          >
        </p>
        <p v-else-if="leadNote === 'cap'" class="mt-2 text-sm text-gray-600">
          {{ $t('rep.panel.capStart') }}
          <span class="whitespace-nowrap">R$ 1.000.000</span>
          {{ $t('rep.panel.newWalletEnd') }}
        </p>
        <p v-if="offerCents !== null" class="mt-2 text-sm text-gray-600">
          {{ $t('rep.panel.offerStart', { networkName }) }}
          <strong class="font-semibold text-gray-900 whitespace-nowrap"
            >R$ {{ formatBrl(offerCents) }}</strong
          >{{ $t('rep.panel.offerEnd') }}
        </p>
      </template>
      <ReputationChart
        v-else-if="activeTag === 'chart'"
        :limit-chart="limitChart"
        :limit-tokens="snapshot.limitTokens"
      />
      <ReputationHowItWorks
        v-else-if="activeTag === 'howItWorks'"
        :limit-tokens="snapshot.limitTokens"
        :next-limit-tokens="snapshot.nextLimitTokens"
        :new-wallet-limit-tokens="snapshot.newWalletLimitTokens"
        :offer-binds="offerCents !== null"
        :account-kind="accountKind"
        :account="snapshot.account"
        :network-name="networkName"
      />
      <ReputationVerification
        v-else
        :snapshot="snapshot"
        :network-name="networkName"
      />
      <ReputationTagGroup
        :tag="activeTag"
        :tags="tags"
        @update:tag="emit('update:tag', $event)"
      />
    </div>
  </div>
</template>
