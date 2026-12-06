<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ChainContract } from 'viem';
import { useClipboard } from '@vueuse/core';
import { useUser } from '@/composables/useUser';
import { useWalletAddress } from '@/queries/wallet';
import type { TrustedBuyers } from '@/composables/useTrustedBuyers';
import { shortHex } from '@/utils/allowlist';
import ChevronDown from '@/assets/chevronDown.svg';
import ValidIcon from '@/assets/validIcon.svg';
import InfoIcon from '@/assets/info.svg';
import { t } from '@/i18n';

const props = defineProps<{ list: TrustedBuyers }>();
defineEmits<{ deactivate: [] }>();

const user = useUser();
const walletAddress = useWalletAddress();
const open = ref<'how' | 'check' | null>(null);
const toggle = (panel: 'how' | 'check') =>
  (open.value = open.value === panel ? null : panel);

const contract = computed(
  () => (user.network.value.contracts?.p2pix as ChainContract).address,
);
const explorer = computed(() => user.network.value.blockExplorers?.default.url);
const castCommand = computed(
  () =>
    `cast call ${contract.value} "sellerAllowList(address)(bytes32)" ${walletAddress.value} --rpc-url ${t('allow.header.castRpc')}`,
);
const { copy, copied, isSupported } = useClipboard({ legacy: true });

const comparison = computed(() => {
  const list = props.list;
  if (list.onChainRoot.value === null) return null;
  if (!list.isActive.value) {
    return t('allow.header.compare.inactive');
  }
  return list.savedOnChain.value
    ? t('allow.header.compare.equal')
    : t('allow.header.compare.different');
});

/** Root of the list in this browser, or of the edits when there are any. */
const localRoot = computed(() =>
  props.list.hasPending.value
    ? props.list.draftRoot.value
    : props.list.savedRoot.value,
);
</script>

<template>
  <div class="flex w-full flex-col items-center gap-4">
    <div class="flex flex-wrap items-center justify-center gap-x-6 gap-y-3">
      <span
        v-if="list.isActive.value && list.onChainRoot.value"
        class="root-pill"
      >
        <ValidIcon v-if="list.savedOnChain.value" class="shrink-0" />
        <InfoIcon v-else class="shrink-0 [&_path]:fill-gray-300" />
        <span class="font-semibold">{{ $t('allow.header.root') }}</span>
        <span class="font-mono font-semibold">
          {{ shortHex(list.onChainRoot.value) }}
        </span>
      </span>
      <button
        type="button"
        class="toggle"
        :aria-expanded="open === 'how'"
        @click="toggle('how')"
      >
        <span class="font-semibold">{{ $t('allow.header.how') }}</span>
        <ChevronDown
          class="h-4 w-4 transition-transform"
          :class="{ 'scale-y-[-1]': open === 'how' }"
        />
      </button>
      <button
        type="button"
        class="toggle"
        :aria-expanded="open === 'check'"
        @click="toggle('check')"
      >
        <span class="font-semibold">{{ $t('allow.header.check') }}</span>
        <ChevronDown
          class="h-4 w-4 transition-transform"
          :class="{ 'scale-y-[-1]': open === 'check' }"
        />
      </button>
      <button
        v-if="list.isActive.value"
        type="button"
        class="toggle"
        :disabled="list.busy.value"
        @click="$emit('deactivate')"
      >
        <span class="font-semibold">{{ $t('allow.header.deactivate') }}</span>
      </button>
    </div>

    <div v-if="open === 'how'" class="panel space-y-3">
      <p>
        {{ $t('allow.header.how.p1') }}
      </p>
      <p>
        {{ $t('allow.header.how.p2') }}
      </p>
      <p>
        {{ $t('allow.header.how.p3') }}
      </p>
      <p>
        {{ $t('allow.header.how.p4') }}
      </p>
      <p>
        {{ $t('allow.header.how.p5') }}
      </p>
      <p>
        {{ $t('allow.header.how.p6a') }}
        <span class="font-mono">setRoot()</span>
        {{ $t('allow.header.how.p6b') }}
      </p>
    </div>

    <div v-if="open === 'check'" class="panel">
      <dl class="grid gap-3 sm:grid-cols-2">
        <div>
          <dt class="label">{{ $t('allow.header.check.network') }}</dt>
          <dd class="font-semibold">{{ user.network.value.name }}</dd>
        </div>
        <div>
          <dt class="label">{{ $t('allow.header.check.contract') }}</dt>
          <dd class="font-mono">
            <a
              v-if="explorer"
              :href="`${explorer}/address/${contract}`"
              target="_blank"
              rel="noopener noreferrer"
              class="text-gray-900! underline"
            >
              {{
                $t('allow.header.check.contractName', {
                  contract: shortHex(contract),
                })
              }}
            </a>
            <template v-else>{{
              $t('allow.header.check.contractName', {
                contract: shortHex(contract),
              })
            }}</template>
          </dd>
        </div>
        <div>
          <dt class="label">{{ $t('allow.header.check.read') }}</dt>
          <dd class="font-mono">
            sellerAllowList({{ shortHex(walletAddress ?? '') }})
          </dd>
        </div>
        <div>
          <dt class="label">{{ $t('allow.header.check.onNetwork') }}</dt>
          <dd class="font-mono break-all">
            {{
              list.onChainRoot.value ??
              (list.readFailed.value
                ? $t('allow.header.check.readFailed')
                : $t('allow.header.check.reading'))
            }}
          </dd>
        </div>
        <div>
          <dt class="label">{{ $t('allow.header.check.computed') }}</dt>
          <dd class="font-mono break-all">{{ localRoot }}</dd>
        </div>
        <div>
          <dt class="label">{{ $t('allow.header.check.leaf') }}</dt>
          <dd>{{ $t('allow.header.check.leafValue') }}</dd>
        </div>
        <div>
          <dt class="label">{{ $t('allow.header.check.tree') }}</dt>
          <dd>{{ $t('allow.header.check.treeValue') }}</dd>
        </div>
      </dl>
      <p v-if="comparison" class="mt-3 text-gray-600">{{ comparison }}</p>
      <button
        v-if="isSupported"
        type="button"
        class="mt-3 rounded-lg border border-gray-300 px-3 py-2 font-medium hover:bg-gray-100 cursor-pointer"
        @click="copy(castCommand)"
      >
        {{ copied ? $t('allow.header.copyDone') : $t('allow.header.copy') }}
      </button>
    </div>
  </div>
</template>

<style scoped>
@reference "tailwindcss";

.root-pill {
  @apply flex items-center gap-2 rounded-full border border-gray-400 px-4 py-2 text-white;
}

.toggle {
  @apply flex items-center gap-2 text-white cursor-pointer hover:opacity-80 disabled:opacity-50;
}

.panel {
  @apply w-full max-w-3xl rounded-lg bg-white p-5 text-sm text-gray-900;
}

.label {
  @apply text-xs font-medium text-gray-500;
}
</style>
