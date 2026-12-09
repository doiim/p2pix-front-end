<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { formatUnits, type Address, type Hex } from 'viem';
import CustomButton from '@/components/ui/CustomButton.vue';
import StatusBadge, { type StatusType } from '@/components/ui/StatusBadge.vue';
import {
  getSwapOrder,
  separatePrompts,
  tokenDecimals,
} from '@/blockchain/swap';
import { promptsNotice, walletErrorMessage } from '@/utils/walletPrompts';
import { classifySwapFailure, swapFailureText } from '@/utils/swapFailure';
import { CowApiError, type OrderState, type OrderStatus } from '@/utils/cowApi';
import { configuredToken } from '@/model/NetworkEnum';
import { Networks } from '@/config/networks';
import { ORDER_VALIDITY_SECONDS } from '@/blockchain/cowOrder';
import { useUser } from '@/composables/useUser';

/**
 * A CoW order's status card, for both sides: the buyer trading the released
 * configured token for another token, and the seller buying it before the deposit.
 */
const props = defineProps<{
  orderUid: Hex | null;
  /** Chain the order was placed on: its order book and token reads live there. */
  orderChainId: number;
  /** pt-BR reason the order was not sent, shown while there is no uid. */
  failure?: string;
  /** Token the order buys. */
  token: string;
  tokenAddress: Address;
  /** Token the order sells, which stays in the wallet if it does not fill. */
  keep: string;
  requote: () => Promise<Hex>;
  cancel: (uid: Hex) => Promise<void>;
}>();

const emit = defineEmits<{
  fulfilled: [];
  /** Expired or cancelled: nothing was bought. */
  unfilled: [];
  live: [live: boolean];
}>();

const user = useUser();
// The order lives on the chain it was sent on, not necessarily the selected
// one. Cancel and requote read the selected network, so on another one they
// would act on the wrong order book.
const orderNetworkName = computed(
  () =>
    Networks.find((n) => n.id === props.orderChainId)?.name ??
    String(props.orderChainId),
);
const offOrderNetwork = computed(
  () => user.network.value.id !== props.orderChainId,
);
const uid = ref<Hex | null>(props.orderUid);
const order = ref<OrderState | null>(null);
// The order was sent (or may have been) and the order book could not tell its
// status, now or before: nothing here can say it is not live.
const unknown = ref<boolean>(false);
const busy = ref<boolean>(false);
const actionError = ref<string>('');
const decimals = ref<number | null>(null);
const requoteNotice = ref<string | null>(null);

const BADGES: Record<OrderStatus, { status: StatusType; text: string }> = {
  presignaturePending: { status: 'pending', text: 'Aguardando execução' },
  open: { status: 'pending', text: 'Aguardando execução' },
  fulfilled: { status: 'completed', text: 'Concluída' },
  expired: { status: 'expired', text: 'Expirada' },
  cancelled: { status: 'expired', text: 'Cancelada' },
};

const isLive = computed(
  () =>
    uid.value !== null &&
    (order.value === null ||
      order.value.status === 'open' ||
      order.value.status === 'presignaturePending'),
);

const badge = computed(() => {
  if (uid.value === null)
    return { status: 'expired' as const, text: 'Não enviada' };
  if (unknown.value)
    return { status: 'pending' as const, text: 'Status desconhecido' };
  return BADGES[order.value?.status ?? 'open'];
});

const received = computed(() =>
  order.value?.status === 'fulfilled' && decimals.value !== null
    ? formatUnits(order.value.executedBuyAmount, decimals.value)
    : null,
);

let readGeneration = 0;
const refresh = async (): Promise<void> => {
  const readUid = uid.value;
  if (!readUid) return;
  const mine = ++readGeneration;
  const read = await getSwapOrder(readUid).catch((cause: unknown) => {
    console.error('[swap] order status unavailable', cause);
    return null;
  });
  // A later read (after a cancel or re-quote) owns the status now, and another
  // order's read must never land on this card.
  if (mine !== readGeneration || uid.value !== readUid) return;
  // A failed read keeps the last status read; with none, it is unknown.
  order.value = read ?? order.value;
  unknown.value = order.value === null;
};

// The token that is not the network's configured one: what a quote can have no route for.
const swapSymbol = computed(() =>
  props.token === configuredToken(user.network.value).symbol
    ? props.keep
    : props.token,
);

