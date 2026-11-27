import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  encodeFunctionData,
  erc20Abi,
  parseEther,
  type Address,
  type ChainContract,
} from 'viem';

const {
  getActiveAaContext,
  sendAaOperation,
  getContract,
  getPublicClient,
  createParticipant,
} = vi.hoisted(() => ({
  getActiveAaContext: vi.fn(),
  sendAaOperation: vi.fn(),
  getContract: vi.fn(),
  getPublicClient: vi.fn(),
  createParticipant: vi.fn(),
}));

vi.mock('@/blockchain/aa/operations', () => ({
  getActiveAaContext,
  sendAaOperation,
}));
vi.mock('@/blockchain/provider', () => ({ getContract, getPublicClient }));
// The seller's registration is an HTTP call to the API.
vi.mock('@/utils/bbPay', () => ({ createParticipant }));

import { sendContractCalls, type Sender } from '@/blockchain/send';
import { addDeposit, approveTokens } from '@/blockchain/sellerMethods';
import { p2PixAbi } from '@/blockchain/abi';
import { useUser } from '@/composables/useUser';

const ACCOUNT: Address = '0x1111111111111111111111111111111111111111';
const OTHER: Address = '0x2222222222222222222222222222222222222222';
const TOKEN: Address = '0x3333333333333333333333333333333333333333';

const calls = [
  {
    address: TOKEN,
    abi: erc20Abi,
    functionName: 'approve',
    args: [OTHER, 1n],
  },
];

// A sale of 20 on the selected network, whose token and P2Pix contract it approves.
const offer = parseEther('20');
const sale = {
  offer: '20',
  chainID: 1,
  identification: '12345678901',
  accountType: '1',
  account: '1',
  branch: '1',
};
const network = useUser().network.value;
const p2pix = (network.contracts?.p2pix as ChainContract).address;
const token = network.tokens[useUser().selectedToken.value].address;
const allowanceIs = (allowance: bigint) =>
  getPublicClient.mockReturnValue({
    readContract: vi.fn().mockResolvedValue(allowance),
  });

const from = (overrides: Partial<Sender> = {}): Sender => ({
  address: ACCOUNT,
  isSmartAccount: true,
  chainId: 1,
  ...overrides,
});

beforeEach(() => {
  vi.resetAllMocks();
});

describe('sendContractCalls on the smart-account rail', () => {
  const aaOn = (chainId: number, address: Address = ACCOUNT) =>
    getActiveAaContext.mockResolvedValue({
      account: { address },
      network: { id: chainId },
    });

  it('sends when network and account are the ones the calls were built for', async () => {
    aaOn(1);
    sendAaOperation.mockResolvedValue({ success: true, receipt: {}, logs: [] });

    const result = await sendContractCalls(from(), calls);

    expect(result.success).toBe(true);
    expect(sendAaOperation).toHaveBeenCalledOnce();
  });

  it('refuses after a network switch', async () => {
    aaOn(2);

    await expect(sendContractCalls(from(), calls)).rejects.toThrow(
      'A conta ou a rede mudou; tente novamente',
    );
    expect(sendAaOperation).not.toHaveBeenCalled();
  });

  it('refuses after an account switch', async () => {
    aaOn(1, OTHER);

    await expect(sendContractCalls(from(), calls)).rejects.toThrow(
      'A conta ou a rede mudou; tente novamente',
    );
    expect(sendAaOperation).not.toHaveBeenCalled();
  });

  it('selling sends no approve of its own and batches one for exactly the offer into the deposit', async () => {
    aaOn(1);
    allowanceIs(0n);
    sendAaOperation.mockResolvedValue({ success: true, receipt: {}, logs: [] });
    getContract.mockResolvedValue({ address: p2pix, abi: p2PixAbi });
    createParticipant.mockResolvedValue({ id: '42' });

    await approveTokens(sale);
    expect(sendAaOperation).not.toHaveBeenCalled();

    await addDeposit();
    expect(sendAaOperation).toHaveBeenCalledOnce();
    const batch = sendAaOperation.mock.calls[0][1];
    expect(batch).toHaveLength(2);
    expect(batch[0]).toEqual({
      to: token,
      value: 0n,
      data: encodeFunctionData({
        abi: erc20Abi,
        functionName: 'approve',
        args: [p2pix, offer],
      }),
    });
  });
});

