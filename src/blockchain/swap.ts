// Post-release swap: once `release` pays the configured token to the buyer,
// the buyer's own account places a CoW order for another token. P2Pix never
// holds or routes anything but its configured token; a failed swap always
// leaves the buyer with that token.

import {
  erc20Abi,
  isHex,
  parseUnits,
  WaitForCallsStatusTimeoutError,
  zeroAddress,
  type Address,
  type Hex,
  type WalletClient,
} from 'viem';
import { getActiveAaContext, UnconfirmedOperationError } from './aa/operations';
import { getSender, sendContractCalls } from './send';
import type { AaCall } from './aa/types';
import { getBuyerLock, releaseCall, releaseLock } from './buyerMethods';
import type { PixProof } from '@/utils/pixProof';
import type { Participant } from '@/utils/bbPay';
import { getPublicClient, getWalletClient } from './provider';
import {
  CANCELLATION_TYPES,
  ORDER_TYPES,
  buildOrder,
  cancelPresignCalls,
  lockAmountFor,
  orderDomain,
  orderUid,
  presignCalls,
  priceImpactBps,
  settlementAbi,
  withHeadroom,
  type CowOrder,
  type SettlementContracts,
} from './cowOrder';
import {
  cancelOrders,
  getOrder,
  postMayHaveLanded,
  postOrder,
  quote,
  type OrderState,
} from '@/utils/cowApi';
import { isPasskeyCancelled } from '@doiim/passkeys';
import { causeChain } from './reputation';
import { classifySwapFailure, type SwapFailure } from '@/utils/swapFailure';
import { UserFacingError } from '@/utils/walletPrompts';
import { isRecord } from '@/queries/graphql';
import { useUser } from '@/composables/useUser';
import {
  configuredToken,
  type NetworkConfig,
  type SwapConfig,
  type SwapToken,
} from '@/model/NetworkEnum';
import { findSwapToken } from '@/model/BuyToken';
import { MIN_FEE_BALANCE_WEI_DEFAULT } from '@/config/aa';

/** Slippage accepted by a re-quote, which sells the BRZ already in the account. */
const REQUOTE_SLIPPAGE_BPS = 100n;

/** Price impact above this shows a warning; it never blocks the buyer. */
export const IMPACT_WARN_BPS = 100;

/** What the buyer asked for: a configured token symbol and a decimal amount. */
export type SwapIntent = { token: string; amount: string };

/**
 * Search screen: how much BRZ (= R$) to lock so the buyer gets
 * `intent.buyAmount`, and the price impact against a trade 1% its size.
 */
export const quoteLock = async (intent: SwapIntent) => {
  const ctx = swapContext();
  const target = await resolve(ctx, intent);
  const { real, impactBps } = await quoteWithImpact(
    ctx,
    { sellToken: escrow(ctx.network), buyToken: target.token.address },
    target.buyAmount,
    // Not one whole token: 1 WETH outweighs most purchases.
    target.buyAmount / 100n,
  );
  return {
    lockAmount: lockAmountFor(
      real.sellAmount + real.feeAmount,
      feeReserve(ctx.network),
    ),
    impactBps,
  };
};

/**
 * Sell screen: how much of `symbol` buys `brzAmount` BRZ for the deposit, and
 * the price impact against a small reference trade.
 */
export const quoteBrzCost = async (symbol: string, brzAmount: bigint) => {
  const ctx = swapContext();
  const token = swapToken(ctx, symbol);
  const { real, impactBps } = await quoteWithImpact(
    ctx,
    { sellToken: token.address, buyToken: escrow(ctx.network) },
    brzAmount,
    SELL_REFERENCE,
  );
  return {
    // The order may spend this much; the screen shows it as the ceiling.
    cost: withHeadroom(real.sellAmount + real.feeAmount),
    decimals: await tokenDecimals(ctx.network, token.address),
    impactBps,
  };
};

/**
 * Sell side: buys exactly `brzAmount` BRZ with `symbol` from the seller's own
 * account, before the deposit. The order may spend the quote plus headroom,
 * and never more than `ceiling`: the cost the form showed (`quoteBrzCost`).
 */
