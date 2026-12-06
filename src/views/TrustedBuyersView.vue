<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { zeroHash } from 'viem';
import { useWalletAddress } from '@/queries/wallet';
import { useTrustedBuyers } from '@/composables/useTrustedBuyers';
import { getCurrentAccount } from '@/blockchain/provider';
import { entryLabel } from '@/utils/allowlistStorage';
import AllowlistHeader from '@/components/Allowlist/AllowlistHeader.vue';
import AddBuyerCard from '@/components/Allowlist/AddBuyerCard.vue';
import BuyerListPanel from '@/components/Allowlist/BuyerListPanel.vue';
import ConfirmListCard, {
  type ConfirmRow,
} from '@/components/Allowlist/ConfirmListCard.vue';
import ReceivedListsCard from '@/components/Allowlist/ReceivedListsCard.vue';
import CloseIcon from '@/assets/closeAlertIcon.svg';
import router from '@/router/index';
import { t } from '@/i18n';

const walletAddress = useWalletAddress();
const list = useTrustedBuyers();
const confirmDeactivate = ref(false);
const deactivated = ref(false);

const alertText = computed(() => {
  if (list.notStored.value) return t('allow.page.notStored');
  if (list.justSaved.value) return t('allow.page.savedOk');
  return deactivated.value ? t('allow.page.deactivatedOk') : '';
});
const closeAlert = () => {
  list.notStored.value = false;
  list.justSaved.value = false;
  deactivated.value = false;
};
watch(list.hasPending, (pending) => {
  if (pending) deactivated.value = false;
});

onMounted(() => {
  // walletAddress is set a tick after mount on reload; the connector is not.
  if (!getCurrentAccount().address) router.push({ name: 'home' });
});
// The resolved address is also null while a network switch re-resolves it: only a gone connector is a disconnect.
watch(walletAddress, (address) => {
  if (!address && !getCurrentAccount().address) router.push({ name: 'home' });
});

const FILES_GONE: ConfirmRow = {
  kind: 'info',
  text: t('allow.page.confirm.filesGone'),
};

const saveRows = computed<ConfirmRow[]>(() => [
  ...list.added.value.map((entry) => ({
    kind: 'in' as const,
    text: t('allow.page.confirm.rowIn', { label: entryLabel(entry) }),
  })),
  ...list.leaving.value.map((entry) => ({
    kind: 'out' as const,
    text: t('allow.page.confirm.rowOut', { label: entryLabel(entry) }),
  })),
  ...(list.isActive.value ? [FILES_GONE] : []),
]);

const returning = (count: number) => {
  if (count === 1) return t('allow.page.confirm.returnOne');
  if (count) return t('allow.page.confirm.returnMany', { count });
  return t('allow.page.confirm.returnAll');
};

const deactivateRows = computed<ConfirmRow[]>(() => [
  {
    kind: 'out',
    text: returning(list.savedOnChain.value ? list.saved.value.length : 0),
  },
  { kind: 'info', text: t('allow.page.confirm.allFilesGone') },
  { kind: 'ok', text: t('allow.page.confirm.addressesKept') },
]);

const deactivate = async () => {
  if (!(await list.deactivate())) return;
  confirmDeactivate.value = false;
  deactivated.value = true;
};
</script>

<template>
  <div class="page">
    <div
      v-if="alertText"
      class="flex w-full max-w-[61rem] items-center justify-between gap-4 rounded-lg bg-amber-400 px-6 py-3"
      :role="list.notStored.value ? 'alert' : 'status'"
    >
      <p class="text-lg font-semibold text-gray-900">
        {{ alertText }}
      </p>
      <button
        v-if="list.notStored.value"
        type="button"
        class="account-button shrink-0"
        @click="list.download"
      >
        {{ $t('allow.page.downloadFile') }}
      </button>
      <button
        type="button"
        class="shrink-0 p-1 cursor-pointer"
        :aria-label="$t('allow.page.closeAlert')"
        @click="closeAlert"
      >
        <CloseIcon />
      </button>
    </div>

    <div class="flex flex-col items-center gap-4 text-center text-white">
      <h1 class="font-extrabold sm:text-[30px] sm:leading-9 text-2xl">
        {{ $t('allow.page.title') }}
      </h1>
      <p class="max-w-[30rem] font-medium text-base">
        {{ $t('allow.page.intro') }}
      </p>
    </div>

    <AllowlistHeader :list="list" @deactivate="confirmDeactivate = true" />

    <div
      v-if="list.readFailed.value"
      class="flex w-full max-w-[61rem] flex-wrap items-center justify-between gap-3 rounded-lg bg-white p-4 text-gray-900"
      role="alert"
    >
      <p>{{ $t('allow.page.readFailed') }}</p>
      <button type="button" class="account-button" @click="list.reload">
        {{ $t('allow.page.retry') }}
      </button>
    </div>

    <div
      class="grid w-full max-w-[61rem] items-start gap-6"
      :class="{ 'lg:grid-cols-[minmax(0,25rem)_1fr]': !list.isForeign.value }"
    >
      <template v-if="!list.isForeign.value">
        <ConfirmListCard
          v-if="list.reviewing.value"
          :title="
            !list.draft.value.length
              ? $t('allow.page.confirm.titleDeactivate')
              : list.isActive.value
                ? $t('allow.page.confirm.titleSave')
                : $t('allow.page.confirm.titleActivate')
          "
          :count="list.draft.value.length"
          :active="list.isActive.value"
          :rows="saveRows"
          :root="list.draftRoot.value"
          :busy="list.busy.value"
          @back="list.reviewing.value = false"
          @sign="list.save"
        />
        <AddBuyerCard
          v-else
          :list="list"
          @review="list.reviewing.value = true"
        />
      </template>
      <BuyerListPanel :list="list" />
    </div>

    <div class="w-full max-w-[61rem]">
      <ReceivedListsCard />
    </div>

    <div
      v-if="confirmDeactivate"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      @click.self="confirmDeactivate = false"
    >
      <div class="w-full max-w-xl">
        <ConfirmListCard
          :title="$t('allow.page.confirm.titleDeactivate')"
          :count="0"
          active
          closable
          :rows="deactivateRows"
          :root="zeroHash"
          :busy="list.busy.value"
          @back="confirmDeactivate = false"
          @close="confirmDeactivate = false"
          @sign="deactivate"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
@reference "tailwindcss";

.page {
  @apply mt-16 mb-16 flex w-full flex-col items-center gap-8 px-4;
}
</style>
