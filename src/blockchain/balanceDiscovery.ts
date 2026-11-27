import { erc20Abi, type Address } from 'viem';
import { Networks } from '@/config/networks';
import type { NetworkConfig } from '@/model/NetworkEnum';
import { getPublicClient } from './provider';

export type DiscoveredToken = {
  symbol: string;
  /** Absent for the chain's native coin. */
  address?: Address;
  balance: bigint;
  decimals: number;
};

export type NetworkHoldings = {
  network: NetworkConfig;
  tokens: DiscoveredToken[];
  /** Symbols whose read failed: an unknown balance, not a zero one. */
  unread: string[];
};

export type DiscoveredBalances = {
  holdings: NetworkHoldings[];
  failed: NetworkConfig[];
};

// Every ERC-20 the app knows on a network: the configured token first, then
// the swap tokens in config order.
export const watchedTokens = (
  network: NetworkConfig,
): { symbol: string; address: Address }[] => {
  const base = Object.entries(network.tokens).map(([symbol, { address }]) => ({
    symbol,
    address,
  }));
  const swap = (network.swap?.tokens ?? []).filter(
    (token) => !(token.symbol in network.tokens),
  );
  return [...base, ...swap.map(({ symbol, address }) => ({ symbol, address }))];
};

const readNetwork = async (
  network: NetworkConfig,
  owner: Address,
): Promise<NetworkHoldings> => {
  const client = getPublicClient(network.id);
  const watched = watchedTokens(network);
  // Each token has its own read: one that fails (no `decimals()`, a broken
  // proxy) is listed in `unread` instead of failing the whole network or
  // passing for a zero balance.
  const [eth, reads] = await Promise.all([
    client.getBalance({ address: owner }),
    Promise.allSettled(
      watched.map(async (token) => {
        const [balance, decimals] = await Promise.all([
          client.readContract({
            address: token.address,
            abi: erc20Abi,
            functionName: 'balanceOf',
            args: [owner],
          }),
          client.readContract({
            address: token.address,
            abi: erc20Abi,
            functionName: 'decimals',
          }),
        ]);
        return { ...token, balance, decimals };
      }),
    ),
  ]);
  const unread = watched.filter((token, index) => {
    const read = reads[index];
    if (read?.status !== 'rejected') return false;
    console.error(
      `[balances] could not read ${token.symbol} on ${network.name}`,
      read.reason,
    );
    return true;
  });
  const native = {
    symbol: network.nativeCurrency.symbol,
    balance: eth,
    decimals: network.nativeCurrency.decimals,
  };
  return {
    network,
    tokens: [
      ...reads.flatMap((read) =>
        read.status === 'fulfilled' ? [read.value] : [],
      ),
      native,
    ].filter((token) => token.balance > 0n),
    unread: unread.map((token) => token.symbol),
  };
};

/**
 * Non-zero balances of `owner` on every configured network, each read with
 * that network's own client. A network whose read fails is listed in
 * `failed`, and a token whose read fails in its network's `unread`: neither
 * is ever reported as empty.
 */
export const discoverBalances = async (
  owner: Address,
): Promise<DiscoveredBalances> => {
  const results = await Promise.allSettled(
    Networks.map((network) => readNetwork(network, owner)),
  );

  const failed = Networks.filter((network, index) => {
    const result = results[index];
    if (result.status === 'fulfilled') return false;
    console.error(`[balances] could not read ${network.name}`, result.reason);
    return true;
  });

  const holdings = results.flatMap((result) =>
    result.status === 'fulfilled' &&
    (result.value.tokens.length > 0 || result.value.unread.length > 0)
      ? [result.value]
      : [],
  );

  return { holdings, failed };
};
