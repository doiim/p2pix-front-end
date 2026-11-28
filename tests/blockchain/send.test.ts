import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  encodeFunctionData,
  RawContractError,
  RpcRequestError,
  erc20Abi,
  getContractError,
  parseEther,
  type Abi,
  type Address,
  type ChainContract,
} from 'viem';
import { getUserOperationError } from 'viem/account-abstraction';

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
const ESCROW: Address = '0x4444444444444444444444444444444444444444';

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
// A symbol no real network uses, so copy that hardcodes a real token fails here.
useUser().setNetwork({
  ...useUser().network.value,
  tokens: { TKN: { address: ESCROW, name: 'Test Token' } },
});
const network = useUser().network.value;
const p2pix = (network.contracts?.p2pix as ChainContract).address;
const token = network.tokens[useUser().selectedToken.value].address;
// The balance guard and the allowance read share one client: answer `balanceOf`
// with a balance that covers the offer, and every other read with `allowance`.
const allowanceIs = (allowance: bigint) =>
  getPublicClient.mockReturnValue({
    readContract: vi.fn(async (args: { functionName: string }) =>
      args.functionName === 'balanceOf' ? offer : allowance,
    ),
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

const sellerSale = {
  offer: '100',
  chainID: 1,
  identification: '00000000000',
  accountType: '',
  account: '',
  branch: '',
};

// Reads answer `balance` for balanceOf and nothing for the allowance.
const readsBalance = (balance: bigint) => {
  const readContract = vi.fn(async (args: { functionName: string }) =>
    args.functionName === 'balanceOf' ? balance : 0n,
  );
  getPublicClient.mockReturnValue({ readContract });
  return readContract;
};

const balanceRead = () =>
  expect.objectContaining({
    address: token,
    functionName: 'balanceOf',
    args: [ACCOUNT],
  });

describe('seller offer on the regular-wallet rail', () => {
  // `simulate` stands for the node's answer to the call's simulation.
  const walletWith = (
    balance: bigint,
    simulate: (call: {
      abi: Abi;
      functionName: string;
      args: readonly unknown[];
    }) => Promise<unknown>,
  ) => {
    const wallet = {
      chain: { id: 1 },
      writeContract: vi.fn().mockResolvedValue('0xhash'),
    };
    const client = {
      chain: { id: 1 },
      simulateContract: vi.fn(simulate),
      waitForTransactionReceipt: vi
        .fn()
        .mockResolvedValue({ status: 'success', logs: [] }),
    };
    getActiveAaContext.mockResolvedValue(null);
    getContract.mockResolvedValue({
      address: OTHER,
      abi: p2PixAbi,
      wallet,
      account: ACCOUNT,
      client,
    });
    return { wallet, client, readContract: readsBalance(balance) };
  };

  it('refuses an offer above the token balance before any prompt', async () => {
    const { wallet, client, readContract } = walletWith(
      parseEther('12.5'),
      async () => ({ request: {} }),
    );

    await expect(approveTokens(sellerSale)).rejects.toThrow(
      'Saldo de TKN insuficiente: você tem 12,50 TKN.',
    );
    expect(readContract).toHaveBeenCalledWith(balanceRead());
    expect(client.simulateContract).not.toHaveBeenCalled();
    expect(wallet.writeContract).not.toHaveBeenCalled();
  });

  it('sends the approval for an offer equal to the token balance', async () => {
    const { wallet } = walletWith(parseEther('100'), async () => ({
      request: {},
    }));

    await approveTokens(sellerSale);

    expect(wallet.writeContract).toHaveBeenCalledOnce();
  });

  it('names a deposit that reverts with TransferFromFailed', async () => {
    // The revert is decoded with the ABI the deposit call carries, as viem does.
    const { wallet } = walletWith(0n, async (call) => {
      throw getContractError(new RawContractError({ data: '0x7939f424' }), {
        abi: call.abi,
        address: OTHER,
        functionName: call.functionName,
        args: call.args,
      });
    });
    createParticipant.mockResolvedValue({ id: '7' });
    useUser().setSeller(sellerSale);

    await expect(addDeposit()).rejects.toThrow(
      'O depósito não conseguiu transferir o TKN (saldo, aprovação ou bloqueio do token).',
    );
    expect(wallet.writeContract).not.toHaveBeenCalled();
  });
});

describe('seller offer on the smart-account rail', () => {
  beforeEach(() => {
    getActiveAaContext.mockResolvedValue({
      account: { address: ACCOUNT },
      network: { id: 1 },
    });
    getContract.mockResolvedValue({ address: OTHER, abi: p2PixAbi });
  });

  it('refuses an offer above the token balance before the batched approval', async () => {
    const readContract = readsBalance(parseEther('12.5'));

    await expect(approveTokens(sellerSale)).rejects.toThrow(
      'Saldo de TKN insuficiente: você tem 12,50 TKN.',
    );
    expect(readContract).toHaveBeenCalledWith(balanceRead());
  });

  it('names a UserOperation that reverts with TransferFromFailed', async () => {
    readsBalance(parseEther('100'));
    // What viem's sendUserOperation throws when the bundler's estimation
    // reverts: the calls arrive encoded (no ABI), so the bytes stay in the
    // bundler error's data.revertData.
    sendAaOperation.mockRejectedValue(
      getUserOperationError(
        new RpcRequestError({
          body: {},
          url: 'https://bundler.invalid',
          error: {
            code: -32521,
            message: 'execution reverted',
            data: { revertData: '0x7939f424' },
          },
        }),
        {
          sender: ACCOUNT,
          nonce: 0n,
          callData: '0x',
          callGasLimit: 0n,
          verificationGasLimit: 0n,
          preVerificationGas: 0n,
          maxFeePerGas: 0n,
          maxPriorityFeePerGas: 0n,
          signature: '0x',
        },
      ),
    );
    createParticipant.mockResolvedValue({ id: '7' });
    useUser().setSeller(sellerSale);

    await expect(addDeposit()).rejects.toThrow(
      'O depósito não conseguiu transferir o TKN (saldo, aprovação ou bloqueio do token).',
    );
  });
});
