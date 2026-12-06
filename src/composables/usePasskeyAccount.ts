import { computed, ref } from 'vue';
import { useQuery } from '@tanstack/vue-query';
import {
  getTokenBalances,
  type TokenBalance,
} from '@doiim/passkeys/smart-account';
import {
  encodeFunctionData,
  erc20Abi,
  isAddressEqual,
  type Address,
  type Hex,
} from 'viem';

import { getAaOwnerKind, isAaAvailable } from '@/blockchain/aa/aaContext';
import type { AaOutflow } from '@/blockchain/aa/operations';
import { getSender, sendContractCalls } from '@/blockchain/send';
import {
  discoverBalances,
  watchedTokens,
  type DiscoveredBalances,
} from '@/blockchain/balanceDiscovery';
import type { AaCall } from '@/blockchain/aa/types';
import { getCurrentAccount, getPublicClient } from '@/blockchain/provider';
import { appendHistory } from '@/composables/account/userOpHistory';
import { useUser } from '@/composables/useUser';
import { UserFacingError, walletErrorMessage } from '@/utils/walletPrompts';
import { Networks } from '@/config/networks';
import { TokenEnum, type NetworkConfig } from '@/model/NetworkEnum';
import { queryKeyRoots } from '@/queries/keys';
import { useWalletAddress } from '@/queries/wallet';
import { getNetworkImage, getTokenImage } from '@/utils/imagesPath';
import { t } from '@/i18n';

export type SendParams = {
  /** Symbol of the ERC-20 to move (the configured token or a swap token); absent means the native coin. */
  token?: string;
  amount: bigint;
  to: Address;
};

export type SendResult = { userOpHash: Hex; txHash?: Hex };

type Balances = {
  owner: Address;
  network: NetworkConfig;
  result: { eth: bigint; tokens: TokenBalance[] };
};

/** The read entry for a token, matched by address rather than by list position. */
const balanceAt = (tokens: TokenBalance[], address: Address) => {
  const needle = address.toLowerCase();
  return tokens.find((token) => token.address.toLowerCase() === needle);
};

const findAddress = (network: NetworkConfig, symbol: string) =>
  watchedTokens(network).find((token) => token.symbol === symbol)?.address;

const addressOf = (network: NetworkConfig, symbol: string): Address => {
  const address = findAddress(network, symbol);
  if (!address) throw new Error(`Token desconhecido: ${symbol}`);
  return address;
};

const tokenTransfer = (
  token: Address,
  recipient: Address,
  amount: bigint,
): AaCall => ({
  to: token,
  value: 0n,
  data: encodeFunctionData({
    abi: erc20Abi,
    functionName: 'transfer',
    args: [recipient, amount],
  }),
});

/** `funds` carries the whole read: the sent token and the native coin differ. */
const assertSendFunds = (params: SendParams, funds: Balances): void => {
  const held =
    params.token === undefined
      ? funds.result.eth
      : (balanceAt(funds.result.tokens, addressOf(funds.network, params.token))
          ?.balance ?? 0n);
  if (held < params.amount) {
    throw new UserFacingError(
      params.token === undefined
        ? t('wallet.passkey.errNoFunds')
        : t('wallet.passkey.errNoTokenFunds', { token: params.token }),
    );
  }
};

// Module-level state: the account page and every screen inside it share one
// instance (same pattern as useUser). Balances live in the vue-query cache.
const busy = ref(false);
/** A send submitted (UserOperation or transaction) and waiting for its receipt. */
const sending = ref(false);
const error = ref<string | null>(null);
let discoveryToken = 0;
const discoveries = ref(0);
const discovering = computed(() => discoveries.value > 0);
// Every network, not just the selected one: funds left on another chain.
const discovered = ref<DiscoveredBalances | null>(null);

/** One send on whichever rail the connection has (see `sendContractCalls`), from the funds it was checked against. */
const sendCall = async (
  funds: Balances,
  call: AaCall,
  outflow?: AaOutflow,
): Promise<SendResult> => {
  const sender = await getSender();
  if (
    sender.chainId !== funds.network.id ||
    !isAddressEqual(sender.address, funds.owner)
  ) {
    throw new UserFacingError(t('wallet.passkey.errAccountChanged'));
  }
  const result = await sendContractCalls(sender, [call], {
    outflow,
    onSent: () => (sending.value = true),
  });
  if (!result.success) {
    // The send reached the chain and failed there: the hash is how the user finds it.
    throw new UserFacingError(
      t('wallet.passkey.errNotConfirmed', { hash: result.hash }),
    );
  }
  // On the wallet rail there is no UserOperation: the transaction hash names the send.
  return { userOpHash: result.hash, txHash: result.receipt.transactionHash };
};