export const buyBrz = async (
  symbol: string,
  brzAmount: bigint,
  ceiling: bigint,
) => {
  const ctx = swapContext();
  const token = swapToken(ctx, symbol);
  const aa = await getActiveAaContext();
  const owner = aa ? aa.account.address : (await eoa()).account;
  const q = await quote(ctx.swap, {
    sellToken: token.address,
    buyToken: escrow(ctx.network),
    from: owner,
    kind: 'buy',
    amount: brzAmount,
  });
  const sellAmount = withHeadroom(q.sellAmount + q.feeAmount);
  if (sellAmount > ceiling) {
    throw new UserFacingError(
      `O preço de ${symbol} mudou e a troca passaria do custo máximo mostrado. Volte, confira o novo custo e envie de novo.`,
    );
  }
  const order = buildOrder({
    owner,
    sellToken: token.address,
    buyToken: escrow(ctx.network),
    sellAmount,
    buyAmount: brzAmount,
    kind: 'buy',
    now: nowSeconds(),
  });
  return aa ? placeAa(ctx, order, owner) : placeEoa(ctx, order, owner);
};

/**
 * Releases the lock and places the buyer's order. Returns the release's block
 * and the uid of the order whenever one may be live. A null uid means no order
 * can spend the BRZ (the price moved past the lock's headroom, or the order
 * book refused it): only BRZ was delivered, and the UI offers a re-quote.
 *
 * Smart account: the order is posted first as `presign`, then release +
 * approve + `setPreSignature` run as one UserOperation. EOA with atomic
 * batching (EIP-5792): the same three calls in one wallet prompt. Other EOAs:
 * release, then approve + EIP-712 signature (see `separatePrompts`).
 */
export const releaseAndSwap = async (
  lockID: bigint,
  proof: PixProof,
  intent: SwapIntent,
): Promise<Released> => {
  const release: ReleaseArgs = [lockID, proof];
  // The Pix is paid: without a swap config on this chain, just release.
  if (!useUser().network.value.swap) return releaseOnly(release);
  const ctx = swapContext();
  const aa = await getActiveAaContext();
  const owner = aa ? aa.account.address : (await eoa()).account;
  const lock = await getBuyerLock(lockID, owner);
  // A new attempt after a send whose outcome could not be read: the lock is
  // paid out, so nothing is sent again.
  if (wasReleased(lock)) return releasedEarlier(ctx, lockID);
  // Why the buyer ends up with BRZ only; read when no order uid comes back.
  let failure: SwapFailure | null = null;
  const order = await priceBuyOrder(ctx, intent, owner, lock.amount).catch(
    (cause) => {
      failure = classifySwapFailure(cause);
      return deliverBrzOnly('quote')(cause);
    },
  );
  if (!order) {
    // No error and no order: the quote no longer fits the released BRZ.
    return {
      ...(await releaseOnly(release)),
      failure: failure ?? 'priceMoved',
    };
  }
  // The release rides with the order's calls; if that bundle fails, release
  // alone so a swap step never holds the paid BRZ back.
  const released = await (
    aa
      ? releaseWithOrderAa(ctx, release, owner, order)
      : releaseWithOrderEoa(ctx, release, owner, order)
  ).catch(async (cause) => {
    // A declined prompt is the user's answer, not a swap failure.
    if (isWalletRejection(cause)) throw cause;
    deliverBrzOnly('release with order')(cause);
    // The bundle may have mined before the wait failed: never release twice.
    if (await isReleased(lockID, owner)) return releasedEarlier(ctx, lockID);
    return releaseOnly(release).catch(async (again) => {
      // The bundle can still land while this second send is on its way.
      if (await isReleased(lockID, owner)) return releasedEarlier(ctx, lockID);
      throw again;
    });
  });
  return released.uid
    ? released
    : { ...released, failure: failure ?? 'unavailable' };
};

// `release` zeroes amount and expirationBlock; `unlockExpired` only the amount.
const wasReleased = (lock: { amount: bigint; expirationBlock: bigint }) =>
  lock.amount === 0n && lock.expirationBlock === 0n;

/**
 * Whether `release` already paid this lock out, asked after a send that
 * failed. A read that fails is not an answer: `release` sent again at a
 * released lock reverts, and the screen would report as failed a release that
 * succeeded, with no retry able to clear it.
 */
const isReleased = async (lockID: bigint, owner: Address): Promise<boolean> =>
  wasReleased(
    await getBuyerLock(lockID, owner).catch((cause: unknown) => {
      console.error('[swap] lock unreadable after a failed send', cause);
      throw new UserFacingError(
        'Não foi possível confirmar se a liberação foi concluída. Aguarde um instante e tente de novo.',
      );
    }),
  );

