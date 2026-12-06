<script setup lang="ts">
import {
  getCurrentAccount,
  getPublicClient,
  getWalletClient,
} from '@/blockchain/provider';
import CustomAlert from '@/components/ui/CustomAlert.vue';
import CustomButton from '@/components/ui/CustomButton.vue';
import { useUser } from '@/composables/useUser';
import { computed, onMounted, ref } from 'vue';
import ListingComponent from '@/components/ListingComponent/ListingComponent.vue';
import ReputationNewLimitLine from '@/components/BuyerSteps/Reputation/ReputationNewLimitLine.vue';
import type { LimitChange } from '@/utils/reputation';
import SwapOrderStatus from '@/components/Swap/SwapOrderStatus.vue';
import { cancelSwap, requoteSwap } from '@/blockchain/swap';
import { findSwapToken } from '@/model/BuyToken';
import { erc20Abi, type Hex } from 'viem';
import { isUserRejection } from '@/utils/walletPrompts';
import {
  useSellerLockStateQuery,
  useWalletDepositsQuery,
  useWalletAddress,
  useWalletTransactionsQuery,
} from '@/queries/wallet';
import { useWithdrawDepositMutation } from '@/queries/mutations';
import { t } from '@/i18n';

// props
const props = defineProps<{
  tokenAmount: number | undefined;
  newLimit: LimitChange | null;
  /** Present when the buyer asked for another token after the release; `brzWei` is the configured token it released. */
  swap?: { uid: Hex | null; token: string; brzWei: bigint; failure?: string };
  /** Rendered inside the offer column: the layout already shows the hero. */
  embedded?: boolean;
}>();

const user = useUser();
const { network, selectedToken } = user;
const walletAddress = useWalletAddress();

const alertType = ref<'withdraw' | 'withdrawError' | null>(null);
const isWatchingToken = ref(false);

const depositsQuery = useWalletDepositsQuery(
  network,
  selectedToken,
  walletAddress,
);
const transactionsQuery = useWalletTransactionsQuery(network, walletAddress);
const lockStateQuery = useSellerLockStateQuery(network, walletAddress);
const withdrawMutation = useWithdrawDepositMutation();

const depositList = computed(() => depositsQuery.data.value ?? []);
const lastWalletTransactions = computed(
  () => transactionsQuery.data.value ?? [],
);
const activeLockAmount = computed(
  () => lockStateQuery.data.value?.activeLockAmount ?? 0,
);
const loadingWalletTransactions = computed(
  () =>
    depositsQuery.isPending.value ||
    transactionsQuery.isPending.value ||
    lockStateQuery.isPending.value,
);

const callWithdraw = async (amount: string) => {
  if (!amount || !walletAddress.value) return;

  try {
    const withdrawn = await withdrawMutation.mutateAsync({
      amount,
      seller: walletAddress.value,
      network: network.value,
      token: network.value.tokens[selectedToken.value].address,
    });
    alertType.value = withdrawn ? 'withdraw' : 'withdrawError';
  } catch (error) {
    alertType.value = 'withdrawError';
    console.error('Não foi possível realizar o saque!', error);
  }
};

// EIP-747: `wallet_watchAsset` may resolve before the wallet shows its prompt,
// so the outcome stays up long enough to be read after the user decides.
const WATCH_RESULT_MS = 8_000;

const watchToken = async () => {
  // A retry must not show the previous attempt's outcome under the new prompt.
  user.toast.value = null;
  const tokenName = user.selectedToken.value;
  const token = user.network.value.tokens[tokenName];
  const chainId = user.network.value.id;
  const walletClient = await getWalletClient();

  if (!walletClient) {
    user.showToast('error', t('pix.done.toast.noWallet'));
    return;
  }

  isWatchingToken.value = true;
  try {
    // `wallet_watchAsset` registers against whatever chain the wallet is
    // actually on, so make sure it matches the token's chain first — otherwise
    // the user gets a phantom token for the wrong network.
    if (getCurrentAccount().chainId !== chainId) {
      await walletClient.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: `0x${chainId.toString(16)}` }],
      });
    }

    // Read symbol/decimals from the token itself — the chain is the source of
    // truth, and a wrong decimals in watchAsset renders every wallet balance
    // scaled wrong, permanently (EIP-747 has no unregister).
    const client = getPublicClient();
    const [symbol, decimals] = await Promise.all([
      client.readContract({
        address: token.address,
        abi: erc20Abi,
        functionName: 'symbol',
      }),
      client.readContract({
        address: token.address,
        abi: erc20Abi,
        functionName: 'decimals',
      }),
    ]);

    await walletClient.request({
      method: 'wallet_watchAsset',
      params: {
        type: 'ERC20',
        options: {
          address: token.address,
          symbol,
          decimals,
        },
      },
    });
    user.showToast(
      'success',
      t('pix.done.toast.added', { tokenName }),
      WATCH_RESULT_MS,
    );
  } catch (error) {
    user.showToast(
      'error',
      isUserRejection(error)
        ? t('pix.done.toast.cancelled')
        : t('pix.done.toast.failed'),
      WATCH_RESULT_MS,
    );
  } finally {
    isWatchingToken.value = false;
  }
};

