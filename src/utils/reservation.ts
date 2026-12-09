import type { Address } from 'viem';
import type { NetworkConfig } from '@/model/NetworkEnum';
import { shortAddress } from './shortAddress';
import { t } from '@/i18n';

const tokenSymbol = (network: NetworkConfig, token: Address): string => {
  const known = [
    ...Object.entries(network.tokens).map(([symbol, { address }]) => ({
      symbol,
      address,
    })),
    ...(network.swap?.tokens ?? []),
  ].find((t) => t.address?.toLowerCase() === token.toLowerCase());
  return known?.symbol ?? shortAddress(token, 6, '…');
};

/** "R$ 5,00 · 5,00 BRLA · Ethereum · Reserva #4". The token is paid 1:1 in BRL. */
export const reservationLabel = (
  network: NetworkConfig,
  lock: { lockID: string; amount: number; token: Address },
): string =>
  t('pix.reservation.label', {
    amountBrl: lock.amount.toLocaleString('pt-BR', {
      style: 'currency',
      currency: 'BRL',
    }),
    amountToken: lock.amount.toLocaleString('pt-BR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    }),
    token: tokenSymbol(network, lock.token),
    network: network.name,
    lockID: lock.lockID,
  });