/**
 * A release this session did not see confirm. Its block is not known, so the
 * limit read floors at the current one; the order that rode with it, if any,
 * is followed by the uid stored before that send.
 */
const releasedEarlier = async (
  ctx: SwapContext,
  lockID: bigint,
): Promise<Released> => {
  const stored = sessionStorage.getItem(armedKey(ctx.network.id, lockID));
  return {
    uid: stored && isHex(stored) ? stored : null,
    blockNumber: await getPublicClient(ctx.network.id).getBlockNumber({
      cacheTime: 0,
    }),
  };
};

/** A declined wallet prompt (EIP-1193 4001) or a cancelled passkey ceremony. */
const isWalletRejection = (err: unknown): boolean =>
  isPasskeyCancelled(err) ||
  causeChain(err, 8).some(
    (e) =>
      ('code' in e && e.code === 4001) ||
      ('name' in e && e.name === 'UserRejectedRequestError'),
  );

const releaseOnly = async (release: ReleaseArgs): Promise<Released> => {
  const receipt = await releaseLock(...release);
  return { uid: null, blockNumber: receipt.blockNumber };
};

/** `release`'s own arguments: the lock id and the Pix proof. */
type ReleaseArgs = Parameters<typeof releaseCall>;

type Released = {
  /** The order that may be live; null when none can spend the released BRZ. */
  uid: Hex | null;
  blockNumber: bigint;
  /** Set when `uid` is null: why only BRZ was delivered. */
  failure?: SwapFailure;
};

/**
 * A `presign` order is inert until `setPreSignature` lands, so one the order
 * book did not answer for is simply not armed: the calls go without it. Once
 * the arming calls are about to be sent, its uid is stored: if that send's
 * outcome is lost, the order is still the one to follow.
 */
const postPresigned = async (
  ctx: SwapContext,
  release: ReleaseArgs,
  owner: Address,
  order: CowOrder,
): Promise<Hex | null> => {
  const uid = await submit(ctx, order, owner, presigned(owner)).catch(
    deliverBrzOnly('order'),
  );
  if (uid) sessionStorage.setItem(armedKey(ctx.network.id, release[0]), uid);
  return uid;
};

const releaseWithOrderAa = async (
  ctx: SwapContext,
  release: ReleaseArgs,
  owner: Address,
  order: CowOrder,
): Promise<Released> => {
  const uid = await postPresigned(ctx, release, owner, order);
  const receipt = await releaseLock(
    ...release,
    uid ? presignCalls(await contractsOf(ctx), order, uid) : [],
  );
  return { uid, blockNumber: receipt.blockNumber };
};

const releaseWithOrderEoa = async (
  ctx: SwapContext,
  release: ReleaseArgs,
  owner: Address,
  order: CowOrder,
): Promise<Released> => {
  const { wallet } = await eoa();
  const uid = (await canBatchAtomically(wallet, owner, ctx.network.id))
    ? await postPresigned(ctx, release, owner, order)
    : null;
  if (uid) {
    const blockNumber = await sendAtomic(ctx, wallet, owner, [
      await releaseCall(...release),
      ...presignCalls(await contractsOf(ctx), order, uid),
    ]);
    return { uid, blockNumber };
  }
  const receipt = await releaseLock(...release);
  return {
    uid: await placeEoa(ctx, order, owner).catch(deliverBrzOnly('order')),
    blockNumber: receipt.blockNumber,
  };
};

export type WalletPrompt = 'release' | 'approve' | 'sign';

/**
 * The separate wallet prompts a flow will raise, in order, so the UI can say
 * up front that they all belong to this trade. Empty when it is a single
 * prompt: a smart account, or an EOA wallet with atomic batching (EIP-5792).
 */
export const separatePrompts = async (
  withRelease: boolean,
): Promise<WalletPrompt[]> => {
  if (await getActiveAaContext()) return [];
  const { wallet, account } = await eoa();
  if (await canBatchAtomically(wallet, account, useUser().network.value.id)) {
    return [];
  }
  return withRelease ? ['release', 'approve', 'sign'] : ['approve', 'sign'];
};

