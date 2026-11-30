import { configuredToken, type NetworkConfig } from '@/model/NetworkEnum';

export type BuyToken = { symbol: string; name: string };

/**
 * A token delivered through the post-release swap on this chain, if any. The
 * contract's own configured tokens deposit as is — never swap for them, even
 * were one listed among the swap tokens.
 */
export const findSwapToken = (network: NetworkConfig, symbol: string) =>
  symbol in network.tokens
    ? undefined
    : network.swap?.tokens.find((t) => t.symbol === symbol);

/**
 * The contract's configured token, which a deposit or release moves as is:
 * the choice that sends no quote.
 */
export const defaultUiToken = (network: NetworkConfig): string =>
  configuredToken(network).symbol;

/**
 * What a card opens on: the chain's first swap token (USDT), else the
 * configured token. A UI default only: the contract still escrows its
 * configured token.
 */
export const openingToken = (network: NetworkConfig): string =>
  network.swap?.tokens.find((t) => !(t.symbol in network.tokens))?.symbol ??
  defaultUiToken(network);

/**
 * A picked token after a network switch: the configured token stays the
 * configured one (a refusal's seed, or the quote-free choice), a swap token
 * stays where the new chain offers it, else null: the new chain's default.
 */
export const pickedOn = (
  previous: NetworkConfig,
  next: NetworkConfig,
  symbol: string,
): string | null => {
  if (symbol in previous.tokens) return defaultUiToken(next);
  return findSwapToken(next, symbol) ? symbol : null;
};

/** The chain's swap tokens in config order, then its configured token. */
export const searchBuyTokens = (
  query: string,
  network: NetworkConfig,
): BuyToken[] => {
  const needle = query.trim().toLowerCase();
  const { symbol, name } = configuredToken(network);
  return [...(network.swap?.tokens ?? []), { symbol, name }].filter(
    (token) =>
      token.symbol.toLowerCase().includes(needle) ||
      token.name.toLowerCase().includes(needle),
  );
};
