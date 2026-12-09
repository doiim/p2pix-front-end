<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { onClickOutside } from '@vueuse/core';
import { isHex, parseEther, zeroHash } from 'viem';
import { useRouter } from 'vue-router';
import { readAllowlistRoot } from '@/blockchain/allowlist';
import InfoIcon from '@/assets/infoCircle.svg';
import PencilIcon from '@/assets/pencil.svg';
import { useUser } from '@/composables/useUser';
import { useSellerApprovalQuery, useWalletAddress } from '@/queries/wallet';
import { needsApproval } from '@/blockchain/sellerMethods';
import CustomButton from '@/components/ui/CustomButton.vue';
import ToggleSwitch from '@/components/ui/ToggleSwitch.vue';
import TokenSelector from '@/components/Swap/TokenSelector.vue';
import SwapFailureBanner from '@/components/Swap/SwapFailureBanner.vue';
import { postProcessKey } from '@/utils/pixKeyFormat';
import { floorCents, formatBrlFixed } from '@/utils/reputation';
import { formatTokenAmount } from '@/utils/formatTokenAmount';
import { useConnectModal } from '@/wallet/useConnectModal';
import { findSwapToken } from '@/model/BuyToken';
import { IMPACT_WARN_BPS, quoteBrzCost } from '@/blockchain/swap';
import { useSwapQuote } from '@/composables/useSwapQuote';
import { useCardToken } from '@/composables/useCardToken';

// Import the bank list
import bankList from '@/utils/files/isbpList.json';
import type { Participant } from '@/utils/bbPay';

// Define Bank interface
interface Bank {
  COMPE: string;
  ISPB: string;
  longName: string;
}

// html references
const bankFieldRef = ref<HTMLElement | null>(null);
const formRef = ref<HTMLFormElement | null>(null);

// Reactive state
const user = useUser();
const walletAddress = useWalletAddress();

// `type="number"`: the v-model stores a number once the seller types.
const offer = ref<string | number>('');
const identification = ref<string>('');
const account = ref<string>('');
const branch = ref<string>('');
const accountType = ref<string>('');
const savingsVariation = ref<string>('');
const errors = ref<{ [key: string]: string }>({});

// Pay with: the configured token deposits as is; a swap token first buys it on CoW.
const payToken = useCardToken(computed(() => String(offer.value) !== ''));
const swapToken = computed(() =>
  findSwapToken(user.network.value, payToken.value),
);
// "Aprovar tokens" only when this click sends an approve: a regular wallet
// short of allowance. A smart account batches it into the deposit, and the
// swap path approves the configured token only after its order fills. Until the allowance
// is read the click's first step is unknown, so the button waits for it.
const approval = useSellerApprovalQuery();
const submitText = computed(() => {
  const amount = String(offer.value);
  if (swapToken.value) return 'Enviar para a rede';
  if (!approval.data.value) return 'Verificando…';
  // An amount `parseEther` cannot read (empty, `1e-7`) is refused by the form.
  return /^\d+(\.\d+)?$/.test(amount) &&
    needsApproval(approval.data.value, parseEther(amount))
    ? 'Aprovar tokens'
    : 'Enviar para a rede';
});
const cost = useSwapQuote<{
  cost: bigint;
  decimals: number;
  impactBps: number;
}>();
// `parseEther` reads plain decimals only: a `type=number` field stores a tiny
// amount such as 1e-7 as an exponent, which it cannot read. Refuse that here,
// before the debounce, instead of throwing inside the quote.
const offerWei = (): bigint | null => {
  const amount = String(offer.value);
  if (!/^\d+(\.\d+)?$/.test(amount) || !Number.isFinite(Number(amount)))
    return null;
  try {
    const wei = parseEther(amount);
    return wei > 0n ? wei : null;
  } catch {
    return null;
  }
};
let quoteTimer: ReturnType<typeof setTimeout> | undefined;
const refreshCost = (): void => {
  clearTimeout(quoteTimer);
  // A quote for the previous input must never land while the new one waits
  // for the debounce, nor sit beside it as this input's ceiling.
  void cost.run(null);
  const token = swapToken.value;
  const wei = token ? offerWei() : null;
  cost.quoting.value = wei !== null;
  if (!token || wei === null) {
    // The form refuses this amount; the quote's error state says why for the
    // exponent case, which otherwise looks like a value that never quotes.
    if (token && Number(offer.value) > 0 && Number(offer.value) < 1)
      cost.reason.value = 'tooSmall';
    return;
  }
  quoteTimer = setTimeout(() => {
    void cost.run(() => quoteBrzCost(token.symbol, wei));
  }, 500);
};
watch([offer, payToken, () => user.network.value.id], refreshCost);

