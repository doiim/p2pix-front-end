import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sepolia } from 'viem/chains';
import type { NetworkConfig } from '@/model/NetworkEnum';
import {
  clearRpcOverride,
  loadRpcOverride,
  parseRpcUrl,
  saveRpcOverride,
  withRpcOverride,
} from '@/utils/rpcOverride';

describe('parseRpcUrl', () => {
  it.each([
    'https://node.example',
    'https://node.example/v1/key',
    'http://localhost:8545',
    'http://127.0.0.1:8545',
    'http://2130706433:8545',
  ])('accepts %s', (value) => {
    expect(parseRpcUrl(value)).not.toBeNull();
  });

  it.each([
    'javascript:alert(1)',
    'data:text/plain,x',
    'blob:https://node.example/123',
    'file:///etc/passwd',
    'ftp://node.example',
    'http://localhost.evil.com',
    'http://127.0.0.1.evil.com',
    'http://0.0.0.0',
    // CSP cannot list an IPv6 literal in connect-src: localhost is the way in.
    'http://[::1]:8545',
    'https://[2001:db8::1]:8545',
    'https://user:pass@node.example',
    'http://user:pass@localhost:8545',
  ])('rejects %s', (value) => {
    expect(parseRpcUrl(value)).toBeNull();
  });
});

describe('withRpcOverride', () => {
  const network = {
    ...sepolia,
    tokens: {},
    subgraphUrls: [],
  } as NetworkConfig;

  let stored: Map<string, string>;

  beforeEach(() => {
    stored = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
      removeItem: (key: string) => void stored.delete(key),
      clear: () => stored.clear(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads the stored RPC for that chain', () => {
    expect(saveRpcOverride(network.id, 'https://node.example/')).toBe(true);
    const overridden = withRpcOverride(network);
    expect(overridden.rpcUrls.default.http).toEqual(['https://node.example/']);
    expect(network.rpcUrls.default.http).toEqual(
      sepolia.rpcUrls.default.http,
    );
    expect(overridden).not.toBe(network);
  });

  it('keeps the network intact when the stored address is not accepted', () => {
    localStorage.setItem('p2pix.rpc.11155111', 'http://[::1]:8545');
    expect(loadRpcOverride(network.id)).toBeNull();
    expect(withRpcOverride(network)).toBe(network);
  });
});

describe('storage failures', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports a failed save instead of throwing', () => {
    vi.stubGlobal('localStorage', {
      setItem: () => {
        throw new Error('blocked');
      },
    });
    expect(saveRpcOverride(1, 'https://node.example')).toBe(false);
  });

  it('reports a failed clear instead of throwing', () => {
    vi.stubGlobal('localStorage', {
      removeItem: () => {
        throw new Error('blocked');
      },
    });
    expect(clearRpcOverride(1)).toBe(false);
  });
});
