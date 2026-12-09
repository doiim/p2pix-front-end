<script setup lang="ts">
import { computed } from 'vue';
import type { Address } from 'viem';
import { formatTokens } from '@/utils/reputation';
import { shortAddress } from '@/utils/shortAddress';
import type { AccountKind } from '@/utils/reputation';
import { t } from '@/i18n';

const props = defineProps<{
  limitTokens: bigint;
  nextLimitTokens: bigint | null;
  newWalletLimitTokens: bigint;
  offerBinds: boolean;
  accountKind: AccountKind;
  account: Address;
  networkName: string;
}>();

// Buying the full limit is impossible in one purchase when a smaller offer binds.
const nextTokens = computed(() =>
  props.offerBinds ? null : props.nextLimitTokens,
);

const accountLine = computed(() =>
  props.accountKind === 'smartAccount'
    ? t('rep.how.accountSmart', {
        account: shortAddress(props.account, 5, '...'),
        networkName: props.networkName,
      })
    : t('rep.how.accountWallet', {
        account: shortAddress(props.account, 5, '...'),
        networkName: props.networkName,
      }),
);
</script>

<template>
  <div>
    <p v-if="nextTokens !== null" class="m-0 text-sm text-gray-600">
      {{ $t('rep.how.next.before') }}
      <span class="whitespace-nowrap">R$ {{ formatTokens(limitTokens) }}</span>
      {{ $t('rep.how.next.after') }}
      <strong class="font-semibold text-gray-900 whitespace-nowrap"
        >R$ {{ formatTokens(nextTokens) }}</strong
      >.
    </p>
    <ul
      class="mt-2 first:mt-0 pl-4 list-disc text-xs text-gray-600 [&>li+li]:mt-1.5"
    >
      <li class="text-gray-600">
        {{ $t('rep.how.check') }} <span class="whitespace-nowrap">R$ 100</span>
        {{ $t('rep.how.checkAfter') }}
      </li>
      <li class="text-gray-600">
        {{ $t('rep.how.start') }}
        <span class="whitespace-nowrap"
          >R$ {{ formatTokens(newWalletLimitTokens) }}</span
        >
        {{ $t('rep.how.startAfter') }}
      </li>
      <li class="text-gray-600">
        {{ $t('rep.how.expire') }}
        <span class="whitespace-nowrap">R$ 100</span
        >{{ $t('rep.how.expireAfter') }}
        <span class="whitespace-nowrap">R$ 100</span>.
      </li>
      <li class="text-gray-600">
        {{ $t('rep.how.cap') }}
        <span class="whitespace-nowrap">R$ 1.000.000</span>
        {{ $t('rep.how.capAfter') }}
      </li>
      <li class="text-gray-600">
        {{ $t('rep.how.public') }}
      </li>
      <li class="text-gray-600">
        {{ $t('rep.how.admin') }}
      </li>
      <li class="text-gray-600">
        {{ $t('rep.how.direct') }}
        <code class="font-mono text-xs text-gray-900">lock()</code>
        {{ $t('rep.how.directAfter') }}
      </li>
    </ul>
    <p class="mt-3 text-xs text-gray-600">{{ accountLine }}</p>
  </div>
</template>