// Trusted buyers: read-only summary of the on-chain allowlist root.
const router = useRouter();
const allowlistRoot = ref<string | null>(null);
watch(
  [walletAddress, () => user.network.value.id],
  async ([seller]) => {
    allowlistRoot.value = null;
    if (!seller) return;
    const root = await readAllowlistRoot(seller).catch(() => null);
    // Ignore a result that arrives after the seller or network changed.
    if (seller === walletAddress.value && isHex(root)) {
      allowlistRoot.value = root;
    }
  },
  { immediate: true },
);
const allowlistActive = computed(
  () => allowlistRoot.value !== null && allowlistRoot.value !== zeroHash,
);
const allowlistHelp = computed(() =>
  allowlistActive.value
    ? 'Compram sem o limite de reputação. A lista vale para todas as suas ofertas nesta rede.'
    : 'Libere quem você conhece para comprar das suas ofertas sem o limite de reputação.',
);
const editAllowlist = (): void => void router.push('/allowlist');

// Bank selection
const bankSearchQuery = ref<string>('');
const showBankList = ref<boolean>(false);
const selectedBank = ref<Bank | null>(null);
const activeBankIndex = ref<number>(0);

// Case- and accent-insensitive, so "amazonia" finds "Amazônia"
const normalize = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const filteredBanks = computed<Bank[]>(() => {
  const query = normalize(bankSearchQuery.value.trim());
  if (!query) return [];
  return bankList
    .filter(
      (bank) =>
        normalize(bank.longName).includes(query) ||
        bank.COMPE.startsWith(query) ||
        bank.ISPB.startsWith(query),
    )
    .slice(0, 6);
});

const bankListOpen = computed(
  () => showBankList.value && bankSearchQuery.value.trim() !== '',
);

const handleBankInput = (): void => {
  // Editing the name drops the bank picked before, so a stale ISPB is never sent
  selectedBank.value = null;
  activeBankIndex.value = 0;
  showBankList.value = true;
};

const handleBankSelect = (bank: Bank) => {
  selectedBank.value = bank;
  bankSearchQuery.value = bank.longName;
  showBankList.value = false;
  delete errors.value.bank;
};

const moveActiveBank = (step: number): void => {
  const count = filteredBanks.value.length;
  if (!count) return;
  showBankList.value = true;
  activeBankIndex.value = (activeBankIndex.value + step + count) % count;
};

const bankKeyActions: Record<string, () => void> = {
  ArrowDown: () => moveActiveBank(1),
  ArrowUp: () => moveActiveBank(-1),
  Enter: () => {
    const bank = filteredBanks.value[activeBankIndex.value];
    if (bank) handleBankSelect(bank);
  },
  Escape: () => (showBankList.value = false),
};

const handleBankKeydown = (e: KeyboardEvent): void => {
  const action = bankKeyActions[e.key];
  if (!action || !bankListOpen.value) return;
  e.preventDefault();
  action();
};

onClickOutside(bankFieldRef, () => {
  showBankList.value = false;
});

// Emits
const emit = defineEmits(['approveTokens']);

const { open: connectAccount } = useConnectModal();

// Rounded up to 4 places: the figure on screen is never below what the order may spend.
const costText = computed(() => {
  const quoted = cost.result.value;
  if (!quoted) return null;
  const step = 10n ** BigInt(Math.max(quoted.decimals - 4, 0));
  return formatTokenAmount(
    ((quoted.cost + step - 1n) / step) * step,
    quoted.decimals,
  );
});

const handleSubmit = (e: Event): void => {
  e.preventDefault();

  if (!selectedBank.value) {
    errors.value.bank = 'Selecione o banco na lista';
    return;
  }
  // The order may spend at most the cost on screen: without that quote there
  // is no ceiling to hold it to.
  if (swapToken.value && !cost.result.value) {
    user.showToast(
      'error',
      `Aguarde a cotação do custo em ${payToken.value} para enviar a oferta.`,
    );
    return;
  }

  const processedIdentification = postProcessKey(identification.value);

  const data: Participant = {
    offer: String(offer.value),
    chainID: user.network.value.id,
    identification: processedIdentification,
    bankIspb: selectedBank.value.ISPB,
    accountType: accountType.value,
    account: account.value,
    branch: branch.value,
    savingsVariation: savingsVariation.value || '',
  };

  emit('approveTokens', data, swapToken.value?.symbol, cost.result.value?.cost);
};
</script>

