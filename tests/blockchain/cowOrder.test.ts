import { describe, expect, it } from 'vitest';
import {
  getAddress,
  hexToNumber,
  recoverAddress,
  size,
  slice,
  type Address,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  ORDER_TYPES,
  ORDER_VALIDITY_SECONDS,
  buildOrder,
  lockAmountFor,
  orderDomain,
  orderUid,
  priceImpactBps,
  withHeadroom,
} from '@/blockchain/cowOrder';

const SETTLEMENT: Address = '0x9008D19f58AAbD9eD0D60971565AA8510560ab41';
const TOKEN: Address = '0x3333333333333333333333333333333333333333';
const USDC: Address = '0x4444444444444444444444444444444444444444';
const NOW = 1_700_000_000;

describe('orderUid', () => {
  const account = privateKeyToAccount(`0x${'11'.repeat(32)}`);
  const order = buildOrder({
    owner: account.address,
    sellToken: TOKEN,
    buyToken: USDC,
    sellAmount: 5n * 10n ** 18n,
    buyAmount: 3n * 10n ** 6n,
    kind: 'buy',
    now: NOW,
  });

  it('is the signed digest, the owner and validTo, 56 bytes in that order', async () => {
    const uid = orderUid(order, account.address, 42161, SETTLEMENT);

    expect(size(uid)).toBe(56);
    expect(getAddress(slice(uid, 32, 52))).toBe(account.address);
    expect(hexToNumber(slice(uid, 52))).toBe(NOW + ORDER_VALIDITY_SECONDS);
    // The digest is the one a wallet signs for this order on this chain.
    const signature = await account.signTypedData({
      domain: orderDomain(42161, SETTLEMENT),
      types: ORDER_TYPES,
      primaryType: 'Order',
      message: order,
    });
    expect(await recoverAddress({ hash: slice(uid, 0, 32), signature })).toBe(
      account.address,
    );
  });

  it('changes with the chain and with any signed field', () => {
    const uid = orderUid(order, account.address, 42161, SETTLEMENT);

    expect(orderUid(order, account.address, 1, SETTLEMENT)).not.toBe(uid);
    expect(
      orderUid(
        { ...order, sellAmount: order.sellAmount + 1n },
        account.address,
        42161,
        SETTLEMENT,
      ),
    ).not.toBe(uid);
  });
});

describe('withHeadroom', () => {
  it('adds 2%, rounded down to the base unit', () => {
    expect(withHeadroom(10_000n)).toBe(10_200n);
    expect(withHeadroom(50n)).toBe(51n);
    expect(withHeadroom(49n)).toBe(49n);
    expect(withHeadroom(0n)).toBe(0n);
  });
});

describe('lockAmountFor', () => {
  const whole = 10n ** 18n;
  const cent = 10n ** 16n;

  it('keeps an amount already on a whole cent', () => {
    expect(lockAmountFor(whole, 0n)).toBe(102n * cent);
  });

  it('rounds any fraction of a cent up, never down', () => {
    expect(lockAmountFor(whole + 1n, 0n)).toBe(103n * cent);
  });

  it('adds the fee reserve before rounding', () => {
    expect(lockAmountFor(whole, cent / 2n)).toBe(103n * cent);
    expect(lockAmountFor(whole, cent)).toBe(103n * cent);
  });

  it('locks nothing for nothing', () => {
    expect(lockAmountFor(0n, 0n)).toBe(0n);
  });
});

describe('priceImpactBps', () => {
  const reference = { sellAmount: 5n, buyAmount: 1n };

  it('is zero at the reference price', () => {
    expect(
      priceImpactBps({ sellAmount: 500n, buyAmount: 100n }, reference),
    ).toBe(0);
  });

  it('is positive when the real amount costs more per unit', () => {
    expect(
      priceImpactBps({ sellAmount: 510n, buyAmount: 100n }, reference),
    ).toBe(200);
  });

  it('is negative when it costs less', () => {
    expect(
      priceImpactBps({ sellAmount: 495n, buyAmount: 100n }, reference),
    ).toBe(-100);
  });

  it('throws on a quote of zero instead of reporting no impact', () => {
    expect(() =>
      priceImpactBps(
        { sellAmount: 500n, buyAmount: 100n },
        { sellAmount: 0n, buyAmount: 1n },
      ),
    ).toThrow(RangeError);
  });
});
