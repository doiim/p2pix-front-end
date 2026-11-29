<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { refAutoReset, useNow } from '@vueuse/core';
import CustomAlert from '@/components/ui/CustomAlert.vue';
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import {
  countdownText,
  EXPIRED_TEXT,
  URGENT_SECONDS,
} from '@/utils/lockExpiry';
import { reservationLabel } from '@/utils/reservation';
import CustomButton from '@/components/ui/CustomButton.vue';
import SpinnerComponent from '@/components/ui/SpinnerComponent.vue';
import {
  chargeRefusal,
  clearSolicitation,
  nextFailedReads,
  NO_FAILED_READS,
  type Offer,
} from '@/utils/bbPay';
import { p2pixOn } from '@/blockchain/events';
import type { NetworkConfig } from '@/model/NetworkEnum';
import type { PixProof } from '@/utils/pixProof';
import { useUser } from '@/composables/useUser';
import {
  useLockClockQuery,
  useLockQuery,
  useParticipantIdQuery,
  useWalletAddress,
} from '@/queries/wallet';
import { useLockSolicitationQuery, usePixProofQuery } from '@/queries/bbPay';
import QRCode from 'qrcode';

// Props
interface Props {
  lockID: string;
  /** The chain the lock was found on. */
  network: NetworkConfig;
  /** Rendered inside the offer column: the layout already shows the hero. */
  embedded?: boolean;
}

const props = defineProps<Props>();

const user = useUser();
const walletAddress = useWalletAddress();

const qrCodeSvg = ref<string>('');
const submitting = ref<boolean>(false);
const copyFeedback = refAutoReset(false, 2000);

// A lock is the pair (chain, id) the parent found together, fixed for the life
// of this instance: the parent keys the component by both, and a later prop or
// wallet-network change is not followed. Lock ids repeat across chains, so a
// read of this id on any other chain fetches another lock, and its Pix charge
// would be posted (and saved in localStorage for good) for the wrong lock.
const lockNetwork = shallowRef(props.network);
const lockID = shallowRef(props.lockID);

// The lock feeds the PIX target, which feeds the solicitation; each stage is
// its own cache entry, so re-entering this screen reuses what already resolved.
const lockQuery = useLockQuery(lockNetwork, lockID);
const sellerAddress = computed(() => lockQuery.data.value?.sellerAddress);
const tokenAddress = computed(() => lockQuery.data.value?.tokenAddress);
const participantQuery = useParticipantIdQuery(
  lockNetwork,
  sellerAddress,
  tokenAddress,
);
// Re-evaluated on every wallet and network event: the charge of one account
// never stays on screen for the next.
const refusal = computed(() => {
  const lock = lockQuery.data.value;
  return lock
    ? chargeRefusal(
        { buyerAddress: lock.buyerAddress, chainId: lockNetwork.value.id },
        { address: walletAddress.value, chainId: user.network.value.id },
      )
    : null;
});
const offer = computed<Offer | null>(() => {
  const lock = lockQuery.data.value;
  const participantId = participantQuery.data.value;
  if (!lock || refusal.value || !participantId) return null;
  return {
    amount: lock.amount,
    sellerId: participantId,
    lockID: BigInt(lockID.value),
    chainId: lockNetwork.value.id,
  };
});
// Why there is nothing to pay here; `null` data is a lock already released,
// unlocked or never created.
const blockedText = computed(() => {
  if (lockQuery.data.value === null)
    return 'Esta reserva já foi concluída ou não existe nesta rede.';
  if (refusal.value === 'not-connected')
    return 'Conecte a carteira que fez esta reserva para ver a cobrança Pix.';
  if (refusal.value === 'not-buyer')
    return 'Esta reserva é de outra carteira. Não pague por ela: os tokens iriam para a outra carteira.';
  if (refusal.value === 'other-network')
    return `Esta reserva está na rede ${lockNetwork.value.name}. Volte para ela para ver a cobrança Pix.`;
  return null;
});