<template>
  <form ref="formRef" @submit="handleSubmit" class="main-container">
    <slot />
    <SwapFailureBanner
      v-if="swapToken && cost.reason.value"
      :reason="cost.reason.value"
      :token="payToken"
    />
    <!-- Offer input -->
    <div class="flex flex-col w-full bg-white sm:px-10 px-6 py-5 rounded-lg">
      <div class="flex justify-between items-center gap-4">
        <input
          type="number"
          v-model="offer"
          class="border-none outline-none text-lg text-gray-900 sm:w-fit w-3/4 flex-grow"
          :class="{
            '!font-medium': offer !== undefined && offer !== '',
            'text-xl': offer !== undefined && offer !== '',
          }"
          min="0.01"
          max="999999999.99"
          pattern="\d+(\.\d{0,2})?"
          placeholder="0"
          step=".01"
          required
        />
        <TokenSelector v-model="payToken" />
      </div>
      <div class="custom-divide py-2 mb-2"></div>
      <p class="text-gray-500 font-normal text-sm">
        ~ R$ {{ formatBrlFixed(floorCents(Number(offer))) }}
      </p>
      <p v-if="swapToken && costText" class="text-gray-900 font-normal text-sm">
        Custo máximo: {{ costText }} {{ payToken }}
      </p>
      <p
        v-else-if="swapToken && cost.quoting.value"
        class="text-gray-500 font-normal text-sm"
      >
        Cotando o custo em {{ payToken }}…
      </p>
    </div>
    <div
      v-if="
        swapToken &&
        cost.result.value &&
        cost.result.value.impactBps > IMPACT_WARN_BPS
      "
      class="flex flex-col w-full bg-white sm:px-10 px-6 py-4 rounded-lg gap-1 text-sm text-center"
    >
      <span class="text-amber-600"
        >Impacto de preço de
        {{ (cost.result.value.impactBps / 100).toFixed(1) }}% pela liquidez
        disponível agora.</span
      >
    </div>
    <!-- CPF or CNPJ input -->
    <div class="flex flex-col w-full bg-white sm:px-10 px-6 py-4 rounded-lg">
      <input
        type="text"
        v-model="identification"
        maxlength="14"
        :pattern="'^\\d{11}$|^\\d{14}$'"
        class="border-none outline-none text-sm text-gray-900 w-full"
        :class="{ 'text-xl font-medium': identification }"
        placeholder="CPF ou CNPJ (somente números)"
        required
      />
    </div>
    <!-- Bank selection -->
    <div
      ref="bankFieldRef"
      class="relative flex flex-col w-full bg-white sm:px-10 px-6 py-4 rounded-lg"
    >
      <input
        type="text"
        v-model="bankSearchQuery"
        role="combobox"
        aria-autocomplete="list"
        aria-controls="bank-options"
        :aria-expanded="bankListOpen"
        :aria-activedescendant="
          bankListOpen && filteredBanks.length
            ? `bank-option-${activeBankIndex}`
            : undefined
        "
        :aria-invalid="!!errors.bank"
        autocomplete="off"
        class="border-none outline-none text-sm text-gray-900 w-full"
        :class="{ 'text-xl font-medium': bankSearchQuery }"
        placeholder="Buscar banco"
        @focus="showBankList = true"
        @input="handleBankInput"
        @keydown="handleBankKeydown"
        required
      />
      <span v-if="errors.bank" class="text-red-500 text-sm mt-2">{{
        errors.bank
      }}</span>
      <transition name="dropdown">
        <ul
          v-if="bankListOpen"
          id="bank-options"
          role="listbox"
          class="absolute top-full inset-x-0 mt-2 z-50 max-h-72 overflow-y-auto bg-white rounded-xl border border-gray-300 shadow-md py-1"
        >
          <li
            v-for="(bank, index) in filteredBanks"
            :id="`bank-option-${index}`"
            :key="bank.ISPB"
            role="option"
            :aria-selected="index === activeBankIndex"
            class="flex items-center gap-3 sm:px-10 px-6 py-3 cursor-pointer transition-colors"
            :class="{ 'bg-gray-100': index === activeBankIndex }"
            @mouseenter="activeBankIndex = index"
            @click="handleBankSelect(bank)"
          >
            <span
              class="shrink-0 w-11 text-center rounded-md border border-gray-300 py-0.5 text-xs font-semibold text-gray-500 tabular-nums"
              >{{ bank.COMPE }}</span
            >
            <span class="flex flex-col">
              <span class="text-sm font-medium text-gray-900 leading-snug">{{
                bank.longName
              }}</span>
              <span class="text-xs text-gray-500 tabular-nums"
                >ISPB {{ bank.ISPB }}</span
              >
            </span>
          </li>
          <li
            v-if="!filteredBanks.length"
            class="sm:px-10 px-6 py-3 text-sm text-gray-500"
          >
            Nenhum banco encontrado
          </li>
        </ul>
      </transition>
    </div>
    <!-- Account and Branch inputs -->
    <div class="flex flex-col w-full bg-white sm:px-10 px-6 py-4 rounded-lg">
      <div class="flex gap-4">
        <div class="flex-1">
          <input
            type="text"
            v-model="account"
            class="border-none outline-none text-sm text-gray-900 w-full"
            :class="{ 'text-xl font-medium': account }"
            placeholder="Número da conta"
            required
          />
        </div>
        <div class="flex-1">
          <input
            type="text"
            v-model="branch"
            class="border-none outline-none text-sm text-gray-900 w-full"
            :class="{ 'text-xl font-medium': branch }"
            placeholder="Agência"
            required
          />
        </div>
      </div>
    </div>
    <!-- Account Type Selection -->
    <div class="flex flex-col w-full bg-white sm:px-10 px-6 py-4 rounded-lg">
      <div class="flex gap-4">
        <div class="flex-1">
          <select
            v-model="accountType"
            class="border-none outline-none text-sm text-gray-900 w-full"
            required
          >
            <option value="" disabled selected>Tipo de conta</option>
            <option value="1">Conta Corrente</option>
            <option value="2">Conta Poupança</option>
            <option value="3">Conta Salário</option>
            <option value="4">Conta Pré-Paga</option>
          </select>
        </div>
      </div>
    </div>
    <!-- Savings Account Variation -->
    <Transition name="resize">
      <input
        v-if="accountType === '2'"
        type="text"
        v-model="savingsVariation"
        class="border-none outline-none text-sm text-gray-900 w-full bg-white sm:px-10 px-6 py-4 rounded-lg"
        :class="{ 'text-xl font-medium': savingsVariation }"
        placeholder="Variação da poupança"
        required
      />
    </Transition>
    <!-- Trusted buyers -->
    <div
      v-if="walletAddress && allowlistActive"
      class="flex items-center justify-between gap-3 w-full bg-white sm:px-10 px-6 py-3 rounded-lg"
    >
      <div class="flex flex-col items-start min-w-0">
        <span class="inline-flex items-center gap-1">
          <span
            id="allowlist-title"
            class="text-base font-semibold text-gray-900"
            >Compradores confiáveis</span
          >
          <span
            class="inline-flex text-gray-500"
            :title="allowlistHelp"
            aria-label="Sobre compradores confiáveis"
            role="img"
          >
            <InfoIcon aria-hidden="true" />
          </span>
        </span>
        <button
          type="button"
          class="inline-flex items-center gap-1.5 py-1 text-sm font-semibold text-gray-900 cursor-pointer"
          aria-label="Editar lista de compradores confiáveis"
          @click="editAllowlist"
        >
          <PencilIcon aria-hidden="true" />
          Editar
        </button>
      </div>
      <ToggleSwitch
        :checked="allowlistActive"
        aria-labelledby="allowlist-title"
        :title="allowlistHelp"
        @click="editAllowlist"
      />
    </div>
    <p
      v-if="!swapToken && approval.isError.value && !approval.isFetching.value"
      role="alert"
      class="flex flex-wrap items-center gap-2 w-full px-4 py-3 rounded-lg bg-white text-gray-900 text-sm"
    >
      Não foi possível verificar a aprovação do token.
      <button
        type="button"
        class="font-semibold underline cursor-pointer"
        @click="approval.refetch()"
      >
        Tentar de novo
      </button>
    </p>
    <!-- Action buttons -->
    <CustomButton
      v-if="walletAddress"
      type="submit"
      :text="submitText"
      :isDisabled="
        swapToken
          ? cost.quoting.value || !cost.result.value
          : !approval.data.value
      "
    />
    <CustomButton
      v-else
      text="Conectar carteira"
      @buttonClicked="connectAccount()"
    />
    <slot name="footer" />
  </form>
</template>

<style scoped>
@reference "tailwindcss";
.custom-divide {
  width: 100%;
  border-bottom: 1px solid #d1d5db;
}
.bottom-position {
  top: -20px;
  right: 50%;
  transform: translateX(50%);
}

input[type='number'] {
  -moz-appearance: textfield;
  appearance: textfield;
}

input[type='number']::-webkit-inner-spin-button,
input[type='number']::-webkit-outer-spin-button {
  -webkit-appearance: none;
}

input {
  @apply text-sm;
}
</style>
