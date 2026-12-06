<script setup lang="ts">
import { ref } from 'vue';
import { t } from '@/i18n';
const props = defineProps<{
  type: string;
  /** A line under the message, e.g. which reservation it is about. */
  detail?: string;
}>();

const alertText = ref<string>('');

switch (props.type) {
  case 'buy':
    alertText.value = t('ui.alert.buy');
    break;
  case 'sell':
    alertText.value = t('ui.alert.sell');
    break;
  case 'redirect':
    alertText.value = t('ui.alert.redirect');
    break;
  case 'proving':
    alertText.value = t('ui.alert.proving');
    break;
  case 'releasing':
    alertText.value = t('ui.alert.releasing');
    break;
  case 'pixWarning':
    alertText.value = t('ui.alert.pixWarning');
    break;
  case 'lockPending':
    alertText.value = t('ui.alert.lockPending');
    break;
  case 'withdraw':
    alertText.value = t('ui.alert.withdraw');
    break;
  case 'withdrawError':
    alertText.value = t('ui.alert.withdrawError');
    break;
  case 'sweep':
    alertText.value = t('ui.alert.sweep');
    break;
  case 'sweepEmpty':
    alertText.value = t('ui.alert.sweepEmpty');
    break;
  case 'sweepError':
    alertText.value = t('ui.alert.sweepError');
    break;
}
</script>
<template>
  <!-- In the page flow, above the cards: it never covers them (no overlay). -->
  <div
    role="status"
    class="flex flex-wrap items-center justify-end gap-x-4 gap-y-2 w-full px-4 py-3 rounded-lg bg-amber-400 text-gray-900"
  >
    <p
      class="flex-1 min-w-[12rem] text-sm sm:text-base font-semibold leading-snug"
    >
      <strong v-if="props.type === 'pixWarning'" class="font-extrabold">{{
        $t('ui.alert.pixWarningTitle')
      }}</strong>
      {{ alertText }}
      <span v-if="props.detail" class="block font-medium">{{
        props.detail
      }}</span>
    </p>
    <button
      v-if="props.type === 'redirect'"
      type="button"
      class="alert-action"
      @click="$emit('go-to-lock')"
    >
      {{ $t('ui.alert.redirectYes') }}
    </button>
    <button
      v-if="props.type === 'pixWarning'"
      type="button"
      class="alert-action"
      @click="$emit('close-alert')"
    >
      {{ $t('ui.alert.pixWarningOk') }}
    </button>
    <button
      v-else-if="props.type !== 'proving' && props.type !== 'releasing'"
      type="button"
      :aria-label="$t('ui.alert.close')"
      class="flex items-center justify-center size-8 rounded cursor-pointer"
      @click="$emit('close-alert')"
    >
      <img src="../../assets/closeAlertIcon.svg" alt="" class="w-3" />
    </button>
  </div>
</template>

<style scoped>
@reference "tailwindcss";
.alert-action {
  @apply h-8 px-4 rounded-lg border-2 border-white text-sm font-semibold cursor-pointer;
}
</style>
