import { createPublicClient, http } from 'viem';
import type { NetworkConfig } from '@/model/NetworkEnum';

// The RPC the user chose for one chain, kept in this browser only.
const rpcKey = (chainId: number) => `p2pix.rpc.${chainId}`;

// A host name only: CSP has no syntax for an IPv6 literal, so a `[::1]` URL
// cannot be listed in `connect-src` and its reads would be refused. `localhost`
// resolves to loopback and is listable; a DNS name works too.
const LOCAL_HOSTS: Record<string, true> = {
  localhost: true,
  '127.0.0.1': true,
};

/** An RPC address the app accepts: https, or plain http on this machine. */
export const parseRpcUrl = (value: string): string | null => {
  try {
    const url = new URL(value);
    if (url.username || url.password) return null;
    // `connect-src` has no IPv6 literal syntax: the read would be refused.
    if (url.hostname.startsWith('[')) return null;
    const allowed =
      url.protocol === 'https:' ||
      (url.protocol === 'http:' && LOCAL_HOSTS[url.hostname]);
    return allowed ? url.href : null;
  } catch {
    return null;
  }
};

/** The stored RPC for `chainId`, or null when none or not a valid address. */
export const loadRpcOverride = (chainId: number): string | null => {
  try {
    const raw = localStorage.getItem(rpcKey(chainId));
    return raw ? parseRpcUrl(raw) : null;
  } catch {
    return null;
  }
};

export const saveRpcOverride = (chainId: number, url: string): boolean => {
  try {
    localStorage.setItem(rpcKey(chainId), url);
    return true;
  } catch {
    return false;
  }
};

export const clearRpcOverride = (chainId: number): boolean => {
  try {
    localStorage.removeItem(rpcKey(chainId));
    return true;
  } catch {
    return false;
  }
};

/** The network reading through the user's RPC instead of the app's, when one is stored. */
export const withRpcOverride = (network: NetworkConfig): NetworkConfig => {
  const url = loadRpcOverride(network.id);
  return url
    ? { ...network, rpcUrls: { ...network.rpcUrls, default: { http: [url] } } }
    : network;
};

/**
 * The chain id `url` answers, or null when the real transport fails. The two
 * concurrent calls exercise the batch path the app's transports use.
 */
export const readRpcChainId = async (url: string): Promise<number | null> => {
  try {
    const client = createPublicClient({
      transport: http(url, { timeout: 8000, retryCount: 0, batch: true }),
    });
    const [chainId] = await Promise.all([
      client.getChainId(),
      client.getBlockNumber(),
    ]);
    return chainId;
  } catch {
    return null;
  }
};
