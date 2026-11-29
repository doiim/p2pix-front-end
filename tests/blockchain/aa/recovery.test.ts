import { describe, expect, it, vi } from 'vitest';
import { hexToBytes, type Address, type PublicClient } from 'viem';
import { mainnet, sepolia } from 'viem/chains';
import {
  encodeBackupUserHandle,
  KERNEL_WEBAUTHN_VALIDATOR,
} from '@doiim/passkeys/smart-account';
import {
  createRecoveryContext,
  loginWithBackupPasskey,
} from '@/blockchain/aa/recovery';
import { Networks } from '@/config/networks';

const ACCOUNT: Address = '0x1111111111111111111111111111111111111111';
const OTHER_ACCOUNT: Address = '0x2222222222222222222222222222222222222222';
const SEPOLIA = Networks.find((network) => network.id === sepolia.id);

type Point = readonly [bigint, bigint];

// A real WebAuthn assertion signed once by P-256 private key 0x11…11, with a
// high-s (s > n/2) DER signature. The login recovers two candidate keys from
// it: KEY, derived from the private key, and TWIN, the other y-parity of R.
const ASSERTION = {
  authenticatorData:
    '0x49960de5880e8c687434170f6476605b8fe4aeb9a28632c7995cf3ba831d97630500000000',
  clientDataJSON:
    '0x7b2274797065223a22776562617574686e2e676574222c226368616c6c656e6765223a22636d566a62335a6c636e6b746447567a6441222c226f726967696e223a22687474703a2f2f6c6f63616c686f73743a33303030222c2263726f73734f726967696e223a66616c73657d',
  signature:
    '0x3046022100f9b38c43d534e87c5f30a6a8b450f8a9231a82e5849bebbb5052b3f837d81a8002210091ab6a12f26725b075d87280d2a2a92b7b1baacaa35f1923ea4c79fc9df4f35e',
} as const;
const KEY: Point = [
  0x0217e617f0b6443928278f96999e69a23a4f2c152bdf6d6cdf66e5b80282d4edn,
  0x194a7debcb97712d2dda3ca85aa8765a56f45fc758599652f2897c65306e5794n,
];
const TWIN: Point = [
  0xa463d9f614961eea68cb07178c590d5fcc1ae5dcc2d91a521e500afaafba896cn,
  0x6df5c7237b82d338ba16b38517d399e1eb109213fa5d728f6efefb0d93329187n,
];
// Another passkey's key: the P-256 generator (private key 1).
const FOREIGN: Point = [
  0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296n,
  0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5n,
];

// The authenticator is the boundary: it returns the fixed assertion, with the
// userHandle naming the account (and chain) the backup was registered for.
const signIn = (chainId: number) => {
  vi.stubGlobal('PublicKeyCredential', class {});
  Object.defineProperty(navigator, 'credentials', {
    configurable: true,
    value: {
      get: async () => ({
        rawId: new Uint8Array([1, 2, 3]).buffer,
        response: {
          authenticatorData: hexToBytes(ASSERTION.authenticatorData),
          clientDataJSON: hexToBytes(ASSERTION.clientDataJSON),
          signature: hexToBytes(ASSERTION.signature),
          userHandle: encodeBackupUserHandle({ address: ACCOUNT, chainId }),
        },
      }),
    },
  });
  return loginWithBackupPasskey();
};

// The RPC is the boundary: a deployed Kernel account with the backup validator
// granted `execute`, and the validator's per-account key slot. Any other read
// fails the test, so a read of the wrong slot cannot pass by accident.
const fakeClient = (stored: Record<Address, Point> | Error) => {
  const getCode = vi.fn(async () => '0x01');
  const readContract = vi.fn(
    async ({
      address,
      functionName,
      args,
    }: {
      address: Address;
      functionName: string;
      args: readonly unknown[];
    }) => {
      if (address === ACCOUNT && functionName === 'isAllowedSelector') {
        return true;
      }
      if (
        address === KERNEL_WEBAUTHN_VALIDATOR &&
        functionName === 'webAuthnValidatorStorage'
      ) {
        if (stored instanceof Error) throw stored;
        // An account with no backup reads as the zero point.
        return stored[args[0] as Address] ?? [0n, 0n];
      }
      throw new Error(`unexpected read: ${functionName} on ${address}`);
    },
  );
  const client = { getCode, readContract };
  return client as typeof client & PublicClient;
};

const recover = async (client: PublicClient, chainId: number = sepolia.id) => {
  if (!SEPOLIA) throw new Error('Sepolia is not configured');
  return createRecoveryContext(SEPOLIA, client, await signIn(chainId));
};

describe('createRecoveryContext', () => {
  it.each([
    ['the signing key', KEY],
    ['the other candidate', TWIN],
  ])('accepts the backup installed with %s', async (_, point) => {
    const context = await recover(fakeClient({ [ACCOUNT]: point }));

    expect(context.account.address).toBe(ACCOUNT);
  });

  it.each([
    ['only x', [KEY[0], FOREIGN[1]]],
    ['only y', [FOREIGN[0], KEY[1]]],
  ] as const)(
    'refuses a stored key that matches %s',
    async (_, point: Point) => {
      await expect(recover(fakeClient({ [ACCOUNT]: point }))).rejects.toThrow(
        'Esta passkey não é o backup atual desta conta',
      );
    },
  );

  it('checks the account the userHandle names, not the one holding the key', async () => {
    const client = fakeClient({ [ACCOUNT]: FOREIGN, [OTHER_ACCOUNT]: KEY });

    await expect(recover(client)).rejects.toThrow(
      'Esta passkey não é o backup atual desta conta',
    );
  });

  it('never accepts the zero point', async () => {
    await expect(recover(fakeClient({}))).rejects.toThrow(
      'Esta passkey não é o backup atual desta conta',
    );
  });

  it('fails closed with the RPC error when the key slot cannot be read', async () => {
    const outage = new Error('rpc down');

    await expect(recover(fakeClient(outage))).rejects.toBe(outage);
  });

  it('refuses a passkey registered on another chain before any read', async () => {
    const client = fakeClient({ [ACCOUNT]: KEY });

    await expect(recover(client, mainnet.id)).rejects.toThrow(
      'Esta passkey foi registrada em outra rede',
    );
    expect(client.getCode).not.toHaveBeenCalled();
    expect(client.readContract).not.toHaveBeenCalled();
  });
});
