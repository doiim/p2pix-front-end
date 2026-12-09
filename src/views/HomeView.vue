<script setup lang="ts">
import SearchComponent from '@/components/BuyerSteps/BuyerSearchComponent.vue';
import AccountLayout from '@/components/SmartAccount/AccountLayout.vue';
import ActivityTab from '@/components/SmartAccount/ActivityTab.vue';
import OfferTabs from '@/components/SmartAccount/OfferTabs.vue';
import LoadingComponent from '@/components/ui/LoadingComponent.vue';
import BuyConfirmedComponent from '@/components/BuyerSteps/BuyConfirmedComponent.vue';
import { ref, shallowRef, onMounted, watch, computed } from 'vue';
import { onBeforeRouteUpdate, useRoute } from 'vue-router';
import { useUser } from '@/composables/useUser';
import { usePasskeyAccount } from '@/composables/usePasskeyAccount';
import { useWalletAddress } from '@/queries/wallet';
import QrCodeComponent from '@/components/BuyerSteps/QrCodeComponent.vue';
import { LockIdUnrecoverableError } from '@/blockchain/buyerMethods';
import { checkUnreleasedLock } from '@/blockchain/wallet';
import { isAmountNotAllowedError } from '@/blockchain/reputation';
import { useReputation } from '@/composables/useReputation';
import type { BuyPress, LimitChange } from '@/utils/reputation';
import { getUnreleasedLockById } from '@/blockchain/events';
import {
  invalidateLocks,
  useAddLockMutation,
  useReleaseLockMutation,
} from '@/queries/mutations';
import { queryClient } from '@/queries/client';
import { lockKey, queryKeyRoots } from '@/queries/keys';
import type { ValidDeposit } from '@/model/ValidDeposit';
import CustomAlert from '@/components/ui/CustomAlert.vue';
import {
  clearSwapIntent,
  loadSwapIntent,
  releaseAndSwap,
  saveSwapIntent,
  separatePrompts,
  type SwapIntent,
} from '@/blockchain/swap';
import { promptsNotice } from '@/utils/walletPrompts';
import { escrowOnlyText, type SwapFailure } from '@/utils/swapFailure';
import type { NetworkConfig } from '@/model/NetworkEnum';
import type { Address, Hex } from 'viem';
import { releaseErrorMessage, type PixProof } from '@/utils/pixProof';
import { reservationLabel } from '@/utils/reservation';
import { useLeaveGuard } from '@/composables/useLeaveGuard';

enum Step {
  Search,
  Buy,
  List,
}

const user = useUser();
const account = usePasskeyAccount();
// A smart account signs on its own: nothing to confirm in a wallet while it sends.
const loadingTitle = computed(() =>
  account.isSmartAccount.value ? 'Enviando para a rede' : undefined,
);
const reputation = useReputation();

// States
const { network } = user;
const walletAddress = useWalletAddress();
const addLockMutation = useAddLockMutation();
const releaseLockMutation = useReleaseLockMutation();
const loadingLock = computed(() => addLockMutation.isPending.value);
// The Buy step opens before addLock starts: until the lock has an id there is no Pix to show.
const waitingLock = computed(() => loadingLock.value || !lockID.value);
// The swap release bypasses the mutation, so it has its own flag.
const swapReleasing = ref(false);
const loadingRelease = computed(
  () => releaseLockMutation.isPending.value || swapReleasing.value,
);
const flowStep = ref<Step>(Step.Search);
// Closing or reloading while the release is in flight would hide its outcome.
useLeaveGuard(loadingRelease);

