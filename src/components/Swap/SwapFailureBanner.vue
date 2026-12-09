<script setup lang="ts">
import { computed } from 'vue';
import { useUser } from '@/composables/useUser';
import { configuredToken } from '@/model/NetworkEnum';
import { swapFailureText, type SwapFailure } from '@/utils/swapFailure';

defineProps<{ reason: SwapFailure; token: string }>();

const user = useUser();
const escrow = computed(() => configuredToken(user.network.value).symbol);
</script>

<template>
  <!-- Same look as CustomAlert: the quote has no route, the user picks what to do. -->
  <p
    role="status"
    class="w-full px-4 py-3 rounded-lg bg-amber-400 text-gray-900 text-sm sm:text-base font-semibold leading-snug"
  >
    {{ swapFailureText(reason, token) }}
    {{ $t('swap.fail.chooseEscrow', { escrow }) }}
  </p>
</template>
