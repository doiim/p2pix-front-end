import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  chargeRefusal,
  clearSolicitation,
  createSolicitation,
  getSolicitation,
  loadSolicitation,
  nextFailedReads,
  NO_FAILED_READS,
  saveSolicitation,
  type ReleaseStatus,
} from '@/utils/bbPay';

const RAW_PROOF = {
  recipient: '0x8963e134e6d22ee9a26ac62a99964ab391ead816',
  attestor: '0x0DE886e31723e64Aa72e51977B14475fB66a9f72',
  data: '{"amount":"100","payee":"101"}',
  timestamp: 1766377317483,
  additionParams: '{"algorithmType":"proxytls"}',
  attConditions: '',
  signature: `0x${'ab'.repeat(65)}`,
  taskId: `0x${'cd'.repeat(32)}`,
};

const answer = (status: number, body?: unknown) =>
  vi.fn().mockResolvedValue(
    new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('getSolicitation', () => {
  it.each([402, 503])('is waiting on %d', async (status) => {
    vi.stubGlobal('fetch', answer(status, { error: 'not yet' }));
    expect(await getSolicitation('1408799')).toEqual({ status: 'waiting' });
  });

  it('is proving on a 202 that says so', async () => {
    vi.stubGlobal('fetch', answer(202, { status: 'proving' }));
    expect(await getSolicitation('1408799')).toEqual({ status: 'proving' });
  });

  it('does not claim payment on a 202 of another shape', async () => {
    vi.stubGlobal('fetch', answer(202, { whatever: 1 }));
    expect(await getSolicitation('1408799')).toEqual({ status: 'waiting' });
  });

  it('is expired on a 410 that says so', async () => {
    vi.stubGlobal('fetch', answer(410, { status: 'expired' }));
    expect(await getSolicitation('1408799')).toEqual({ status: 'expired' });
  });

  it('throws on a 410 of another shape', async () => {
    vi.stubGlobal('fetch', answer(410, { gone: true }));
    await expect(getSolicitation('1408799')).rejects.toThrow('410');
  });

  it('is unreachable on 502, not an error', async () => {
    vi.stubGlobal('fetch', answer(502, { error: 'bank down' }));
    expect(await getSolicitation('1408799')).toEqual({ status: 'unreachable' });
  });

  it('returns the proof with bigint numbers on 200', async () => {
    vi.stubGlobal(
      'fetch',
      answer(200, { numeroSolicitacao: '1408799', proof: RAW_PROOF }),
    );
    const release = await getSolicitation('1408799');
    expect(release.status).toBe('ready');
    if (release.status !== 'ready') return;
    const proof = release.proof;
    expect(proof.numeroSolicitacao).toBe(1408799n);
    expect(proof.timestamp).toBe(1766377317483n);
    expect(proof.attestor).toBe(RAW_PROOF.attestor);
    expect(proof.data).toBe(RAW_PROOF.data);
    expect(proof.signature).toBe(RAW_PROOF.signature);
  });

  it('polls the release endpoint of the given solicitation', async () => {
    const fetchMock = answer(402);
    vi.stubGlobal('fetch', fetchMock);
    await getSolicitation('42');
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/release\/42$/);
  });

  it('throws on a server error', async () => {
    vi.stubGlobal('fetch', answer(500, { error: 'Internal server error' }));
    await expect(getSolicitation('1408799')).rejects.toThrow('500');
  });

  it('throws on a 200 answer without a proof', async () => {
    vi.stubGlobal('fetch', answer(200, { pixTimestamp: '0x00' }));
    await expect(getSolicitation('1408799')).rejects.toThrow(
      'Unexpected /release answer',
    );
  });

  it.each([
    ['a timestamp that is not a number', { timestamp: 'soon' }],
    ['a recipient that is not an address', { recipient: '0x1234' }],
    ['a signature that is not hex', { signature: 'signed' }],
    ['a missing attested payload', { data: undefined }],
  ])('throws on a proof with %s', async (_, over) => {
    vi.stubGlobal('fetch', answer(200, { proof: { ...RAW_PROOF, ...over } }));
    await expect(getSolicitation('1408799')).rejects.toThrow(
      'Unexpected /release answer',
    );
  });

  it('throws on a solicitation number that is not one', async () => {
    vi.stubGlobal(
      'fetch',
      answer(200, { numeroSolicitacao: 'abc', proof: RAW_PROOF }),
    );
    await expect(getSolicitation('1408799')).rejects.toThrow(
      'Unexpected /release answer',
    );
  });
});

describe('nextFailedReads', () => {
  type Read = ReleaseStatus['status'] | undefined;
  const notices = (reads: Read[]) => {
    let state = NO_FAILED_READS;
    return reads.map((read) => (state = nextFailedReads(state, read)).notice);
  };

  it.each<[string, Read[], boolean[]]>([
    [
      'never shows for a prover alternating 502 and 402',
      ['unreachable', 'waiting', 'unreachable', 'waiting', 'unreachable'],
      [false, false, false, false, false],
    ],
    [
      'shows at the second failure in a row and holds through alternation',
      ['unreachable', 'unreachable', 'waiting', 'unreachable', 'waiting'],
      [false, true, true, true, true],
    ],
    [
      'hides after two usable reads',
      ['unreachable', 'unreachable', 'waiting', 'proving'],
      [false, true, true, false],
    ],
    [
      'counts a read that threw as failed',
      [undefined, undefined],
      [false, true],
    ],
    [
      'caps the count at 2',
      [undefined, undefined, undefined, 'waiting', 'waiting'],
      [false, true, true, true, false],
    ],
    [
      'starts over on a proof',
      ['unreachable', 'unreachable', 'ready', 'unreachable'],
      [false, true, false, false],
    ],
    [
      'starts over on an expired charge',
      ['unreachable', 'unreachable', 'expired', 'unreachable'],
      [false, true, false, false],
    ],
  ])('%s', (_, reads, expected) => {
    expect(notices(reads)).toEqual(expected);
  });
});