// Emits
const emit = defineEmits(['makeAnotherTransaction', 'swapLive']);

const swapToken = computed(() =>
  props.swap ? findSwapToken(user.network.value, props.swap.token) : undefined,
);
const escrowAddress = computed(
  () => network.value.tokens[selectedToken.value].address,
);
const requoteBought = async () => {
  if (!props.swap) throw new Error('No purchase to swap');
  return requoteSwap(props.swap.token, props.swap.brzWei);
};
const keepEscrow = (uid: Hex) => cancelSwap(uid, escrowAddress.value);

// The buy flow re-enters this step after a purchase, so refresh what the
// wallet shows instead of waiting for staleTime to expire. The component is
// mounted fresh each time the flow reaches this step, so mounting is the
// event to hook — a watcher on a prop that is already true at mount never
// runs. `cancelRefetch: false` lets the initial fetch vue-query already
// started during setup finish: a cold mount issues exactly one request per
// query instead of refetch() cancelling and re-issuing it.
onMounted(() => {
  void Promise.all([
    depositsQuery.refetch({ cancelRefetch: false }),
    transactionsQuery.refetch({ cancelRefetch: false }),
    lockStateQuery.refetch({ cancelRefetch: false }),
  ]);
});
</script>

<template>
  <CustomAlert
    v-if="alertType"
    :key="alertType"
    class="mt-10"
    :type="alertType"
    @close-alert="alertType = null"
  />
  <div :class="props.embedded ? 'flex flex-col items-center w-full' : 'page'">
    <div v-if="!props.embedded" class="text-container">
      <span class="text font-extrabold sm:text-5xl text-xl max-w-[50rem]"
        >{{ $t('pix.done.heading1') }} <br />
        {{ $t('pix.done.heading2') }}
      </span>
    </div>
    <div class="main-container">
      <div class="flex flex-col w-full bg-white px-10 py-5 rounded-lg">
        <div>
          <!-- With a swap, the configured token is what the order below trades. -->
          <p>
            {{
              props.swap
                ? $t('pix.done.releasedFromOffer')
                : $t('pix.done.received')
            }}
          </p>
          <p class="text-2xl text-gray-900">
            {{ props.tokenAmount }} {{ selectedToken }}
          </p>
          <ReputationNewLimitLine
            v-if="props.newLimit"
            v-bind="props.newLimit"
          />
        </div>
        <div class="my-5">
          <p class="text-sm">
            <b>{{ $t('pix.done.notFound') }} </b><br />{{
              $t('pix.done.clickBelow')
            }}
            <br />
            {{ $t('pix.done.addToken', { token: selectedToken }) }}
          </p>
        </div>
        <CustomButton
          :text="$t('pix.done.addTokenButton')"
          :loading="isWatchingToken"
          @buttonClicked="watchToken"
        />
      </div>
      <SwapOrderStatus
        v-if="props.swap && swapToken"
        :order-uid="props.swap.uid"
        :failure="props.swap.failure"
        :token="swapToken.symbol"
        :token-address="swapToken.address"
        :keep="selectedToken"
        :requote="requoteBought"
        :cancel="keepEscrow"
        @live="emit('swapLive', $event)"
      />
      <button
        type="button"
        class="border-amber-500 border-2 rounded default-button text-white p-2 min-w-[198px]"
        @click="emit('makeAnotherTransaction')"
      >
        {{ $t('pix.done.newTransaction') }}
      </button>
    </div>
    <div
      class="flex justify-center mt-8 mb-6 text-white text-xl md:text-3xl font-bold"
    >
      {{ $t('pix.done.manage') }}
    </div>
    <div class="w-full max-w-xs md:max-w-lg">
      <ListingComponent
        :valid-deposits="depositList"
        :wallet-transactions="lastWalletTransactions"
        :active-lock-amount="activeLockAmount"
        :loading="loadingWalletTransactions"
        @deposit-withdrawn="callWithdraw"
      ></ListingComponent>
    </div>
  </div>
</template>

<style scoped>
@reference "tailwindcss";
.page {
  @apply flex flex-col items-center justify-center w-full mt-16;
}

p {
  @apply text-gray-900;
}

.text-container {
  @apply flex flex-col items-center justify-center gap-4;
}

.text {
  @apply text-white text-center;
}
</style>