// Remaining time as the contract counts it, read from the chain every minute
// and ticked down locally in between. No reading, no countdown.
const clockQuery = useLockClockQuery(
  lockNetwork,
  lockID,
  computed(() => lockQuery.data.value?.expirationBlock),
);
const now = useNow({ interval: 1000 });
const secondsLeft = computed(() => {
  const read = clockQuery.data.value;
  if (read === null || read === undefined) return null;
  const elapsed = (now.value.getTime() - clockQuery.dataUpdatedAt.value) / 1000;
  return Math.max(0, read - elapsed);
});
const expired = computed(() => secondsLeft.value === 0);
// No charge for an expired reservation. While the expiry is being read there
// is none either; only a clock that cannot be known (unknown chain, failed
// read) leaves the charge unblocked.
const expiryUnknown = computed(
  () => clockQuery.data.value === null || clockQuery.isError.value,
);
const mayCharge = computed(
  () => !expired.value && (secondsLeft.value !== null || expiryUnknown.value),
);
const solicitationQuery = useLockSolicitationQuery(
  offer,
  lockNetwork,
  mayCharge,
);
// The step the buyer is on; an unreachable bank keeps the step already reached.
const reached = ref(0);
const limit = computed(
  () => solicitationQuery.data.value?.timestampLimiteSolicitacao,
);
// The limit is read on this device's clock, so passing it only hides the QR:
// the proof polling goes on and no new charge is offered until the prover
// itself says the charge expired. A payment that landed at the limit is still
// proven, and a second charge never exists beside a payable one. A paid charge
// (reached > 0: proving/ready) is never hidden.
const limitPassed = computed(
  () =>
    limit.value !== undefined &&
    now.value.getTime() >= limit.value.getTime() &&
    reached.value === 0,
);
const numeroSolicitacao = computed(
  () => solicitationQuery.data.value?.numeroSolicitacao ?? null,
);
const proofQuery = usePixProofQuery(
  numeroSolicitacao,
  computed(() => !expired.value),
);
const releaseStatus = computed(() => proofQuery.data.value);
// A charge the buyer may replace: the prover said it expired (410), or it came
// without the code to pay it. A plain 402, a timeout or the local clock never
// offer that, since an older prover would create a second charge beside a
// payable one. The reservation's own expiry wins.
const replaceText = computed(() => {
  if (expired.value) return null;
  if (releaseStatus.value?.status === 'expired')
    return 'Esta cobrança Pix expirou. Não pague este QR.';
  const charge = solicitationQuery.data.value;
  return charge && !charge.textoQrCode
    ? 'A cobrança Pix foi criada sem o código de pagamento.'
    : null;
});
const limitText = computed(() =>
  limit.value?.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  }),
);
const proof = computed(() =>
  releaseStatus.value?.status === 'ready' ? releaseStatus.value.proof : null,
);
const urgent = computed(
  () => secondsLeft.value !== null && secondsLeft.value <= URGENT_SECONDS,
);

const STEPS = [
  'Aguardando Pix',
  'Pagamento recebido, gerando a prova',
  'Enviar para a rede',
  'Concluído',
];
watch(
  [
    () => solicitationQuery.data.value?.numeroSolicitacao,
    () => releaseStatus.value?.status,
  ],
  ([numero, status], [previous]) => {
    // Another charge, or none (the wallet changed), starts the steps over.
    if (numero !== previous) reached.value = 0;
    if (status === 'waiting') reached.value = 0;
    if (status === 'proving') reached.value = 1;
    if (status === 'ready') reached.value = 2;
  },
  { immediate: true },
);
const proving = computed(() => reached.value === 1);
// Reads the poll could not use (the prover's 502, or an error the query
// already retried once) against the ones it could. Counted per settled read,
// since `isError` clears while a query that never read fine refetches; a read
// settled before this screen opened, or seen again when its charge comes back
// after a wallet change, is not a new one. Another charge starts over.
const failedReads = shallowRef(NO_FAILED_READS);
let lastRead = Date.now();
watch(
  [numeroSolicitacao, proofQuery.dataUpdatedAt, proofQuery.errorUpdatedAt],
  ([charge, dataAt, errorAt], [previous]) => {
    if (charge !== previous) failedReads.value = NO_FAILED_READS;
    const readAt = Math.max(dataAt, errorAt);
    if (readAt <= lastRead) return;
    lastRead = readAt;
    failedReads.value = nextFailedReads(
      failedReads.value,
      errorAt > dataAt ? undefined : releaseStatus.value?.status,
    );
  },
);
// A poll attempted offline is paused, not failed: the notice shows for as long
// as it waits. An expired reservation is no longer polled. With a proof in hand
// the poll has stopped, and a failed re-read at submit has its own toast.
const paymentUnreadable = computed(
  () =>
    (proofQuery.isPaused.value || failedReads.value.notice) &&
    !proof.value &&
    !expired.value,
);
// While the proof is made or the release is sent, leaving loses the outcome from view.
useLeaveGuard(computed(() => proving.value || submitting.value));

