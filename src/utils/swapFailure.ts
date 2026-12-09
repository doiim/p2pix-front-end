import { CowApiError } from '@/utils/cowApi';
import { t } from '@/i18n';

/** Why CoW cannot give a route right now, in the terms the buyer acts on. */
export type SwapFailure =
  | 'noLiquidity'
  | 'tooSmall'
  | 'unsupported'
  | 'unavailable'
  /** The quote exists, but costs more than the configured token the release delivers. */
  | 'priceMoved';

// CoW order-book `errorType`s. A Map, so an unlisted type never hits Object.prototype.
const BY_ERROR_TYPE = new Map<string, SwapFailure>([
  ['NoLiquidity', 'noLiquidity'],
  ['InsufficientLiquidity', 'noLiquidity'],
  ['SellAmountDoesNotCoverFee', 'tooSmall'],
  ['ZeroAmount', 'tooSmall'],
  ['UnsupportedToken', 'unsupported'],
]);

/** Timeouts, network errors, HTTP 5xx and unlisted types all read as `unavailable`. */
export const classifySwapFailure = (cause: unknown): SwapFailure =>
  (cause instanceof CowApiError && BY_ERROR_TYPE.get(cause.errorType)) ||
  'unavailable';

/** pt-BR reason for a quote that found no route; never the raw API text. */
export const swapFailureText = (failure: SwapFailure, token: string): string =>
  ({
    noLiquidity: t('swap.fail.noLiquidity', { token }),
    tooSmall: t('swap.fail.tooSmall', { token }),
    unsupported: t('swap.fail.unsupported', { token }),
    unavailable: t('swap.fail.unavailable'),
    priceMoved: t('swap.fail.priceMoved', { token }),
  })[failure];

/** After the release: the swap did not happen, and what the buyer holds instead. */
export const escrowOnlyText = (
  failure: SwapFailure,
  token: string,
  escrow: string,
): string => {
  const reason = {
    noLiquidity: t('swap.fail.escrowNoLiquidity', { token }),
    tooSmall: t('swap.fail.escrowTooSmall', { token }),
    unsupported: t('swap.fail.escrowUnsupported', { token }),
    unavailable: t('swap.fail.escrowUnavailable'),
    priceMoved: t('swap.fail.escrowPriceMoved', { token }),
  }[failure];
  return t('swap.fail.escrowSentence', { reason, escrow });
};