/** Sells up to `brzAmount` of the BRZ now in the account at the current price. */
export const requoteSwap = async (
  symbol: string,
  brzAmount: bigint,
): Promise<Hex> => {
  const ctx = swapContext();
  const token = swapToken(ctx, symbol);
  const aa = await getActiveAaContext();
  const owner = aa ? aa.account.address : (await eoa()).account;
  const sellToken = escrow(ctx.network);
  const balance = await getPublicClient(ctx.network.id).readContract({
    address: sellToken,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [owner],
  });
  const spendable = balance - feeReserve(ctx.network);
  const sellAmount = spendable < brzAmount ? spendable : brzAmount;
  if (sellAmount <= 0n) throw new Error('No escrow token left to swap');

  const q = await quote(ctx.swap, {
    sellToken,
    buyToken: token.address,
    from: owner,
    kind: 'sell',
    amount: sellAmount,
  });
  const order = buildOrder({
    owner,
    sellToken,
    buyToken: token.address,
    sellAmount,
    buyAmount: (q.buyAmount * (10_000n - REQUOTE_SLIPPAGE_BPS)) / 10_000n,
    kind: 'sell',
    now: nowSeconds(),
  });
  return aa ? placeAa(ctx, order, owner) : placeEoa(ctx, order, owner);
};

/**
 * Withdraws a live order so `sellToken` stays in the account. The smart
 * account also resets the relayer's allowance in the same UserOperation. A
 * regular wallet cancels off-chain with a signature and pays no gas, so the
 * allowance of that order stays: the relayer moves tokens only for an order
 * the owner signed, and resetting it would cost a transaction.
 */
export const cancelSwap = async (
  uid: Hex,
  sellToken: Address,
): Promise<void> => {
  const ctx = swapContext();
  const aa = await getActiveAaContext();
  if (aa) {
    const { success, receipt } = await sendContractCalls(
      await getSender(),
      cancelPresignCalls(await contractsOf(ctx), sellToken, uid),
      { aaOnly: true },
    );
    if (!success) {
      throw new Error(`AA cancel failed: ${receipt.transactionHash}`);
    }
    return;
  }
  const { wallet, account } = await eoa();
  await assertWalletChain(ctx.network);
  const cancellation = await wallet.signTypedData({
    account,
    domain: orderDomain(ctx.network.id, ctx.swap.settlement),
    types: CANCELLATION_TYPES,
    primaryType: 'OrderCancellations',
    message: { orderUids: [uid] },
  });
  await cancelOrders(ctx.swap, [uid], cancellation);
};

/** Async, so a network without a swap config rejects instead of throwing at the caller. */
export const getSwapOrder = async (uid: Hex): Promise<OrderState> =>
  getOrder(swapContext().swap, uid);

/** Read once per chain and token from the token contract itself. */
export const tokenDecimals = (network: NetworkConfig, address: Address) =>
  cached(`${network.id}:${address}:decimals`, () =>
    getPublicClient(network.id).readContract({
      address,
      abi: erc20Abi,
      functionName: 'decimals',
    }),
  );

/** Survives a reload between lock and release; losing it only means BRZ-only. */
export const saveSwapIntent = (
  chainId: number,
  lockID: string,
  intent: SwapIntent,
) => sessionStorage.setItem(intentKey(chainId, lockID), JSON.stringify(intent));

export const clearSwapIntent = (chainId: number, lockID: string) => {
  sessionStorage.removeItem(intentKey(chainId, lockID));
  sessionStorage.removeItem(armedKey(chainId, lockID));
};

export const loadSwapIntent = (
  chainId: number,
  lockID: string,
): SwapIntent | null => {
  const raw = parseJson(sessionStorage.getItem(intentKey(chainId, lockID)));
  return typeof raw === 'object' &&
    raw !== null &&
    'token' in raw &&
    'amount' in raw &&
    typeof raw.token === 'string' &&
    typeof raw.amount === 'string' &&
    /^\d+(\.\d+)?$/.test(raw.amount)
    ? { token: raw.token, amount: raw.amount }
    : null;
};

/** A sell-side order waiting to fill, with what the deposit needs after it does. */
export type PendingSellSwap = {
  uid: Hex;
  symbol: string;
  /** The most the form said the order may spend; a re-quote keeps to it. */
  ceiling: bigint;
  participant: Participant;
};

const pendingKey = (chainId: number, owner: Address) =>
  `p2pix:sell-swap:${chainId}:${owner.toLowerCase()}`;