const reservation = computed(() => {
  const lock = lockQuery.data.value;
  return lock
    ? reservationLabel(lockNetwork.value, {
        lockID: lockID.value,
        amount: lock.amount,
        token: lock.tokenAddress,
      })
    : null;
});

// Emits
const emit = defineEmits<{ pixValidated: [proof: PixProof]; back: [] }>();

// The polled proof can be older than the contract's freshness window
// (`proofMaxAgeMs`), which makes `release` revert ProofExpired. Re-read it at
// submit time and emit only that; a `null` answer resumes the polling.
const submitProof = async () => {
  if (submitting.value) return;
  submitting.value = true;
  try {
    const { data, error } = await proofQuery.refetch();
    if (error) {
      console.error('Error refreshing proof:', error);
      // Nothing was sent to the network: the read that failed is the prover's.
      user.showToast(
        'error',
        'Não foi possível consultar a prova do pagamento. Tente de novo.',
      );
    } else if (data?.status === 'ready') emit('pixValidated', data.proof);
  } finally {
    submitting.value = false;
  }
};

const regenerate = () => {
  if (!offer.value) return;
  clearSolicitation(
    offer.value.chainId,
    p2pixOn(lockNetwork.value).address,
    offer.value.lockID,
  );
  void solicitationQuery.refetch();
};

// Only the charge the query holds now is ever on screen: without one (wallet
// changed, charge being replaced) the code and its QR are gone at once.
const qrCode = computed(() => solicitationQuery.data.value?.textoQrCode ?? '');

const copyToClipboard = async () => {
  if (!qrCode.value) return;
  await navigator.clipboard.writeText(qrCode.value);
  copyFeedback.value = true;
};

// `immediate` matters: a remount for a lock already charged gets the cached
// charge during setup, so a plain watcher would never render its QR code.
watch(
  qrCode,
  async (text) => {
    qrCodeSvg.value = '';
    if (!text) return;
    const svg = await QRCode.toString(text, {
      type: 'svg',
      width: 192, // 48 * 4 for better quality
      margin: 2,
      color: {
        dark: '#000000',
        light: '#FFFFFF',
      },
    });
    if (qrCode.value === text) qrCodeSvg.value = svg;
  },
  { immediate: true },
);

watch(solicitationQuery.error, (error) => {
  if (error) console.error('Error creating solicitation:', error);
});

// The charge is never retried on its own (a retried POST /request is a second charge),
// so a failed read waits for the buyer to ask again instead of spinning forever.
const loadFailed = computed(() =>
  [lockQuery, participantQuery, solicitationQuery].some((q) => q.isError.value),
);
const retryLoad = () =>
  [lockQuery, participantQuery, solicitationQuery]
    .filter((q) => q.isError.value)
    .forEach((q) => void q.refetch());
</script>

