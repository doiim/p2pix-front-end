import { Address } from 'viem';

export type UnreleasedLock = {
  lockID: bigint;
  sellerAddress: Address;
  tokenAddress: Address;
  /** The only account `release` pays; the Pix charge is for this account alone. */
  buyerAddress: Address;
  amount: number;
  /** The same amount in the token's base units, exact. */
  amountWei: bigint;
  /** In the contract's own block count (`block.number` on its chain). */
  expirationBlock: bigint;
};