const toParticipant = (raw: unknown): Participant | null => {
  if (!isRecord(raw)) return null;
  const {
    offer,
    chainID,
    identification,
    accountType,
    account,
    branch,
    bankIspb,
    savingsVariation,
  } = raw;
  const optional = (v: unknown): v is string | undefined =>
    v === undefined || typeof v === 'string';
  return typeof offer === 'string' &&
    typeof chainID === 'number' &&
    typeof identification === 'string' &&
    typeof accountType === 'string' &&
    typeof account === 'string' &&
    typeof branch === 'string' &&
    optional(bankIspb) &&
    optional(savingsVariation)
    ? {
        offer,
        chainID,
        identification,
        accountType,
        account,
        branch,
        bankIspb,
        savingsVariation,
      }
    : null;
};

/**
 * Survives a reload while the seller's order is live or filled but not yet
 * deposited. Keyed by chain and owner so only that account resumes it.
 * Storage may be unavailable; the screen state still carries the order.
 */
export const savePendingSellSwap = (
  chainId: number,
  owner: Address,
  pending: PendingSellSwap,
) => {
  try {
    localStorage.setItem(
      pendingKey(chainId, owner),
      JSON.stringify({
        chainId,
        owner,
        ...pending,
        ceiling: String(pending.ceiling),
      }),
    );
  } catch (cause) {
    console.error('[swap] pending order not stored', cause);
  }
};

const readStored = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

export const clearPendingSellSwap = (chainId: number, owner: Address) => {
  try {
    localStorage.removeItem(pendingKey(chainId, owner));
  } catch (cause) {
    console.error('[swap] pending order not cleared', cause);
  }
};

export const loadPendingSellSwap = (
  chainId: number,
  owner: Address,
): PendingSellSwap | null => {
  const raw = parseJson(readStored(pendingKey(chainId, owner)));
  if (!isRecord(raw)) return null;
  const participant = toParticipant(raw.participant);
  return participant &&
    raw.chainId === chainId &&
    typeof raw.owner === 'string' &&
    raw.owner.toLowerCase() === owner.toLowerCase() &&
    typeof raw.uid === 'string' &&
    isHex(raw.uid) &&
    typeof raw.symbol === 'string' &&
    typeof raw.ceiling === 'string' &&
    /^\d+$/.test(raw.ceiling)
    ? {
        uid: raw.uid,
        symbol: raw.symbol,
        ceiling: BigInt(raw.ceiling),
        participant,
      }
    : null;
};

type SwapContext = { network: NetworkConfig; swap: SwapConfig };

const swapContext = (): SwapContext => {
  const network = useUser().network.value;
  if (!network.swap) throw new Error('Swap is not available on this network');
  return { network, swap: network.swap };
};

const escrow = (network: NetworkConfig) => configuredToken(network).address;

/**
 * Configured-token amount kept back for the paymaster's charge, only where
 * that token is the fee token; a sponsored rail charges nothing.
 */
const feeReserve = (network: NetworkConfig) =>
  network.aa?.feeToken === configuredToken(network).symbol
    ? (network.aa.minFeeBalance ?? MIN_FEE_BALANCE_WEI_DEFAULT)
    : 0n;

const nowSeconds = () => Math.floor(Date.now() / 1000);

/** About one stablecoin's worth of the escrow token: the sell side's reference trade. */
const SELL_REFERENCE = 5n * 10n ** 18n;

/**
 * A live buy quote for `amount` and a small `referenceAmount` one, compared
 * per unit: the price impact the buyer or seller sees before signing. A
 * preview only, so it is sent from the zero address.
 */
const quoteWithImpact = async (
  ctx: SwapContext,
  pair: { sellToken: Address; buyToken: Address },
  amount: bigint,
  referenceAmount: bigint,
) => {
  const request = {
    ...pair,
    from: zeroAddress,
    kind: 'buy' as const,
    priceQuality: 'fast' as const,
  };
  const [real, reference] = await Promise.all([
    quote(ctx.swap, { ...request, amount }),
    quote(ctx.swap, { ...request, amount: referenceAmount }),
  ]);
  return { real, impactBps: priceImpactBps(real, reference) };
};

const swapToken = (ctx: SwapContext, symbol: string): SwapToken => {
  const token = findSwapToken(ctx.network, symbol);
  if (!token) throw new Error(`${symbol} is not a swap token on this network`);
  return token;
};

