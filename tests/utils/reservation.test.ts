import { describe, expect, it } from 'vitest';
import { sepolia } from 'viem/chains';
import { reservationLabel } from '@/utils/reservation';
import type { NetworkConfig } from '@/model/NetworkEnum';

const TOKEN = '0x3333333333333333333333333333333333333333';
const network = {
  ...sepolia,
  tokens: { TKN: { address: TOKEN } },
  subgraphUrls: [],
} as NetworkConfig;

describe('reservationLabel', () => {
  it('names amount, token, network and lock', () => {
    const label = reservationLabel(network, {
      lockID: '4',
      amount: 5,
      token: TOKEN,
    }).replace(/ /g, ' ');
    expect(label).toBe('R$ 5,00 · 5,00 TKN · Sepolia · Reserva #4');
  });
});
