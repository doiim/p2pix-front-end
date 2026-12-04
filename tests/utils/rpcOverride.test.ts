import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearRpcOverride,
  parseRpcUrl,
  saveRpcOverride,
} from '@/utils/rpcOverride';

describe('parseRpcUrl', () => {
  it.each([
    'https://node.example',
    'https://node.example/v1/key',
    'http://localhost:8545',
    'http://127.0.0.1:8545',
    'http://[::1]:8545',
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
    'https://user:pass@node.example',
    'http://user:pass@localhost:8545',
  ])('rejects %s', (value) => {
    expect(parseRpcUrl(value)).toBeNull();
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