describe('sendContractCalls on the regular-wallet rail', () => {
  // `replacement` is what the wallet did to the pending transaction, as viem reports it.
  const walletOn = (
    walletChain: number,
    clientChain: number,
    replacement?: 'repriced' | 'replaced' | 'cancelled',
  ) => {
    const wallet = {
      chain: { id: walletChain },
      writeContract: vi.fn().mockResolvedValue('0xhash'),
    };
    getActiveAaContext.mockResolvedValue(null);
    getContract.mockResolvedValue({
      wallet,
      account: ACCOUNT,
      client: {
        chain: { id: clientChain },
        // As viem does: the simulated call is the request the wallet writes.
        simulateContract: vi.fn(async (call: object) => ({ request: call })),
        waitForTransactionReceipt: vi.fn(
          async (args: { onReplaced: (r: { reason: string }) => void }) => {
            if (replacement) args.onReplaced({ reason: replacement });
            return { status: 'success', logs: [] };
          },
        ),
      },
    });
    return wallet;
  };

  it('writes when both clients sit on the pinned chain', async () => {
    const wallet = walletOn(1, 1);

    const result = await sendContractCalls(
      from({ isSmartAccount: false }),
      calls,
    );

    expect(result.success).toBe(true);
    expect(wallet.writeContract).toHaveBeenCalledOnce();
  });

  it.each([
    [2, 2],
    [1, 2],
    [2, 1],
  ])(
    'refuses with wallet on %i and reads on %i',
    async (walletChain, clientChain) => {
      const wallet = walletOn(walletChain, clientChain);

      await expect(
        sendContractCalls(from({ isSmartAccount: false }), calls),
      ).rejects.toThrow('A conta ou a rede mudou; tente novamente');
      expect(wallet.writeContract).not.toHaveBeenCalled();
    },
  );

  it('counts a speed-up as the same send', async () => {
    walletOn(1, 1, 'repriced');

    const result = await sendContractCalls(
      from({ isSmartAccount: false }),
      calls,
    );

    expect(result.success).toBe(true);
  });

  it('reports a transaction replaced by another one as not sent, and stops there', async () => {
    const wallet = walletOn(1, 1, 'replaced');

    const result = await sendContractCalls(from({ isSmartAccount: false }), [
      ...calls,
      ...calls,
    ]);

    expect(result.success).toBe(false);
    expect(wallet.writeContract).toHaveBeenCalledOnce();
  });

  it('selling with an allowance short of the offer approves exactly the offer', async () => {
    const wallet = walletOn(1, 1);
    allowanceIs(offer - 1n);

    await approveTokens(sale);

    expect(wallet.writeContract).toHaveBeenCalledOnce();
    expect(wallet.writeContract).toHaveBeenCalledWith(
      expect.objectContaining({
        address: token,
        functionName: 'approve',
        args: [p2pix, offer],
      }),
    );
  });

  it.each([
    ['equal to', offer],
    ['above', offer + 1n],
  ])(
    'selling with an allowance %s the offer sends no approve',
    async (_, allowance) => {
      const wallet = walletOn(1, 1);
      allowanceIs(allowance);

      await approveTokens(sale);

      expect(wallet.writeContract).not.toHaveBeenCalled();
    },
  );

  it('names a cancel in the wallet as one', async () => {
    walletOn(1, 1, 'cancelled');

    await expect(
      sendContractCalls(from({ isSmartAccount: false }), calls),
    ).rejects.toThrow('Transação cancelada na carteira.');
  });
});