// The hero follows the step; the account panel stays beside the offer card.
const hero = computed(() => {
  if (flowStep.value === Step.Buy) {
    // While loading, say what is happening instead of falling back to the search hero.
    return waitingLock.value
      ? { title: 'Reservando a oferta', subtitle: '' }
      : {
          title: 'Utilize o QR Code ou copie o código para realizar o Pix',
          subtitle:
            'Após realizar o Pix no banco de sua preferência, clique no botão abaixo para liberação dos tokens.',
        };
  }
  if (flowStep.value === Step.List) {
    return loadingRelease.value
      ? { title: 'Liberando seus tokens', subtitle: '' }
      : {
          title: 'Os tokens já foram transferidos para a sua carteira!',
          subtitle: '',
        };
  }
  return { title: undefined, subtitle: undefined };
});
const sellerAddress = ref<Address>();
const tokenAmount = ref<number>();
// The lock's amount in base units: what a re-quote after the release may sell.
const lockWei = ref<bigint>();
const lockToken = ref<Address>();
// What the open-purchase banner names; the lock's network is the selected one there.
const openPurchase = computed(() =>
  lockToken.value && tokenAmount.value !== undefined
    ? reservationLabel(network.value, {
        lockID: lockID.value,
        amount: tokenAmount.value,
        token: lockToken.value,
      })
    : undefined,
);
const lockID = ref<string>('');
// The chain `lockID` was found on, always set together with it: the id alone
// names another lock on every other chain.
const lockNetwork = shallowRef<NetworkConfig>();
const showModal = ref<boolean>(false);
// The Pix warning shows each time the QR step opens (new lock or resumed one).
const showPixWarning = ref<boolean>(true);
watch(flowStep, (step) => {
  if (step === Step.Buy) showPixWarning.value = true;
});
const showBuyAlert = ref<boolean>(false);
const showLockRecoveryAlert = ref<boolean>(false);
const swapResult = ref<{
  uid: Hex | null;
  /** Chain the order was sent on; the status card reads there, not the selected network. */
  chainId: number;
  token: string;
  brzWei: bigint;
  failure?: string;
}>();
const releaseNotice = ref<string | null>(null);
// The swap order card reports while it is mounted, on the purchase-complete step only.
const swapLive = ref(false);
watch(flowStep, (step) => {
  if (step !== Step.List) swapLive.value = false;
});
const route = useRoute();
// Neither history.state nor the URL is ours to trust: anything but a plain
// lock id opens the search step. `/:lockID` alone (a shared or bookmarked
// link) carries no state.
const lockIdCandidates: unknown[] = [
  window.history.state?.lockID,
  route.params.lockID,
];
const paramLockID = lockIdCandidates
  .map((value) =>
    typeof value === 'string' || typeof value === 'number' ? String(value) : '',
  )
  .find((value) => /^\d+$/.test(value));
// Set when the contract refused the lock with AmountNotAllowed: the search step reopens with that press.
const searchRefusal = ref<BuyPress | null>(null);
// The limit before and after the last release, for the purchase-complete screen; null when unknown or unchanged.
const newLimit = ref<LimitChange | null>(null);

// A refusal belongs to the search step it reopened: leaving that step (e.g. to resume a pending lock) drops it.
watch(flowStep, (step) => {
  if (step === Step.Search) return;
  searchRefusal.value = null;
  // The open-purchase alert belongs to the search step; it must not wait there for the next visit.
  showModal.value = false;
});

const confirmBuyClick = async (
  selectedDeposit: ValidDeposit,
  press: BuyPress,
  swapIntent?: SwapIntent,
) => {
  searchRefusal.value = null;
  tokenAmount.value = press.amount;
  lockToken.value = selectedDeposit.token;
  lockWei.value = press.wei;
  swapResult.value = undefined;
  // Reset any lockID left over from a previous purchase so that, if addLock
  // throws LockIdUnrecoverableError and checkForUnreleasedLocks does not
  // recover an id, the `if (lockID.value)` check below does not mistake a
  // stale id from purchase #1 for a successful recovery of purchase #2.
  // Cleared before the step changes: the QR step waits for an id (waitingLock).
  lockID.value = '';
  flowStep.value = Step.Buy;
  const lockedOn = network.value;

  try {
    const newLockID = await addLockMutation.mutateAsync({
      sellerAddress: selectedDeposit.seller,
      tokenAddress: selectedDeposit.token,
      amount: press.wei,
      skipAllowlist: press.skipAllowlist,
    });
    lockNetwork.value = lockedOn;
    lockID.value = String(newLockID);
  } catch (err) {
    console.error(err);
    if (err instanceof LockIdUnrecoverableError) {
      // The lock is funded on-chain: look it up instead of abandoning it.
      await checkForUnreleasedLocks().catch(console.error);
      if (lockID.value) {
        showModal.value = false;
      } else {
        // Without an id there is nothing for the QR step to render, so go
        // back to the search screen and say the lock is out there.
        flowStep.value = Step.Search;
        showLockRecoveryAlert.value = true;
      }
      return;
    }
    if (isAmountNotAllowedError(err)) {
      // Re-read while the loading screen is up, so the search step opens with the limit the
      // contract applied; at most 4 s, since nothing is being sent. A slower read keeps running
      // and the search step shows it land ("Verificando seu limite…", then R3).
      await reputation.refresh({ timeoutMs: 4000 });
      searchRefusal.value = press;
    } else {
      user.showToast('error', releaseErrorMessage(err));
    }
    flowStep.value = Step.Search;
  } finally {
    if (swapIntent && lockID.value)
      saveSwapIntent(selectedDeposit.network.id, lockID.value, swapIntent);
  }
};

