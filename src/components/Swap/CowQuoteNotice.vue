<script setup lang="ts">
import { computed } from 'vue';
import { useUser } from '@/composables/useUser';
import { configuredToken } from '@/model/NetworkEnum';

const user = useUser();
const escrow = computed(() => configuredToken(user.network.value).symbol);
</script>

<template>
  <!-- DESIGN.md: a trade-off and its escape path go in the copy (SECURITY.md, api.cow.fi). -->
  <p class="text-gray-500 font-normal text-sm">
    Ao digitar, a cotação vai à CoW (api.cow.fi) com o valor e o endereço da
    carteira conectada. Escolha {{ escrow }} para não enviar cotações.
  </p>
</template>
