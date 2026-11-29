import type { Address, Chain, ChainContract } from 'viem';
import type { AaConfig } from '@/config/aa';

export enum TokenEnum {
  BRZ = 'BRZ',
  BRLA = 'BRLA',
}

/** A configured escrow token: the config key is its display symbol. */
export type ConfiguredToken = ChainContract & { name: string };

export type NetworkConfig = Chain & {
  tokens: Record<string, ConfiguredToken>;
  subgraphUrls: string[];
  /**
   * Per-chain AA settings (Kernel / Pimlico / passkey). Present only on chains
   * whose P2Pix deployment supports the AA rail. Absence means AA is disabled for this chain.
   */
  aa?: AaConfig;
  /** Post-release CoW swap. Absence means only the configured token is offered on this chain. */
  swap?: SwapConfig;
};

/** The one ERC-20 the contract escrows on this network, named by its config key. */
export const configuredToken = (
  network: NetworkConfig,
): ConfiguredToken & { symbol: TokenEnum } => {
  const symbol = Object.keys(network.tokens)[0] as TokenEnum;
  return { symbol, ...network.tokens[symbol] };
};

/** Decimals and the relayer are read on-chain, so a token is one line in `networks.ts`. */
export type SwapToken = { symbol: string; name: string; address: Address };

export type SwapConfig = {
  /** Order book base URL, e.g. `https://api.cow.fi/arbitrum_one`. */
  apiUrl: string;
  settlement: Address;
  tokens: SwapToken[];
};
