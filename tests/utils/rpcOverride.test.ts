import { describe, expect, it } from 'vitest';
import { parseRpcUrl } from '@/utils/rpcOverride';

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
  ])('rejects %s', (value) => {
    expect(parseRpcUrl(value)).toBeNull();
  });
});
