import {
  encodeFunctionData,
  formatEther,
  erc20Abi,
  isAddress,
  zeroAddress,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem';

import type { UserOperation } from 'viem/account-abstraction';

import type { TokenEnum } from '@/model/NetworkEnum';
import type { AaCall, AaContext } from './types';
import { waitForUserOperation } from './operations';
import { UserFacingError } from '@/utils/walletPrompts';

const FEE_HEADROOM_BPS = 2_000n;
const BPS_DENOMINATOR = 10_000n;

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

/** One declared token in the account, named by its key in `network.tokens`. */
export type SweepTokenBalance = {
  symbol: TokenEnum;
  address: Address;
  balance: bigint;
  /** Display only; unknown when the token's `decimals()` read fails. */
  decimals?: number;
};

/**
 * Native balance plus every token the network declares, each read with its
 * own decimals: the sweep moves all of them. A token whose balance read fails
 * is left out, so one broken token cannot block the rest, and listed in
 * `skipped`; a failed `decimals()` only affects how the balance is shown.
 */
export const readSweepBalances = async (context: AaContext) => {
  const publicClient = context.account.client as PublicClient;
  const owner = context.account.address;
  const declared = Object.entries(context.network.tokens) as [
    TokenEnum,
    { address: Address },
  ][];
  const [eth, settled] = await Promise.all([
    publicClient.getBalance({ address: owner }),
    Promise.allSettled(
      declared.map(async ([symbol, { address }]) => {
        const [balance, decimals] = await Promise.all([
          publicClient.readContract({
            address,
            abi: erc20Abi,
            functionName: 'balanceOf',
            args: [owner],
          }),
          publicClient
            .readContract({ address, abi: erc20Abi, functionName: 'decimals' })
            .catch(() => undefined),
        ]);
        return { symbol, address, balance, decimals };
      }),
    ),
  ]);
  const tokens: SweepTokenBalance[] = [];
  const skipped: TokenEnum[] = [];
  settled.forEach((result, i) => {
    if (result.status === 'fulfilled') return void tokens.push(result.value);
    skipped.push(declared[i][0]);
    console.error(`[sweep] skipping ${declared[i][0]}`, result.reason);
  });
  return { eth, tokens, skipped };
};

/**
 * The client that sponsors the sweep: only where the network asks for it
 * (`aa.sponsorSweep`) and a sponsorship policy is configured.
 */
const sweepSponsor = (
  context: Pick<AaContext, 'network' | 'sponsoredClient'>,
) =>
  context.network.aa?.sponsorSweep === true
    ? context.sponsoredClient
    : undefined;

/** pt-BR note on who pays the sweep gas for this account. */
export const sweepGasNote = (
  context: Pick<AaContext, 'network' | 'sponsoredClient'>,
): string =>
  sweepSponsor(context)
    ? 'Gas pago pelo P2Pix. Se o patrocínio não estiver disponível, a conta paga com o próprio ETH e uma parte dele fica reservada para a taxa.'
    : 'Gas pago com ETH da própria conta: uma parte do ETH fica reservada para a taxa.';

const sweepCalls = (
  recipient: Address,
  eth: bigint,
  tokens: readonly SweepTokenBalance[],
): AaCall[] => [
  ...tokens
    .filter((token) => token.balance > 0n)
    .map((token) => tokenTransfer(token.address, recipient, token.balance)),
  ...(eth > 0n ? [{ to: recipient, value: eth, data: '0x' as const }] : []),
];

/** Gas the account must hold up front: the UserOp's worst-case cost, plus headroom. */
const gasReserve = (op: UserOperation<'0.7'>): bigint => {
  const gas =
    op.callGasLimit +
    op.verificationGasLimit +
    op.preVerificationGas +
    (op.paymasterVerificationGasLimit ?? 0n) +
    (op.paymasterPostOpGasLimit ?? 0n);
  const cost = gas * op.maxFeePerGas;
  return cost + (cost * FEE_HEADROOM_BPS) / BPS_DENOMINATOR;
};

/**
 * Move all ETH and every declared token of the context's account to
 * `recipient` in one UserOperation. P2Pix pays the gas where it sponsors the
 * sweep and the paymaster accepts the operation; otherwise the account pays
 * in ETH, keeping back the estimated cost. `sponsored` says which it was.
 *
 * Sends the UserOperation itself instead of `sendContractCalls`: the account
 * comes from the backup-passkey login of the recovery screen, not from the
 * active connector, so `getSender` would resolve another account (or none).
 */
export const sweepAccount = async (
  context: AaContext,
  recipient: Address,
): Promise<{ userOpHash: Hex; sponsored: boolean }> => {
  const { eth, tokens, skipped } = await readSweepBalances(context);
  // Sending the rest would leave these tokens behind unnoticed.
  if (skipped.length > 0) {
    throw new UserFacingError(
      `Não foi possível ler o saldo de ${skipped.join(', ')}. Tente novamente.`,
    );
  }
  if (eth === 0n && tokens.every((token) => token.balance === 0n)) {
    throw new UserFacingError('Não há saldo para varrer');
  }

  const calls = sweepCalls(recipient, eth, tokens);
  const offered = sweepSponsor(context);
  // Sponsorship never holds the recovery back. A paymaster that refuses (policy
  // paused or out of funds) says so while the operation is prepared, before
  // anything is sent, so paying with the account's own ETH instead cannot run
  // the calls twice.
  const sponsor = await offered
    ?.prepareUserOperation({ account: context.account, calls })
    .then(
      () => offered,
      (cause: unknown) => {
        console.error(
          '[sweep] sponsorship unavailable; the account pays its own gas',
          cause,
        );
        return undefined;
      },
    );
  const client = sponsor ?? context.selfPayClient;

  const userOpHash = await client.sendUserOperation(
    sponsor
      ? { calls }
      : await selfPayOperation(context, recipient, eth, tokens),
  );
  const receipt = await waitForUserOperation(client, userOpHash);
  if (!receipt.success)
    throw new UserFacingError(`Falha na varredura: ${userOpHash}`);
  return { userOpHash, sponsored: sponsor !== undefined };
};

/**
 * Estimate the full sweep without a paymaster (the account's stub signature
 * covers the backup passkey's on-chain P-256 verification) and leave the
 * reserve behind in ETH. The send keeps the probe's fees: a re-estimate at a
 * higher price could exceed the reserve.
 */
const selfPayOperation = async (
  context: AaContext,
  recipient: Address,
  eth: bigint,
  tokens: readonly SweepTokenBalance[],
) => {
  // Probe with 1 wei: moving the whole balance leaves nothing for the prefund
  // and reverts in simulation; 1 wei keeps the value transfer in the estimate.
  const probe = await context.selfPayClient.prepareUserOperation({
    account: context.account,
    calls: sweepCalls(recipient, eth > 0n ? 1n : 0n, tokens),
  });
  const reserve = gasReserve(probe);
  if (eth <= reserve) {
    throw new UserFacingError(
      `Saldo de ETH insuficiente para o gás: a conta precisa de pelo menos ${formatEther(reserve)} ETH.`,
    );
  }
  return {
    calls: sweepCalls(recipient, eth - reserve, tokens),
    maxFeePerGas: probe.maxFeePerGas,
    maxPriorityFeePerGas: probe.maxPriorityFeePerGas,
  };
};

/** Error message for an unusable sweep destination, or null when it is fine. */
export const validateSweepRecipient = (
  recipient: string,
  ownAddress?: string | null,
): string | null => {
  if (!isAddress(recipient)) return 'Informe um endereço de destino válido.';
  const lower = recipient.toLowerCase();
  if (lower === zeroAddress) {
    return 'O endereço de destino não pode ser o endereço zero.';
  }
  if (ownAddress?.toLowerCase() === lower) {
    return 'O endereço de destino não pode ser a própria conta.';
  }
  return null;
};