const resolve = async (ctx: SwapContext, intent: SwapIntent) => {
  const token = swapToken(ctx, intent.token);
  const decimals = await tokenDecimals(ctx.network, token.address);
  return { token, buyAmount: parseUnits(intent.amount, decimals) };
};

/** The relayer is whatever the settlement contract says it is. */
const contractsOf = async (ctx: SwapContext): Promise<SettlementContracts> => ({
  settlement: ctx.swap.settlement,
  vaultRelayer: await cached(`${ctx.network.id}:vaultRelayer`, () =>
    getPublicClient(ctx.network.id).readContract({
      address: ctx.swap.settlement,
      abi: settlementAbi,
      functionName: 'vaultRelayer',
    }),
  ),
});

const cache = new Map<string, Promise<unknown>>();

/** Memoizes immutable on-chain reads; a failed read is retried next time. */
const cached = <T>(key: string, read: () => Promise<T>): Promise<T> => {
  const hit = cache.get(key);
  if (hit) return hit as Promise<T>;
  const pending = read();
  cache.set(key, pending);
  pending.catch(() => cache.delete(key));
  return pending;
};

// The order whose pre-signature rode with a lock's release, kept for as long
// as the lock's swap intent: per chain, like it.
const armedKey = (chainId: number, lockID: bigint | string) =>
  `p2pix:swap-order:${chainId}:${lockID}`;

// Lock ids are per-contract counters: lock #N exists on every chain. Without
// the chain in the key, a BRZ-only purchase on chain B picked up the swap
// intent of lock #N on chain A and prompted a swap nobody asked for.
const intentKey = (chainId: number, lockID: string) =>
  `p2pix:swap-intent:${chainId}:${lockID}`;

/** Stored text is untrusted: anything unparsable reads as absent. */
const parseJson = (text: string | null): unknown => {
  try {
    return JSON.parse(text ?? 'null');
  } catch {
    return null;
  }
};

/**
 * Buy order capped at the released BRZ minus the fee reserve. Null when the
 * current price no longer fits that cap: posting it would just sit unfilled.
 */
const priceBuyOrder = async (
  ctx: SwapContext,
  intent: SwapIntent,
  owner: Address,
  released: bigint,
): Promise<CowOrder | null> => {
  const sellLimit = released - feeReserve(ctx.network);
  const target = await resolve(ctx, intent);
  const q = await quote(ctx.swap, {
    sellToken: escrow(ctx.network),
    buyToken: target.token.address,
    from: owner,
    kind: 'buy',
    amount: target.buyAmount,
  });
  return q.sellAmount + q.feeAmount > sellLimit
    ? null
    : buildOrder({
        owner,
        sellToken: escrow(ctx.network),
        buyToken: target.token.address,
        sellAmount: sellLimit,
        buyAmount: target.buyAmount,
        kind: 'buy',
        now: nowSeconds(),
      });
};

/** Posts the order and refuses a uid that differs from the one we signed for. */
const submit = async (
  ctx: SwapContext,
  order: CowOrder,
  owner: Address,
  signing: { scheme: 'eip712' | 'presign'; signature: Hex },
): Promise<Hex> => {
  const uid = await postOrder(ctx.swap, order, owner, signing);
  const expected = orderUid(order, owner, ctx.network.id, ctx.swap.settlement);
  if (uid.toLowerCase() !== expected.toLowerCase()) {
    throw new Error(`Order book returned uid ${uid}, expected ${expected}`);
  }
  return uid;
};

const placeAa = async (
  ctx: SwapContext,
  order: CowOrder,
  owner: Address,
): Promise<Hex> => {
  const uid = await submit(ctx, order, owner, presigned(owner));
  const sent = await sendContractCalls(
    await getSender(),
    presignCalls(await contractsOf(ctx), order, uid),
    {
      aaOnly: true,
      outflow: { token: order.sellToken, amount: order.sellAmount },
    },
  ).catch((cause: unknown) => {
    // Sent but unconfirmed: the pre-signature may still land and arm the
    // order, so the caller follows it by its uid.
    if (cause instanceof UnconfirmedOperationError) return null;
    throw cause;
  });
  if (sent && !sent.success) {
    throw new Error(`AA presign failed: ${sent.receipt.transactionHash}`);
  }
  return uid;
};