<template>
  <div :class="props.embedded ? 'flex flex-col items-center w-full' : 'page'">
    <div v-if="!props.embedded" class="text-container">
      <span
        class="text font-extrabold lg:text-2xl text-xl sm:max-w-[30rem] max-w-[24rem]"
      >
        Utilize o QR Code ou copie o código para realizar o Pix
      </span>
      <span class="text font-medium lg:text-md text-sm max-w-[28rem]">
        Após realizar o Pix no banco de sua preferência, clique no botão abaixo
        para liberação dos tokens.
      </span>
    </div>
    <div class="main-container max-w-md text-black">
      <CustomAlert v-if="proving" type="proving" />
      <div
        class="flex-col items-center justify-center flex w-full bg-white sm:p-8 p-4 rounded-lg break-normal"
      >
        <p v-if="reservation" class="text-center text-sm font-semibold mb-2">
          {{ reservation }}
        </p>
        <p
          v-if="secondsLeft !== null && !blockedText"
          role="timer"
          class="text-center text-sm mb-3"
          :class="
            expired
              ? 'font-extrabold text-red-700'
              : urgent
                ? 'font-bold text-red-700 bg-red-50 rounded px-2 py-1'
                : 'font-medium'
          "
        >
          {{ expired ? EXPIRED_TEXT : countdownText(secondsLeft) }}
        </p>
        <ol
          v-if="!blockedText"
          class="flex flex-col gap-1 w-full mb-3 text-sm"
          aria-label="Etapas"
        >
          <li
            v-for="(label, index) in STEPS"
            :key="label"
            :aria-current="index === reached ? 'step' : undefined"
            :class="
              index === reached
                ? 'font-bold'
                : index < reached
                  ? 'text-emerald-700'
                  : 'text-gray-500'
            "
          >
            {{ index < reached ? '✓' : `${index + 1}.` }} {{ label }}
          </li>
        </ol>
        <p
          v-if="paymentUnreadable"
          role="status"
          class="text-center text-sm mb-2"
        >
          Não foi possível consultar o pagamento agora; tentando de novo.
        </p>
        <p
          v-if="blockedText"
          role="alert"
          class="text-center text-sm font-bold text-red-700"
        >
          {{ blockedText }}
        </p>
        <div
          v-else-if="replaceText"
          role="alert"
          class="flex flex-col items-center gap-3 text-center"
        >
          <span class="text-sm font-bold text-red-700">
            {{ replaceText }}
          </span>
          <SpinnerComponent
            v-if="solicitationQuery.isFetching.value"
            width="8"
            height="8"
          ></SpinnerComponent>
          <button
            v-else
            type="button"
            class="text-sm font-semibold underline"
            @click="regenerate"
          >
            Gerar nova cobrança
          </button>
        </div>
        <p
          v-else-if="limitPassed"
          role="alert"
          class="text-center text-sm font-bold text-red-700"
        >
          O prazo desta cobrança passou. Não pague este QR; aguardando a
          confirmação do banco.
        </p>
        <template v-else-if="!expired">
          <p v-if="limitText" class="text-center text-xs mb-2">
            Cobrança válida até {{ limitText }}
          </p>
          <div
            v-if="qrCodeSvg"
            v-html="qrCodeSvg"
            class="w-48 h-48 flex items-center justify-center"
          ></div>
          <div
            v-else-if="loadFailed"
            role="alert"
            class="w-48 h-48 flex flex-col items-center justify-center gap-3 text-center"
          >
            <span class="text-sm font-medium">
              Não foi possível gerar a cobrança Pix.
            </span>
            <button
              type="button"
              class="text-sm font-semibold underline"
              @click="retryLoad"
            >
              Tentar de novo
            </button>
          </div>
          <div
            v-else
            class="w-48 h-48 flex items-center justify-center rounded-lg"
          >
            <SpinnerComponent width="8" height="8"></SpinnerComponent>
          </div>
          <span class="text-center font-bold">Código Pix</span>
          <div class="break-words w-4/5">
            <span class="text-center text-xs">
              {{ qrCode }}
            </span>
          </div>
          <div class="flex flex-col items-center gap-1">
            <img
              alt="Copiar código Pix"
              src="@/assets/copyPix.svg?url"
              width="16"
              height="16"
              class="pt-2 cursor-pointer hover:opacity-70 transition-opacity"
              @click="copyToClipboard"
            />
            <transition name="fade">
              <span
                v-if="copyFeedback"
                class="text-xs text-emerald-500 font-semibold"
              >
                Código copiado!
              </span>
            </transition>
          </div>
        </template>
      </div>
      <CustomButton
        v-if="expired || blockedText"
        text="Voltar para o início"
        @button-clicked="emit('back')"
      />
      <CustomButton
        v-else
        :is-disabled="!proof || submitting"
        :text="
          proof && !submitting ? 'Enviar para a rede' : 'Validando pagamento...'
        "
        @button-clicked="submitProof"
      />
    </div>
  </div>
</template>

<style scoped>
@reference "tailwindcss";
.page {
  @apply flex flex-col items-center justify-center w-full mt-16;
}

::placeholder {
  /* Most modern browsers support this now. */
  color: #9ca3af;
}

h4 {
  color: #080808;
  font-size: 14px;
}

h2 {
  color: #080808;
}

.form-input {
  @apply rounded-lg border border-gray-200 p-2 text-black;
}

.form-label {
  @apply font-semibold tracking-wide text-emerald-50;
}

.custom-divide {
  width: 100%;
  border-bottom: 1px solid #d1d5db;
}
.bottom-position {
  top: -20px;
  right: 50%;
  transform: translateX(50%);
}

.text-container {
  @apply flex flex-col items-center justify-center gap-4;
}

.text {
  @apply text-white text-center;
}

.blur-container {
  @apply flex flex-col justify-center items-center px-8 py-6 gap-2 rounded-lg shadow-md shadow-gray-600 backdrop-blur-md mt-6 max-w-screen-sm;
}

input[type='number'] {
  appearance: textfield;
  -moz-appearance: textfield;
}

input[type='number']::-webkit-inner-spin-button,
input[type='number']::-webkit-outer-spin-button {
  -webkit-appearance: none;
}

/* Fade transition for copy feedback */
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.3s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
