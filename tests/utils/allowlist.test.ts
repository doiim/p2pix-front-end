import { describe, expect, it } from 'vitest';
import { concat, keccak256, pad, zeroHash, type Address, type Hex } from 'viem';
import {
  allowlistProof,
  allowlistRoot,
  verifyAllowlistProof,
} from '@/utils/allowlist';

const buyer = (n: number): Address => `0x${n.toString(16).padStart(40, '0')}`;
const leaf = (address: Address): Hex => pad(address, { size: 32 });
// OpenZeppelin's commutative pair hash, written out again on purpose.
const pair = (a: Hex, b: Hex): Hex =>
  keccak256(concat(a < b ? [a, b] : [b, a]));

const A = buyer(0xa1);
const B = buyer(0xb2);
const C = buyer(0xc3);
const D = buyer(0xd4);
const E = buyer(0xe5);
const OUTSIDER = buyer(0xff);

describe('allowlistRoot', () => {
  it('is zero for an empty list', () => {
    expect(allowlistRoot([])).toBe(zeroHash);
  });

  it('pairs a lone buyer with the zero leaf, so the proof is never empty', () => {
    expect(allowlistRoot([A])).toBe(pair(zeroHash, leaf(A)));
    expect(allowlistProof([A], A)).toEqual([zeroHash]);
  });

  it('hashes two buyers as one sorted pair of unhashed leaves', () => {
    expect(allowlistRoot([A, B])).toBe(pair(leaf(A), leaf(B)));
  });

  it('carries an odd leaf up unchanged', () => {
    expect(allowlistRoot([A, B, C])).toBe(
      pair(pair(leaf(A), leaf(B)), leaf(C)),
    );
  });

  it('does not depend on order, case or repeats', () => {
    const upper = `0x${A.slice(2).toUpperCase()}` as Address;
    expect(allowlistRoot([C, upper, B, B])).toBe(allowlistRoot([A, B, C]));
  });
});

describe('allowlistProof and verifyAllowlistProof', () => {
  it.each([
    ['one buyer', [A]],
    ['two buyers', [A, B]],
    ['three buyers', [A, B, C]],
    ['five buyers', [A, B, C, D, E]],
  ])('proves every member of a list of %s', (_, list) => {
    const root = allowlistRoot(list);
    list.forEach((member) => {
      const proof = allowlistProof(list, member);
      expect(proof).not.toBeNull();
      expect(verifyAllowlistProof(root, proof ?? [], member)).toBe(true);
    });
  });

  it('has no proof for an address outside the list', () => {
    expect(allowlistProof([A, B, C], OUTSIDER)).toBeNull();
  });

  it("does not verify another member's proof, another root or no proof", () => {
    const list = [A, B, C, D, E];
    const root = allowlistRoot(list);
    const proofOfA = allowlistProof(list, A) ?? [];

    expect(verifyAllowlistProof(root, proofOfA, OUTSIDER)).toBe(false);
    expect(verifyAllowlistProof(allowlistRoot([A, B]), proofOfA, A)).toBe(
      false,
    );
    expect(verifyAllowlistProof(root, [], A)).toBe(false);
  });

  it('verifies a root and a proof written in upper case', () => {
    const list = [A, B, C];
    const upper = (hex: Hex): Hex => `0x${hex.slice(2).toUpperCase()}`;
    const proof = (allowlistProof(list, B) ?? []).map(upper);

    expect(verifyAllowlistProof(upper(allowlistRoot(list)), proof, B)).toBe(
      true,
    );
  });
});
