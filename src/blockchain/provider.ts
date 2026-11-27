import { p2PixAbi } from './abi';
import {
  getAccount as wagmiGetAccount,
  getPublicClient as wagmiGetPublicClient,
  getWalletClient as wagmiGetWalletClient,
} from '@wagmi/core';
import { reconnectSettled, wagmiConfig } from '@/wallet/wagmi';
import { useUser } from '@/composables/useUser';
import type { NetworkConfig } from '@/model/NetworkEnum';
import type { PublicClient, WalletClient } from 'viem';
import type { ChainContract } from 'viem';

const getUserChainId = () => {
  const user = useUser();
  return (user.network.value as NetworkConfig).id;
};

const getCurrentAccount = () => {
  return wagmiGetAccount(wagmiConfig);
};

// Defaults to the selected chain; pass a chainId to read a specific network
// (a client is bound to one chain and cannot read another).
const getPublicClient = (chainId: number = getUserChainId()): PublicClient => {
  const client = wagmiGetPublicClient(wagmiConfig, { chainId });
  if (!client) throw new Error(`No public client for chain ${chainId}`);
  return client as PublicClient;
};

const getWalletClient = async (): Promise<WalletClient | null> => {
  // after a reload wagmi holds placeholder connections (no getChainId) until
  // the mount-time reconnect ends; a client asked for meanwhile fails
  await reconnectSettled();
  try {
    const chainId = getUserChainId();
    return (await wagmiGetWalletClient(wagmiConfig, {
      chainId,
    })) as WalletClient;
  } catch (error) {
    console.error('[provider] wallet client unavailable', error);
    return null;
  }
};

const getContract = async (onlyRpcProvider = false) => {
  const client = getPublicClient();
  const user = useUser();
  const address = (user.network.value.contracts?.p2pix as ChainContract)
    .address;
  const abi = p2PixAbi;
  const wallet = onlyRpcProvider ? null : await getWalletClient();

  if (!client) {
    throw new Error('Public client not initialized');
  }

  // The account wagmi connected, the same the screen shows (`useWalletAddress`);
  // a fresh `eth_accounts` can name another one right after a switch in the wallet.
  const account = wallet?.account?.address ?? null;

  return { address, abi, client, wallet, account };
};

export { getCurrentAccount, getPublicClient, getWalletClient, getContract };