const placeEoa = async (
  ctx: SwapContext,
  order: CowOrder,
  owner: Address,
): Promise<Hex> => {
  const { wallet } = await eoa();
  if (await canBatchAtomically(wallet, owner, ctx.network.id)) {
    const uid = await submit(ctx, order, owner, presigned(owner));
    await sendAtomic(
      ctx,
      wallet,
      owner,
      presignCalls(await contractsOf(ctx), order, uid),
    ).catch((cause: unknown) => {
      // The wallet stopped answering for the batch, which may still land and
      // arm the order: the caller follows it by its uid.
      if (!(cause instanceof WaitForCallsStatusTimeoutError)) throw cause;
    });
    return uid;
  }
  await assertWalletChain(ctx.network);
  const { vaultRelayer } = await contractsOf(ctx);
  const client = getPublicClient(ctx.network.id);
  const allowance = await client.readContract({
    address: order.sellToken,
    abi: erc20Abi,
    functionName: 'allowance',
    args: [owner, vaultRelayer],
  });
  if (allowance < order.sellAmount) {
    const hash = await wallet.writeContract({
      address: order.sellToken,
      abi: erc20Abi,
      functionName: 'approve',
      args: [vaultRelayer, order.sellAmount],
      account: owner,
      chain: ctx.network,
    });
    await client.waitForTransactionReceipt({ hash });
  }
  const signature = await wallet.signTypedData({
    account: owner,
    domain: orderDomain(ctx.network.id, ctx.swap.settlement),
    types: ORDER_TYPES,
    primaryType: 'Order',
    message: order,
  });
  // Approved and signed: an order the book took without answering can fill,
  // and its uid does not depend on the answer. Only a refusal means no order.
  return submit(ctx, order, owner, { scheme: 'eip712', signature }).catch(
    (cause: unknown) => {
      if (!postMayHaveLanded(cause)) throw cause;
      console.error('[swap] order post unanswered; following its uid', cause);
      return orderUid(order, owner, ctx.network.id, ctx.swap.settlement);
    },
  );
};

/** `presign` carries the owner as its signature; `setPreSignature` arms it. */
const presigned = (owner: Address) => ({
  scheme: 'presign' as const,
  signature: owner,
});

const CAPABILITIES_TIMEOUT_MS = 5_000;

/**
 * EIP-5792: the wallet runs a call batch atomically as the EOA itself, so
 * `release` still credits the buyer. `ready` means after a one-time EIP-7702
 * upgrade prompt (MetaMask). Wallets without EIP-5792 reject the method.
 */
const canBatchAtomically = async (
  wallet: WalletClient,
  account: Address,
  chainId: number,
) => {
  // A wallet that never answers must not hold the release: no batching then.
  const capabilities = await Promise.race([
    wallet.getCapabilities({ account, chainId }),
    new Promise<null>((resolve) =>
      setTimeout(() => resolve(null), CAPABILITIES_TIMEOUT_MS),
    ),
  ]).catch(() => null);
  const status = capabilities?.atomic?.status;
  return status === 'supported' || status === 'ready';
};

const sendAtomic = async (
  ctx: SwapContext,
  wallet: WalletClient,
  account: Address,
  calls: AaCall[],
) => {
  await assertWalletChain(ctx.network);
  const { id } = await wallet.sendCalls({
    account,
    chain: ctx.network,
    calls,
    forceAtomic: true,
  });
  const result = await wallet.waitForCallsStatus({ id });
  if (result.status !== 'success') {
    throw new Error(`Batched calls failed: ${id}`);
  }
  // EIP-5792 returns receipts on success; without one the limit read just skips its block floor.
  return result.receipts?.at(-1)?.blockNumber ?? 0n;
};

const eoa = async () => {
  const wallet = await getWalletClient();
  // Same account as `getContract`: the one wagmi connected.
  const account = wallet?.account?.address;
  if (!wallet || !account) throw new Error('Wallet not connected');
  return { wallet, account };
};

/** The order domain pins the chain; a wallet on another chain must not sign. */
const assertWalletChain = async (network: NetworkConfig) => {
  const { wallet } = await eoa();
  if ((await wallet.getChainId()) !== network.id) {
    throw new Error(`Wallet is not on ${network.name}`);
  }
};

/**
 * The Pix is already paid, so a swap failure must never block the release:
 * log it and fall back to delivering BRZ, which the UI then offers to re-quote.
 */
const deliverBrzOnly = (step: string) => (cause: unknown) => {
  console.error(
    `[swap] ${step} failed; delivering the escrow token only`,
    cause,
  );
  return null;
};