export function usePasskeyAccount() {
  const user = useUser();
  const walletAddress = useWalletAddress();

  // Every connected account has the panel: its own address, or its Kernel.
  const isReady = computed(() => Boolean(walletAddress.value));
  // Passkey and Magic sessions on a network with the smart-account rail.
  // Reading walletAddress keeps this reactive to connector switches.
  const isSmartAccount = computed(
    () =>
      Boolean(walletAddress.value) &&
      isAaAvailable(user.network.value) &&
      Boolean(getAaOwnerKind(getCurrentAccount().connector?.id)),
  );

  // `chainId` and `owner` are the query key's values: a read keyed on one
  // network or account never stores another one's balances under its key.
  const readBalances = async (
    chainId: number = user.network.value.id,
    owner: Address | null = walletAddress.value,
  ): Promise<Balances> => {
    const network = Networks.find((n) => n.id === chainId);
    if (!owner || !network) throw new Error('Carteira não conectada');
    const result = await getTokenBalances(
      getPublicClient(network.id),
      owner,
      watchedTokens(network).map((token) => token.address),
    );
    return { owner, network, result };
  };

  // The key carries the chain, so a read that resolves after a network switch
  // lands under the old key instead of overwriting the current one.
  const balancesQuery = useQuery({
    queryKey: computed(
      () =>
        [
          ...queryKeyRoots.passkeyBalances,
          user.network.value.id,
          walletAddress.value,
        ] as const,
    ),
    queryFn: async ({ queryKey: [, chainId, owner] }) => {
      const { result } = await readBalances(chainId, owner);
      return { eth: result.eth, tokens: result.tokens };
    },
    enabled: isReady,
    retry: false,
  });

  const balances = computed(() => balancesQuery.data.value?.tokens ?? []);
  const ethBalance = computed(() => balancesQuery.data.value?.eth ?? 0n);
  // Stays false on a failed read on purpose: consumers must show the failure
  // (`balanceError`), never the loading state, when a read fails.
  const balancesLoaded = computed(() => Boolean(balancesQuery.data.value));

  // No token means the chain's native coin, which has its own read.
  const tokenRead = (token: string) => {
    const address = findAddress(user.network.value, token);
    return address && balanceAt(balances.value, address);
  };
  const symbolOf = (token?: string): string =>
    token ?? user.network.value.nativeCurrency.symbol;
  const decimalsOf = (token?: string): number =>
    (token === undefined ? undefined : tokenRead(token)?.decimals) ??
    user.network.value.nativeCurrency.decimals;
  const balanceOf = (token?: string): bigint =>
    token ? (tokenRead(token)?.balance ?? 0n) : ethBalance.value;
  // The configured token, the swap tokens in config order, then the native coin.
  const assets = computed(() =>
    [
      ...watchedTokens(user.network.value).map(({ symbol }) => symbol),
      undefined,
    ].map((token) => ({
      token,
      symbol: symbolOf(token),
      image: token
        ? getTokenImage(token)
        : getNetworkImage(user.network.value.name),
    })),
  );

  // The read's own failure, per query key: `error` belongs to the send flow, and
  // a failure of a previous network or account is not this one's.
  const balanceError = computed(() => balancesQuery.isError.value);
  // The poll skips a tick while a read is in flight.
  const reading = computed(() => balancesQuery.isFetching.value);

  const refreshBalances = async (): Promise<void> => {
    const result = await balancesQuery.refetch();
    if (result.error)
      console.error('[account] balance read failed', result.error);
  };

  // Reads every network, so it runs on demand, never on each balance poll.
  const refreshDiscovered = async (): Promise<void> => {
    const owner = walletAddress.value;
    if (!owner) return;
    discoveryToken += 1;
    const token = discoveryToken;
    discoveries.value += 1;
    try {
      const found = await discoverBalances(owner);
      // Only the latest request may land, and only for the same session.
      if (token === discoveryToken && walletAddress.value === owner)
        discovered.value = found;
    } finally {
      discoveries.value -= 1;
    }
  };

  const explorerTxUrl = (
    hash: Hex,
    network = user.network.value,
  ): string | null => {
    const base = network.blockExplorers?.default.url;
    return base ? `${base.replace(/\/$/, '')}/tx/${hash}` : null;
  };

  const send = async (params: SendParams): Promise<SendResult | null> => {
    if (busy.value) return null;
    busy.value = true;
    error.value = null;
    try {
      const funds = await readBalances();
      assertSendFunds(params, funds);
      const token =
        params.token === undefined
          ? undefined
          : addressOf(funds.network, params.token);
      const call: AaCall = token
        ? tokenTransfer(token, params.to, params.amount)
        : { to: params.to, value: params.amount, data: '0x' };
      const sent = await sendCall(
        funds,
        call,
        token ? { token, amount: params.amount } : undefined,
      );
      // ponytail: history only knows TokenEnum; a swap-token send is not logged
      // (it would read as native coin); widen the entry type when Activity shows swap tokens.
      const logged = Object.values(TokenEnum).find((t) => t === params.token);
      if (params.token === undefined || logged) {
        appendHistory({
          id: sent.userOpHash,
          token: logged,
          amount: params.amount.toString(),
          to: params.to,
          from: funds.owner,
          chainId: funds.network.id,
          timestamp: Date.now(),
          txHash: sent.txHash,
        });
      }
      await refreshBalances();
      void refreshDiscovered();
      return sent;
    } catch (cause) {
      console.error('[account] send failed', cause);
      error.value = walletErrorMessage(cause, t('acct.err.sendFailed'));
      return null;
    } finally {
      busy.value = false;
      sending.value = false;
    }
  };

  /** Forget the error of the previous chain/session; the balances are keyed
   * by both, so they need no clearing. */
  const reset = (): void => {
    discovered.value = null;
    error.value = null;
  };

  return {
    busy,
    sending,
    error,
    balanceError,
    balancesLoaded,
    balances,
    ethBalance,
    discovered,
    // The connected address (the Kernel on smart-account sessions): one source.
    smartAccountAddress: walletAddress,
    reading,
    discovering,
    isReady,
    isSmartAccount,
    symbolOf,
    decimalsOf,
    balanceOf,
    assets,
    send,
    refreshBalances,
    refreshDiscovered,
    explorerTxUrl,
    reset,
  };
}
