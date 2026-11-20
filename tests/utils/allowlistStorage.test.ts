import { afterEach, describe, expect, it, vi } from 'vitest';
import { zeroAddress, type Address } from 'viem';
import { allowlistRoot } from '@/utils/allowlist';
import {
  MAX_NICKNAME_LENGTH,
  parseAllowlistFile,
  readReceivedAllowlists,
  toAllowlistFile,
  writeReceivedAllowlists,
} from '@/utils/allowlistStorage';

const SELLER: Address = '0x1111111111111111111111111111111111111111';
const A: Address = '0x00000000000000000000000000000000000000a1';
const B: Address = '0x00000000000000000000000000000000000000b2';

const file = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    ...toAllowlistFile(42161, SELLER, [
      { address: A, nickname: 'Marina' },
      { address: B },
    ]),
    ...over,
  });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('parseAllowlistFile', () => {
  it('reads back the file the page downloads', () => {
    expect(parseAllowlistFile(file())).toEqual(
      toAllowlistFile(42161, SELLER, [
        { address: A, nickname: 'Marina' },
        { address: B },
      ]),
    );
  });

  it('recomputes the root instead of trusting the one written in the file', () => {
    const parsed = parseAllowlistFile(file({ root: `0x${'ab'.repeat(32)}` }));
    expect(parsed?.root).toBe(allowlistRoot([A, B]));
  });

  it('drops the zero address, which would hide behind the lone-buyer leaf', () => {
    const parsed = parseAllowlistFile(
      file({ entries: [{ address: zeroAddress }, { address: B }] }),
    );
    expect(parsed?.entries).toEqual([{ address: B }]);
    expect(parsed?.root).toBe(allowlistRoot([B]));
  });

  it.each([[undefined], [2], ['1']])('refuses version %j', (version) => {
    expect(parseAllowlistFile(file({ version }))).toBeNull();
  });

  it.each([[-1], [0], [1.5], ['42161']])('refuses chainId %j', (chainId) => {
    expect(parseAllowlistFile(file({ chainId }))).toBeNull();
  });

  it('cuts an imported nickname at the length the form accepts', () => {
    const parsed = parseAllowlistFile(
      file({ entries: [{ address: A, nickname: 'x'.repeat(500) }] }),
    );
    expect(parsed?.entries[0]?.nickname).toHaveLength(MAX_NICKNAME_LENGTH);
  });
});

describe('received lists', () => {
  it('belong to the account that imported them', () => {
    // This environment has no usable localStorage; a Map is the smallest stand-in.
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    });
    const received = {
      ...toAllowlistFile(42161, SELLER, [{ address: A }, { address: B }]),
      fileName: 'lista.json',
      importedAt: 1_700_000_000_000,
    };

    expect(writeReceivedAllowlists(A, [received])).toBe(true);

    expect(readReceivedAllowlists(A)).toEqual([received]);
    expect(readReceivedAllowlists(B)).toEqual([]);
  });
});
