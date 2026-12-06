<script setup lang="ts">
import { computed, ref } from 'vue';
import { useClipboard } from '@vueuse/core';
import CopyIcon from '@/assets/copyPix.svg';
import KeyIcon from '@/assets/keyOutline.svg';
import RedirectIcon from '@/assets/redirect.svg';
import { useAccountRouter } from '@/composables/account/useAccountRouter';
import { useSendForm } from '@/composables/account/useSendForm';
import { usePasskeyAccount } from '@/composables/usePasskeyAccount';
import { getNetworkImage, getTokenImage } from '@/utils/imagesPath';

const accountRouter = useAccountRouter();
const account = usePasskeyAccount();
const form = useSendForm();
const { copy } = useClipboard({ legacy: true });
const copied = ref(false);

const short = (value: string) => `${value.slice(0, 10)}…${value.slice(-8)}`;
const tiny = (value: string) => `${value.slice(0, 6)}…${value.slice(-4)}`;

const sent = form.lastSent;
const explorer = computed(() => sent.value?.network.blockExplorers?.default);
const explorerHref = computed(() =>
  sent.value?.txHash
    ? account.explorerTxUrl(sent.value.txHash, sent.value.network)
    : null,
);

const copyHash = async () => {
  await copy(sent.value?.txHash ?? '');
  copied.value = true;
  setTimeout(() => (copied.value = false), 1800);
};

const handleDone = () => {
  sent.value = null;
  copied.value = false;
  accountRouter.reset();
};
</script>

<template>
  <div
    v-if="account.busy.value && account.sending.value"
    class="flex flex-col items-center gap-4 py-2 text-center"
  >
    <div class="self-stretch text-left">
      <h2 class="acct-title">{{ $t('acct.status.sendingTitle') }}</h2>
      <p class="text-sm text-gray-600">
        {{
          $t('acct.status.sendingTo', {
            receiver: tiny(form.receiver.value.trim()),
          })
        }}
      </p>
    </div>
    <span
      aria-hidden="true"
      class="block w-10 h-10 rounded-full border-4 border-gray-200 border-t-gray-600 animate-spin motion-reduce:animate-none"
    />
    <p class="text-sm font-medium text-gray-900">
      {{ $t('acct.status.sendingNote') }}
    </p>
    <dl
      class="flex justify-between gap-2 w-full pt-4 border-t border-gray-200 text-sm"
    >
      <dt class="text-gray-600">{{ form.symbol.value }}</dt>
      <dd class="font-semibold text-gray-900">{{ form.amountText.value }}</dd>
    </dl>
  </div>

  <div
    v-else-if="account.busy.value"
    class="flex flex-col items-center gap-3 py-2 text-center"
  >
    <div>
      <h2 class="acct-title">
        {{
          account.isSmartAccount.value
            ? $t('acct.status.confirmPasskey')
            : $t('acct.status.confirmWallet')
        }}
      </h2>
      <p class="text-xs text-gray-600">
        {{
          $t('acct.status.confirmLine', {
            amountText: form.amountText.value,
            receiver: tiny(form.receiver.value.trim()),
          })
        }}
      </p>
    </div>
    <span
      class="flex items-center justify-center w-14 h-14 rounded-full bg-gray-100 text-gray-500"
    >
      <KeyIcon aria-hidden="true" class="w-7 h-7" />
    </span>
    <p class="text-sm text-gray-900">
      {{
        $t(
          account.isSmartAccount.value
            ? 'acct.status.promptPasskey'
            : 'acct.status.promptWallet',
          { amountText: form.amountText.value },
        )
      }}
      <span class="font-mono">{{ tiny(form.receiver.value.trim()) }}</span
      >.
    </p>
  </div>

  <template v-else-if="sent">
    <p
      class="flex items-center gap-2 -mx-5 -mt-5 px-5 py-3 rounded-t-lg bg-amber-400 text-sm font-bold text-gray-900"
    >
      <span
        class="flex items-center justify-center w-5 h-5 rounded-full bg-white text-xs"
        aria-hidden="true"
        >✓</span
      >
      {{ $t('acct.status.doneTitle') }}
    </p>
    <div class="flex flex-col items-center gap-1 pb-2 border-b border-gray-200">
      <p class="flex items-center gap-2 text-2xl font-bold text-gray-900">
        <img
          :src="
            sent.token
              ? getTokenImage(sent.token)
              : getNetworkImage(sent.network.name)
          "
          alt=""
          class="w-6 h-6"
        />
        {{ sent.amountText }}
      </p>
      <p class="text-xs text-gray-600">
        {{ $t('acct.status.doneTo') }}
        <span class="font-mono">{{ short(sent.to) }}</span>
      </p>
    </div>
    <dl
      class="flex flex-col divide-y divide-gray-200 -mt-2 text-sm text-gray-900"
    >
      <div class="flex justify-between gap-2 py-2.5">
        <dt class="text-gray-600">{{ $t('acct.status.received') }}</dt>
        <dd class="font-semibold">{{ sent.amountText }}</dd>
      </div>
      <div class="flex justify-between gap-2 py-2.5">
        <dt class="text-gray-600">{{ $t('acct.status.network') }}</dt>
        <dd class="flex items-center gap-1 font-semibold">
          <img
            :src="getNetworkImage(sent.network.name)"
            alt=""
            class="w-3.5 h-3.5"
          />
          {{ sent.network.name }}
        </dd>
      </div>
      <div v-if="sent.txHash" class="flex justify-between gap-2 py-2.5">
        <dt class="text-gray-600">{{ $t('acct.status.hash') }}</dt>
        <dd class="flex items-center gap-2">
          <span class="font-mono">{{ short(sent.txHash) }}</span>
          <button
            type="button"
            :aria-label="$t('acct.status.copyHash')"
            class="acct-link"
            @click="copyHash"
          >
            <span v-if="copied" class="text-xs">{{
              $t('acct.status.copied')
            }}</span>
            <CopyIcon v-else aria-hidden="true" class="scale-75" />
          </button>
        </dd>
      </div>
    </dl>
    <p
      v-if="account.isSmartAccount.value"
      class="px-2.5 py-2 rounded-lg bg-gray-100 text-xs text-gray-600"
    >
      {{ $t('acct.status.sponsored') }}
    </p>
    <a
      v-if="explorerHref && explorer"
      :href="explorerHref"
      target="_blank"
      rel="noopener noreferrer"
      class="account-button"
    >
      {{ $t('acct.status.viewOn', { explorer: explorer.name }) }}
      <RedirectIcon aria-hidden="true" class="[&_path]:fill-current" />
    </a>
    <button
      type="button"
      class="min-h-12 rounded-lg bg-[#ffb900] text-base font-semibold text-gray-900 transition-colors hover:bg-[#fe9a00] cursor-pointer"
      @click="handleDone"
    >
      {{ $t('acct.status.close') }}
    </button>
  </template>
</template>
