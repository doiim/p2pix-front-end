import { getContract, getPublicClient } from './provider';
import { p2pixOn } from './events';
import {
  encodeErrorResult,
  parseEther,
  toHex,
  ChainContract,
  erc20Abi,
} from 'viem';
import { safeTransferLibAbi } from './abi';
import { causeChain, revertDataCandidates } from './reputation';
import { useUser } from '@/composables/useUser';
import type { NetworkConfig } from '@/model/NetworkEnum';
import { createParticipant } from '@/utils/bbPay';
import type { Participant } from '@/utils/bbPay';
import type { Address } from 'viem';
import {
  getSender,
  sendContractCalls,
  type ContractCall,
  type Sender,
} from './send';
import { UserFacingError } from '@/utils/walletPrompts';
import { formatTokenAmount } from '@/utils/formatTokenAmount';
import { t } from '@/i18n';

// TransferFromFailed() has no arguments, so its revert data is exactly the
// 4-byte selector (0x7939f424).
const TRANSFER_FROM_FAILED_SELECTOR = encodeErrorResult({
  abi: safeTransferLibAbi,
  errorName: 'TransferFromFailed',
});

// EOA rail: the simulation's ContractFunctionRevertedError. AA rail: the
// bundler error's data.revertData (the calls arrive encoded, without an ABI).
const isTransferFromFailedError = (err: unknown): boolean =>
  causeChain(err, 10)
    .flatMap(revertDataCandidates)
    .some((hex) => hex.toLowerCase() === TRANSFER_FROM_FAILED_SELECTOR);

const getP2PixAddress = (): Address => {
  const user = useUser();
  return (user.network.value.contracts?.p2pix as ChainContract).address;
};

const getSellerToken = (): Address => {
  const user = useUser();
  return user.network.value.tokens[user.selectedToken.value].address;
};

// Reads `network` itself, not the selected one: a query keyed on these
// arguments caches the allowance they name.
const readAllowance = async (
  owner: Address,
  token: Address,
  network: NetworkConfig,
): Promise<bigint> => {
  const p2pix = p2pixOn(network);
  return p2pix.client.readContract({
    address: token,
    abi: erc20Abi,
    functionName: 'allowance',
    args: [owner, p2pix.address],
  });
};

const approveCall = (amount: bigint): ContractCall => ({
  address: getSellerToken(),
  abi: erc20Abi,
  functionName: 'approve',
  args: [getP2PixAddress(), amount],
});

type SellerApproval = { isSmartAccount: boolean; allowance: bigint };

/** What `needsApproval` weighs: the sending rail and its allowance on `network`. */
const readApproval = async (
  sender: Sender,
  token: Address,
  network: NetworkConfig,
): Promise<SellerApproval> => ({
  isSmartAccount: sender.isSmartAccount,
  allowance: await readAllowance(sender.address, token, network),
});

/**
 * Whether selling `offer` takes an approve transaction of its own: only a
 * regular wallet whose allowance falls short. The smart account batches the
 * approval into the deposit's UserOperation.
 */
const needsApproval = (approval: SellerApproval, offer: bigint): boolean =>
  !approval.isSmartAccount && approval.allowance < offer;

/**
 * Records the offer and refuses one above the depositing account's balance,
 * before any prompt. On the smart-account rail the approval is batched into
 * the deposit's own UserOperation; the regular-wallet path sends its own
 * approval transaction here, which must succeed before the deposit.
 */
const approveTokens = async (participant: Participant): Promise<void> => {
  const user = useUser();
  user.setSeller(participant);

  const offer = parseEther(participant.offer.toString());
  const sender = await getSender();
  const balance = await getPublicClient().readContract({
    address: getSellerToken(),
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [sender.address],
  });
  // 18 decimals: the offer is parsed with `parseEther` as well. Right only
  // while every configured token is 18-decimal (BRZ and BRLA both are).
  if (balance < offer) {
    const symbol = user.selectedToken.value;
    throw new UserFacingError(
      t('sell.err.balance', {
        symbol,
        balance: formatTokenAmount(balance, 18),
      }),
    );
  }
  const approval = await readApproval(
    sender,
    getSellerToken(),
    user.network.value,
  );
  if (!needsApproval(approval, offer)) return;

  const { success, receipt } = await sendContractCalls(sender, [
    approveCall(offer),
  ]);
  if (!success) {
    throw new UserFacingError(
      t('sell.err.approvalFailed', { txHash: receipt.transactionHash }),
    );
  }
};

const addDeposit = async (): Promise<unknown> => {
  const sender = await getSender();
  const { address, abi } = await getContract();
  const user = useUser();

  // `seller` starts as an empty object (useUser), not null.
  if (!user.seller.value.offer)
    throw new UserFacingError(t('sell.err.offerAmount'));
  const offer = parseEther(user.seller.value.offer.toString());
  const token = getSellerToken();

  const sellerId = await createParticipant(user.seller.value);
  user.setSellerId(sellerId.id);
  if (!sellerId.id) {
    throw new UserFacingError(t('sell.err.registerSeller'));
  }

  const depositCall: ContractCall = {
    address,
    // SafeTransferLib's errors are not in the P2Pix ABI; with them the
    // wallet rail's simulation decodes a failed `transferFrom` by name.
    abi: [...abi, ...safeTransferLibAbi],
    functionName: 'deposit',
    args: [
      sender.chainId + '-' + sellerId.id,
      toHex('', { size: 32 }),
      token,
      offer,
      true,
    ],
  };

  // One UserOperation for both calls: the deposit would revert on its own if
  // the allowance were granted in a separate operation that lands later. A
  // regular wallet already approved in its own step (approveTokens).
  const calls =
    sender.isSmartAccount &&
    (await readAllowance(sender.address, token, user.network.value)) < offer
      ? [approveCall(offer), depositCall]
      : [depositCall];

  // `deposit` pulls the offer with `transferFrom` inside the contract.
  const { success, receipt } = await sendContractCalls(sender, calls, {
    outflow: { token, amount: offer },
  }).catch((cause: unknown) => {
    // SafeTransferLib swallows the token's own revert: the cause can be the
    // balance, the allowance or the token refusing the account.
    throw isTransferFromFailedError(cause)
      ? new UserFacingError(
          t('sell.err.transferFailed', { token: user.selectedToken.value }),
          { cause },
        )
      : cause;
  });
  if (!success) {
    throw new UserFacingError(
      t('sell.err.depositFailed', { txHash: receipt.transactionHash }),
    );
  }
  return receipt;
};

export { approveTokens, addDeposit, needsApproval, readApproval };
