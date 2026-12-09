<script setup lang="ts">
import { ref, watch } from 'vue';
import type { Hex } from 'viem';
import { useUser } from '@/composables/useUser';
import { useWalletAddress } from '@/queries/wallet';
import { useCopyAddress } from '@/composables/account/useAccountRouter';
import { readAllowlistRoot } from '@/blockchain/allowlist';
import { isOnAllowlist, sameAddress, shortHex } from '@/utils/allowlist';
import {
  addressesOf,
  parseAllowlistFile,
  fileSizeError,
  pickAllowlistFile,
  readReceivedAllowlists,
  writeReceivedAllowlists,
  type ReceivedAllowlist,
} from '@/utils/allowlistStorage';
import CopyIcon from '@/assets/copyPix.svg';
import StatusBadge from '@/components/ui/StatusBadge.vue';
import { t } from '@/i18n';

const user = useUser();
const walletAddress = useWalletAddress();
const copyAddress = useCopyAddress(walletAddress);

// The files the connected account imported; another account has its own.
const lists = ref<ReceivedAllowlist[]>([]);
// Not in the design: collapsed until asked for, or when a list is already here.
const open = ref(false);
watch(lists, (next) => {
  if (next.length) open.value = true;
});
watch(
  walletAddress,
  (account) => {
    lists.value = account ? readReceivedAllowlists(account) : [];
  },
  { immediate: true },
);
/** On-chain root per seller, keyed by lowercase address. */
const roots = ref<Record<string, Hex | null>>({});

const keyOf = (list: ReceivedAllowlist) => list.seller.toLowerCase();

let rootsRequest = 0;

const loadRoots = async () => {
  const request = ++rootsRequest;
  roots.value = {};
  const chainId = user.network.value.id;
  const sellers = lists.value.filter((list) => list.chainId === chainId);
  const entries = await Promise.all(
    sellers.map(async (list) => [
      keyOf(list),
      await readAllowlistRoot(list.seller).catch(() => null),
    ]),
  );
  if (request === rootsRequest) roots.value = Object.fromEntries(entries);
};

watch([() => user.network.value.id, lists], () => void loadRoots(), {
  immediate: true,
});

const includesMe = (list: ReceivedAllowlist): boolean =>
  !!walletAddress.value &&
  isOnAllowlist(addressesOf(list.entries), walletAddress.value);

const networkStatus = (list: ReceivedAllowlist) => {
  if (list.chainId !== user.network.value.id)
    return t('allow.received.statusOtherNetwork');
  const root = roots.value[keyOf(list)];
  if (root === undefined) return t('allow.received.statusReading');
  if (root === null) return t('allow.received.statusReadFailed');
  return root === list.root
    ? t('allow.received.statusActive')
    : t('allow.received.statusNotCurrent');
};

const persist = (next: ReceivedAllowlist[]): boolean => {
  lists.value = next;
  return (
    walletAddress.value !== null &&
    writeReceivedAllowlists(walletAddress.value, next)
  );
};

const importFile = async () => {
  if (!walletAddress.value) {
    user.showToast('error', t('allow.received.toastConnect'));
    return;
  }
  const picked = await pickAllowlistFile();
  if (!picked) return;
  const tooBig = fileSizeError(picked);
  if (tooBig) {
    user.showToast('error', tooBig);
    return;
  }
  const file = parseAllowlistFile(await picked.text());
  if (!file) {
    user.showToast('error', t('allow.received.toastInvalid'));
    return;
  }
  // One entry per seller, network and root. A file never takes the place of
  // another list, so an old file cannot push out the one that works: the
  // purchase uses whichever list has the root that is on-chain.
  const others = lists.value.filter(
    (list) =>
      list.chainId !== file.chainId ||
      !sameAddress(list.seller, file.seller) ||
      list.root !== file.root,
  );
  const saved = persist([
    ...others,
    { ...file, fileName: picked.name, importedAt: Date.now() },
  ]);
  if (saved) user.showToast('success', t('allow.received.toastImported'));
  else {
    user.showToast('error', t('allow.received.toastNotSaved'));
  }
};

const remove = (target: ReceivedAllowlist) => {
  if (persist(lists.value.filter((list) => list !== target))) return;
  user.showToast('error', t('allow.received.toastRemoveFailed'));
};
</script>

<template>
  <section class="flex w-full flex-col gap-4">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="text-xl font-semibold text-white">
          {{ $t('allow.received.title') }}
        </h2>
        <p class="text-sm text-gray-300">
          {{ $t('allow.received.subtitle') }}
        </p>
      </div>
      <div class="flex items-center gap-3">
        <button type="button" class="ghost-button" @click="importFile">
          {{ $t('allow.received.import') }}
        </button>
        <button
          type="button"
          class="text-sm font-semibold text-white underline cursor-pointer"
          :aria-expanded="open"
          @click="open = !open"
        >
          {{ open ? $t('allow.received.hide') : $t('allow.received.show') }}
        </button>
      </div>
    </div>
    <template v-if="open">
      <div class="flex flex-col gap-3 rounded-lg bg-white p-6 text-gray-900">
        <p class="text-gray-600">
          {{ $t('allow.received.intro') }}
        </p>
        <div class="flex items-center gap-2 rounded-lg bg-gray-100 p-3">
          <span class="flex-1 break-all font-mono text-sm">
            {{ walletAddress }}
          </span>
          <button
            type="button"
            class="rounded-md p-1 hover:bg-gray-200 cursor-pointer"
            :aria-label="$t('allow.received.copyAddress')"
            @click="copyAddress"
          >
            <CopyIcon class="h-4 w-auto [&_path]:stroke-current" />
          </button>
        </div>

        <ul v-if="lists.length" class="divide-y divide-gray-200">
          <li
            v-for="list in lists"
            :key="`${list.chainId}-${list.seller}-${list.root}`"
            class="flex flex-wrap items-center gap-3 py-3"
          >
            <div class="min-w-0 flex-1">
              <p class="font-semibold">
                {{ $t('allow.received.seller') }}
                <span class="font-mono">{{ shortHex(list.seller) }}</span>
              </p>
              <p class="truncate text-sm text-gray-500">
                {{ list.fileName }} · {{ networkStatus(list) }}
              </p>
            </div>
            <StatusBadge
              :status="includesMe(list) ? 'completed' : 'pending'"
              :custom-text="
                includesMe(list)
                  ? $t('allow.received.badgeIn')
                  : $t('allow.received.badgeOut')
              "
            />
            <button
              type="button"
              class="min-h-11 px-2 text-sm font-semibold text-red-700 hover:opacity-70 cursor-pointer"
              @click="remove(list)"
            >
              {{ $t('allow.received.remove') }}
            </button>
          </li>
        </ul>
        <p v-else class="py-2 text-center text-sm text-gray-400">
          {{ $t('allow.received.none') }}
        </p>
      </div>
    </template>
  </section>
</template>

<style scoped>
@reference "tailwindcss";

.ghost-button {
  @apply rounded-lg border border-gray-400 px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-white/10 cursor-pointer;
}
</style>