const releaseTransaction = async (proof: PixProof) => {
  flowStep.value = Step.List;
  showBuyAlert.value = true;
  newLimit.value = null;
  const beforeTokens = reputation.snapshot.value?.limitTokens ?? null;
  const networkName = network.value.name;

  try {
    // The order belongs to the chain selected when the release starts, even if
    // the user switches networks before the status card mounts.
    const chainId = network.value.id;
    const intent = loadSwapIntent(chainId, lockID.value);
    releaseNotice.value = null;
    let released: {
      uid: Hex | null;
      blockNumber: bigint;
      failure?: SwapFailure;
    };
    if (intent) {
      // Loading from the first await: before this, the step showed the receipt of a release not yet sent.
      swapReleasing.value = true;
      try {
        releaseNotice.value = promptsNotice(
          await separatePrompts(true).catch(() => []),
          { sell: user.selectedToken.value, buy: intent.token },
        );
        released = await releaseAndSwap(BigInt(lockID.value), proof, intent);
      } finally {
        swapReleasing.value = false;
      }
      // The swap path bypasses the release mutation, so invalidate here. The release is done:
      // a failed refresh must not turn it into an error screen.
      await invalidateLocks().catch(console.error);
      swapResult.value = {
        uid: released.uid,
        chainId,
        token: intent.token,
        brzWei: lockWei.value ?? 0n,
        failure: released.failure
          ? escrowOnlyText(
              released.failure,
              intent.token,
              user.selectedToken.value,
            )
          : undefined,
      };
    } else {
      const receipt = await releaseLockMutation.mutateAsync({
        lockID: BigInt(lockID.value),
        proof,
      });
      released = { uid: null, blockNumber: receipt.blockNumber };
    }
    clearSwapIntent(network.value.id, lockID.value);
    // Not awaited: the screen shows now and the line appears once the read lands. refresh() never rejects.
    void reputation.refresh({ minBlock: released.blockNumber }).then((read) => {
      newLimit.value =
        read.ok &&
        beforeTokens !== null &&
        read.snapshot.limitTokens !== beforeTokens
          ? {
              networkName,
              beforeTokens,
              afterTokens: read.snapshot.limitTokens,
            }
          : null;
    });
  } catch (err) {
    console.error(err);
    user.showToast('error', releaseErrorMessage(err));
    showBuyAlert.value = false;
    flowStep.value = Step.Buy;
  }
};

// "Sim" answers the alert: once resumed it must not come back when this purchase completes.
const resumeLock = () => {
  showModal.value = false;
  flowStep.value = Step.Buy;
};

const checkForUnreleasedLocks = async (): Promise<void> => {
  const address = walletAddress.value;
  const lockedOn = network.value;
  if (!address) throw new Error('Carteira não conectada');
  const lock = await queryClient.fetchQuery({
    queryKey: [...queryKeyRoots.unreleasedLock, lockedOn.id, address],
    queryFn: () => checkUnreleasedLock(address, lockedOn),
    // This is the recovery read after a funded-but-id-less lock, so it has to
    // reach the chain: with the default staleTime a warm entry (the check that
    // ran when the address was resolved) would be returned as-is and the id
    // would never be found.
    staleTime: 0,
  });
  // An answer for a wallet or network no longer selected moves nothing.
  if (address !== walletAddress.value || lockedOn.id !== network.value.id)
    return;
  if (lock) {
    lockNetwork.value = lockedOn;
    lockID.value = String(lock.lockID);
    tokenAmount.value = lock.amount;
    lockWei.value = lock.amountWei;
    lockToken.value = lock.tokenAddress;
    sellerAddress.value = lock.sellerAddress;
    showModal.value = flowStep.value === Step.Search;
  } else {
    flowStep.value = Step.Search;
    showModal.value = false;
  }
};

// A check that could not answer leaves the flow where it is (the QR step refuses on its own a lock
// that is not the connected wallet's); the search step says so until one answers. Only the latest
// check sets it: an older answer is about a wallet or network no longer selected.
const locksCheck = ref<'failed' | 'retrying' | null>(null);
let locksCheckRun = 0;
const recheckLocks = async (): Promise<void> => {
  const run = ++locksCheckRun;
  if (locksCheck.value) locksCheck.value = 'retrying';
  const answered = await checkForUnreleasedLocks().then(
    () => true,
    (err: unknown) => {
      console.error(err);
      return false;
    },
  );
  if (run === locksCheckRun) locksCheck.value = answered ? null : 'failed';
};

