import type { NetworkConfig } from '@/model/NetworkEnum';

// The RPC the user chose for one chain, kept in this browser only.
const rpcKey = (chainId: number) => `p2pix.rpc.${chainId}`;

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** An RPC address the app accepts: https, or plain http on this machine. */
export const parseRpcUrl = (value: string): string | null => {
  try {
    const url = new URL(value.trim());
    const allowed =
      url.protocol === 'https:' ||
      (url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname));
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

export const saveRpcOverride = (chainId: number, url: string): void =>
  localStorage.setItem(rpcKey(chainId), url);

export const clearRpcOverride = (chainId: number): void =>
  localStorage.removeItem(rpcKey(chainId));

/** The network reading through the user's RPC instead of the app's, when one is stored. */
export const withRpcOverride = (network: NetworkConfig): NetworkConfig => {
  const url = loadRpcOverride(network.id);
  return url
    ? { ...network, rpcUrls: { ...network.rpcUrls, default: { http: [url] } } }
    : network;
};

/**
 * The chain id `url` answers `eth_chainId` with, or null when it does not
 * answer one in time.
 */
export const readRpcChainId = async (url: string): Promise<number | null> => {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'eth_chainId',
        params: [],
      }),
      signal: AbortSignal.timeout(8000),
    });
    const body: unknown = await response.json();
    const result =
      typeof body === 'object' && body !== null && 'result' in body
        ? body.result
        : undefined;
    return typeof result === 'string' && /^0x[0-9a-f]+$/i.test(result)
      ? Number(result)
      : null;
  } catch {
    return null;
  }
};
