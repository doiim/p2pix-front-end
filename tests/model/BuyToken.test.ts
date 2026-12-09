import { describe, expect, it } from 'vitest';
import type { Address } from 'viem';
import {
  findSwapToken,
  defaultUiToken,
  pickedOn,
  openingToken,
} from '@/model/BuyToken';
import type { NetworkConfig } from '@/model/NetworkEnum';

const TOKEN: Address = '0x3333333333333333333333333333333333333333';
const USDT: Address = '0x4444444444444444444444444444444444444444';

/** `swap.tokens` lists what may buy the offer's tokens, even a misconfigured
 * overlap with the contract's own token. */
const network = {
  tokens: { TKN: { address: TOKEN } },
  swap: {
    apiUrl: 'https://api.cow.fi/test',
    settlement: '0x9008D19f58AAbD9eD0D60971565AA8510560ab41' as Address,
    tokens: [
      { symbol: 'USDT', name: 'Tether USD', address: USDT },
      { symbol: 'TKN', name: 'Test Token', address: TOKEN },
    ],
  },
} as typeof network & NetworkConfig;

describe('a configured contract token never swaps', () => {
  it('is not a swap token even when listed among the swap tokens', () => {
    expect(findSwapToken(network, 'TKN')).toBeUndefined();
  });

  it('keeps swap-only tokens swap tokens', () => {
    expect(findSwapToken(network, 'USDT')?.address).toBe(USDT);
  });

  it('names the configured token as the quote-free choice', () => {
    expect(defaultUiToken(network)).toBe('TKN');
  });

  it('opens the cards on the first swap token, skipping a configured one', () => {
    expect(openingToken(network)).toBe('USDT');
    const tokens = [...network.swap.tokens].reverse();
    expect(
      openingToken({ ...network, swap: { ...network.swap, tokens } }),
    ).toBe('USDT');
  });

  it('opens on the configured token where the chain has no swap', () => {
    expect(openingToken({ ...network, swap: undefined })).toBe('TKN');
  });
});

describe('a picked token after a network switch', () => {
  const brla = { ...network, tokens: { BRLA: { address: TOKEN } } };
  const noSwap = { ...network, swap: undefined };

  it('stays the configured token, so a refusal stays in R$', () => {
    expect(pickedOn(network, brla, 'TKN')).toBe('BRLA');
  });

  it('keeps a swap token the new chain offers', () => {
    expect(pickedOn(network, brla, 'USDT')).toBe('USDT');
  });

  it("drops a swap token the new chain lacks, back to that chain's default", () => {
    expect(pickedOn(network, noSwap, 'USDT')).toBeNull();
  });
});