const run = async (action: () => Promise<void>, failure: string) => {
  busy.value = true;
  actionError.value = '';
  await action().catch((cause) => {
    console.error('[swap]', cause);
    actionError.value = walletErrorMessage(
      cause,
      cause instanceof CowApiError
        ? swapFailureText(classifySwapFailure(cause), swapSymbol.value)
        : failure,
    );
  });
  busy.value = false;
};

const withdraw = () => {
  if (offOrderNetwork.value) return;
  return run(async () => {
    if (uid.value) await props.cancel(uid.value);
    await refresh();
  }, 'Não foi possível cancelar a ordem. Tente de novo.');
};

const requote = () => {
  if (offOrderNetwork.value) return;
  return run(async () => {
    uid.value = await props.requote();
    order.value = null;
    unknown.value = false;
    await refresh();
  }, 'Não foi possível cotar de novo. Tente em instantes.');
};

// Lets a parent keep the screen mounted (and this poll running) while the order can still fill.
watch(isLive, (live) => emit('live', live), { immediate: true });

watch(
  () => order.value?.status,
  (status) => {
    if (status === 'fulfilled') emit('fulfilled');
    if (status === 'expired' || status === 'cancelled') emit('unfilled');
  },
);

let poll: ReturnType<typeof setInterval> | undefined;

// Status and decimals belong to the order's chain: reading them while another
// network is selected asks the wrong order book and token.
const loadOrder = (): void => {
  if (offOrderNetwork.value) return;
  void refresh();
  tokenDecimals(user.network.value, props.tokenAddress)
    .then((value) => (decimals.value = value))
    .catch((cause) => console.error('[swap] decimals unavailable', cause));
};

// The poll starts first and synchronously: a failed side read must never leave a fill undetected.
// It rests while another network is selected: the order book asked would be that network's.
onMounted(() => {
  poll = setInterval(() => {
    if (isLive.value && !offOrderNetwork.value) void refresh();
  }, 10_000);
  loadOrder();
  separatePrompts(false)
    .catch(() => [])
    .then((prompts) => {
      requoteNotice.value = promptsNotice(prompts, {
        sell: props.keep,
        buy: props.token,
      });
    });
});

// Back on the order's chain, read what the switch skipped.
watch(offOrderNetwork, (off) => {
  if (!off) loadOrder();
});

onUnmounted(() => {
  clearInterval(poll);
  // An in-flight read must not apply to a card that no longer exists.
  readGeneration += 1;
});
</script>

<template>
  <div class="flex flex-col w-full bg-white px-10 py-5 rounded-lg gap-3">
    <div class="flex justify-between items-center gap-2">
      <p class="text-gray-900">Troca para {{ token }}</p>
      <StatusBadge :status="badge.status" :custom-text="badge.text" />
    </div>
    <p
      v-if="uid === null && failure"
      class="text-sm text-gray-900 font-semibold"
    >
      {{ failure }}
    </p>
    <p v-if="received" class="text-2xl text-gray-900">
      {{ received }} {{ token }}
    </p>
    <p v-else-if="unknown" class="text-sm text-gray-900">
      A ordem foi enviada, mas não foi possível confirmar o status dela. Se for
      executada, o {{ token }} chega na sua carteira. Para garantir que o
      {{ keep }} fique com você, cancele a ordem abaixo.
    </p>
    <p v-else-if="isLive" class="text-sm text-gray-900">
      A ordem vale por {{ ORDER_VALIDITY_SECONDS / 60 }} minutos. Se não for
      executada, o {{ keep }} fica na sua carteira.
    </p>
    <p v-else class="text-sm text-gray-900">
      O {{ keep }} está na sua carteira. Você pode cotar a troca de novo.
    </p>
    <p v-if="offOrderNetwork" class="text-sm text-gray-900">
      Esta ordem está na rede {{ orderNetworkName }}. Volte para ela para
      cancelar ou cotar de novo.
    </p>
    <p v-if="actionError" class="text-sm text-red-500">{{ actionError }}</p>
    <CustomButton
      v-if="isLive"
      :text="`Ficar com ${keep}`"
      variant="outline"
      :loading="busy"
      :is-disabled="offOrderNetwork"
      @buttonClicked="withdraw"
    />
    <template v-else-if="!received">
      <p v-if="requoteNotice" class="text-sm text-gray-900">
        {{ requoteNotice }}
      </p>
      <CustomButton
        text="Cotar de novo"
        :loading="busy"
        :is-disabled="offOrderNetwork"
        @buttonClicked="requote"
      />
    </template>
  </div>
</template>