if (paramLockID) {
  const lockedOn = network.value;
  const lockToRedirect = await queryClient.fetchQuery({
    queryKey: lockKey(lockedOn.id, paramLockID),
    queryFn: () => getUnreleasedLockById(BigInt(paramLockID), lockedOn),
  });
  if (lockToRedirect) {
    lockNetwork.value = lockedOn;
    lockID.value = String(lockToRedirect.lockID);
    tokenAmount.value = lockToRedirect.amount;
    lockWei.value = lockToRedirect.amountWei;
    lockToken.value = lockToRedirect.tokenAddress;
    sellerAddress.value = lockToRedirect.sellerAddress;
    flowStep.value = Step.Buy;
  } else {
    flowStep.value = Step.Search;
  }
} else {
  // A lock being created or a release on its way owns the screen.
  const sendInProgress = () =>
    (flowStep.value === Step.Buy && waitingLock.value) || loadingRelease.value;
  // A wallet or network event moves neither a send nor the purchase-complete
  // screen, and does not swap the lock under them.
  const flowBusy = () => sendInProgress() || flowStep.value === Step.List;

  watch(walletAddress, async () => {
    // A cleared address means the effective-address resolution either
    // disconnected or failed; either way there is no lock to look up, so
    // return early instead of running the query and surfacing a spurious
    // 'Carteira não conectada' error from the watcher.
    if (!walletAddress.value || flowBusy()) return;
    await recheckLocks();
  });

  watch(network, async () => {
    if (walletAddress.value && !flowBusy()) await recheckLocks();
  });

  // The logo navigates to `/` even while it is open (any other path remounts
  // this view): the buy flow starts over at the search step, where an open
  // lock brings up its resume prompt. A send on its way, or a swap order that
  // can still fill, keeps the screen, so its outcome and controls are not lost.
  onBeforeRouteUpdate((to, from) => {
    if (to.fullPath !== from.fullPath) return;
    if (sendInProgress() || swapLive.value) return false;
    // The QR step's lock is offered as held: the subgraph may not list it yet.
    // Elsewhere `lockID` can be one already released, so the check decides.
    const lockOnScreen = flowStep.value === Step.Buy;
    flowStep.value = Step.Search;
    if (lockOnScreen) showModal.value = true;
    else if (walletAddress.value) void recheckLocks();
  });

  onMounted(() => {
    if (walletAddress.value) void recheckLocks();
  });
}
</script>

<template>
  <div>
    <AccountLayout
      :selling="false"
      :title="hero.title"
      :subtitle="hero.subtitle"
    >
      <template #banner>
        <CustomAlert
          v-if="showLockRecoveryAlert"
          :type="'lockPending'"
          @close-alert="showLockRecoveryAlert = false"
        />
        <CustomAlert
          v-if="flowStep == Step.Search && showModal"
          :type="'redirect'"
          :detail="openPurchase"
          @close-alert="showModal = false"
          @go-to-lock="resumeLock"
        />
        <CustomAlert
          v-if="flowStep == Step.Buy && !waitingLock && showPixWarning"
          :type="'pixWarning'"
          @close-alert="showPixWarning = false"
        />
        <CustomAlert v-if="loadingRelease" :type="'releasing'" />
        <CustomAlert
          v-if="
            flowStep == Step.List &&
            showBuyAlert &&
            !loadingLock &&
            !loadingRelease
          "
          :type="'buy'"
          @close-alert="showBuyAlert = false"
        />
      </template>
      <SearchComponent
        v-if="flowStep == Step.Search"
        :refusal="searchRefusal"
        :locks-check="locksCheck"
        @token-buy="confirmBuyClick"
        @retry-locks="recheckLocks"
      >
        <OfferTabs />
        <template #footer><ActivityTab /></template>
      </SearchComponent>
      <template v-if="flowStep == Step.Buy">
        <QrCodeComponent
          v-if="!waitingLock && lockNetwork"
          :key="`${lockNetwork.id}:${lockID}`"
          :lockID="lockID"
          :network="lockNetwork"
          embedded
          @pix-validated="releaseTransaction"
          @back="flowStep = Step.Search"
        />
        <LoadingComponent
          v-else
          embedded
          :title="loadingTitle"
          :message="'A transação está sendo enviada para a rede'"
        />
      </template>
      <template v-if="flowStep == Step.List">
        <BuyConfirmedComponent
          v-if="!loadingRelease"
          :tokenAmount="tokenAmount"
          :new-limit="newLimit"
          :swap="swapResult"
          embedded
          @swap-live="swapLive = $event"
          @make-another-transaction="flowStep = Step.Search"
        />
        <LoadingComponent
          v-else
          embedded
          :title="loadingTitle"
          :message="
            releaseNotice ??
            'A transação está sendo enviada para a rede. Em breve os tokens serão depositados em sua carteira.'
          "
        />
      </template>
    </AccountLayout>
  </div>
</template>