describe('createSolicitation', () => {
  it('binds the charge to the lock and sends the bare participant number', async () => {
    const fetchMock = answer(200, {
      numeroSolicitacao: 1408799,
      informacoesPix: { textoQrCode: '000201…' },
    });
    vi.stubGlobal('fetch', fetchMock);
    const solicitation = await createSolicitation({
      amount: 100,
      sellerId: '11155111-101',
      lockID: 42n,
      chainId: 11155111,
    });
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/request$/);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      amount: 100,
      pixTarget: '101',
      lockId: '42',
      chainId: 11155111,
    });
    expect(solicitation).toEqual({
      numeroSolicitacao: '1408799',
      textoQrCode: '000201…',
    });
  });

  it('keeps a valid charge limit and ignores an invalid one', async () => {
    const offer = {
      amount: 100,
      sellerId: '11155111-101',
      lockID: 42n,
      chainId: 11155111,
    };
    vi.stubGlobal(
      'fetch',
      answer(200, {
        numeroSolicitacao: 1,
        timestampLimiteSolicitacao: '2030-01-01T12:30:00Z',
      }),
    );
    expect(
      (await createSolicitation(offer)).timestampLimiteSolicitacao?.getTime(),
    ).toBe(Date.parse('2030-01-01T12:30:00Z'));
    vi.stubGlobal(
      'fetch',
      answer(200, { numeroSolicitacao: 1, timestampLimiteSolicitacao: 'x' }),
    );
    expect(
      (await createSolicitation(offer)).timestampLimiteSolicitacao,
    ).toBeUndefined();
  });

  it('throws when the prover rejects the request', async () => {
    vi.stubGlobal('fetch', answer(400, { error: 'lockId required' }));
    await expect(
      createSolicitation({
        amount: 100,
        sellerId: '11155111-101',
        lockID: 42n,
        chainId: 11155111,
      }),
    ).rejects.toThrow('400');
  });

  it.each([[{ textoQrCode: 'x' }], [{ numeroSolicitacao: '../register' }]])(
    'throws on an answer without a solicitation number: %j',
    async (body) => {
      vi.stubGlobal('fetch', answer(200, body));
      await expect(
        createSolicitation({
          amount: 100,
          sellerId: '11155111-101',
          lockID: 42n,
          chainId: 11155111,
        }),
      ).rejects.toThrow('Unexpected /request answer');
    },
  );

  it('leaves the code out when the prover sends none it can use', async () => {
    vi.stubGlobal(
      'fetch',
      answer(200, { numeroSolicitacao: 1, textoQrCode: { emv: '000201' } }),
    );
    const solicitation = await createSolicitation({
      amount: 100,
      sellerId: '11155111-101',
      lockID: 42n,
      chainId: 11155111,
    });
    expect(solicitation.textoQrCode).toBeUndefined();
  });
});

describe('stored solicitation', () => {
  const p2pix = '0x0000000000000000000000000000000000000001';

  it('round-trips the limit and can be cleared', () => {
    // This environment has no usable localStorage; a Map is the smallest stand-in.
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    });
    const limit = new Date('2030-01-01T12:30:00Z');
    saveSolicitation(1, p2pix, 7n, {
      numeroSolicitacao: '9',
      timestampLimiteSolicitacao: limit,
    });
    expect(loadSolicitation(1, p2pix, 7n)?.timestampLimiteSolicitacao).toEqual(
      limit,
    );
    clearSolicitation(1, p2pix, 7n);
    expect(loadSolicitation(1, p2pix, 7n)).toBeNull();
  });
});

describe('chargeRefusal', () => {
  const buyer = '0x8963E134E6d22Ee9A26ac62a99964aB391ead816';
  const other = '0x0DE886e31723e64Aa72e51977B14475fB66a9f72';
  const lock = { buyerAddress: buyer, chainId: 42161 } as const;

  it('charges the buyer on the chain of the lock, whatever the address case', () => {
    expect(chargeRefusal(lock, { address: buyer, chainId: 42161 })).toBeNull();
    expect(
      chargeRefusal(lock, {
        address: `0x${buyer.slice(2).toLowerCase()}`,
        chainId: 42161,
      }),
    ).toBeNull();
  });

  it('refuses once the wallet switches to another account', () => {
    expect(chargeRefusal(lock, { address: other, chainId: 42161 })).toBe(
      'not-buyer',
    );
  });

  it('refuses while no wallet is connected', () => {
    expect(chargeRefusal(lock, { address: null, chainId: 42161 })).toBe(
      'not-connected',
    );
  });

  it('refuses the buyer on another chain, where the id is another lock', () => {
    expect(chargeRefusal(lock, { address: buyer, chainId: 1 })).toBe(
      'other-network',
    );
  });

  it('names the account before the network when both differ', () => {
    expect(chargeRefusal(lock, { address: other, chainId: 1 })).toBe(
      'not-buyer',
    );
  });
});
