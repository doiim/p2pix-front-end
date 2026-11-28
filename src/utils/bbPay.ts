import { isAddressEqual, type Address } from 'viem';
import { isRecord } from '@/queries/graphql';
import { isRawProof, toPixProof, type PixProof } from './pixProof';

export interface Participant {
  offer: string;
  chainID: number;
  identification: string;
  bankIspb?: string;
  accountType: string;
  account: string;
  branch: string;
  savingsVariation?: string;
}

interface ParticipantWithID extends Participant {
  id: string;
}

export interface Offer {
  amount: number;
  /** `<chainId>-<numeroParticipante>`, as stored in the deposit's pixTarget. */
  sellerId: string;
  /** The lock this charge settles; the proof of Pix payment is bound to it. */
  lockID: bigint;
  chainId: number;
}

/** Why a lock gets no Pix charge in this browser. */
type ChargeRefusal = 'not-connected' | 'not-buyer' | 'other-network';

/**
 * `release` pays the lock's buyer and nobody else, so a Pix charge is created
 * or shown only to that account, on the lock's own chain: paid by anyone
 * else, the tokens still go to the buyer and the fiat cannot be taken back.
 */
export const chargeRefusal = (
  lock: { buyerAddress: Address; chainId: number },
  wallet: { address: Address | null; chainId: number },
): ChargeRefusal | null => {
  if (!wallet.address) return 'not-connected';
  if (!isAddressEqual(lock.buyerAddress, wallet.address)) return 'not-buyer';
  return wallet.chainId === lock.chainId ? null : 'other-network';
};

/** The charge the buyer must pay. */
export interface Solicitation {
  numeroSolicitacao: string;
  /** Bacen EMV "copia e cola" payload; absent when the prover answered without it, a charge nobody can pay. */
  textoQrCode?: string;
  /** When the prover stops accepting payment; absent on an older prover. Stored as an ISO string. */
  timestampLimiteSolicitacao?: Date;
}

/** An ISO-8601 string from the prover or storage; anything else is ignored. */
const toLimit = (value: unknown): Date | undefined => {
  if (typeof value !== 'string') return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
};

const solicitationKey = (
  chainId: number,
  p2pix: Address,
  lockID: bigint,
): string => `p2pix.solicitation.${chainId}.${p2pix.toLowerCase()}.${lockID}`;

/**
 * The charge already created for this lock on this network, if any. Kept in
 * localStorage so a reload, a revert or a later visit reuses it: a lock whose
 * fiat leg was paid must never be charged twice.
 */
export const loadSolicitation = (
  chainId: number,
  p2pix: Address,
  lockID: bigint,
): Solicitation | null => {
  try {
    const raw = localStorage.getItem(solicitationKey(chainId, p2pix, lockID));
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (typeof parsed !== 'object' || parsed === null) return null;
    const numero =
      'numeroSolicitacao' in parsed ? parsed.numeroSolicitacao : undefined;
    const texto = 'textoQrCode' in parsed ? parsed.textoQrCode : undefined;
    if (typeof numero !== 'string' || numero === '') return null;
    if (texto !== undefined && typeof texto !== 'string') return null;
    return {
      numeroSolicitacao: numero,
      textoQrCode: texto,
      timestampLimiteSolicitacao: toLimit(
        'timestampLimiteSolicitacao' in parsed
          ? parsed.timestampLimiteSolicitacao
          : undefined,
      ),
    };
  } catch {
    return null;
  }
};

export const saveSolicitation = (
  chainId: number,
  p2pix: Address,
  lockID: bigint,
  solicitation: Solicitation,
): void => {
  try {
    localStorage.setItem(
      solicitationKey(chainId, p2pix, lockID),
      JSON.stringify(solicitation),
    );
  } catch {
    // Storage unavailable: the charge still lives in the component state.
  }
};

/** Forget the stored charge of an expired one so the next read posts a new request. */
export const clearSolicitation = (
  chainId: number,
  p2pix: Address,
  lockID: bigint,
): void => {
  try {
    localStorage.removeItem(solicitationKey(chainId, p2pix, lockID));
  } catch {
    // Storage unavailable: nothing was stored.
  }
};

// Specs for BB Pay Sandbox
// https://apoio.developers.bb.com.br/sandbox/spec/665797498bb48200130fc32c

const API_URL =
  import.meta.env.VITE_PIX_API_URL ||
  (import.meta.env.VITE_APP_ENV === 'production'
    ? 'https://api.p2pix.co'
    : 'https://demo.api.p2pix.co');

export const createParticipant = async (participant: Participant) => {
  const response = await fetch(`${API_URL}/register`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      chainID: participant.chainID,
      tipoDocumento: 1,
      numeroDocumento: participant.identification,
      numeroConta: participant.account,
      numeroAgencia: participant.branch,
      tipoConta: participant.accountType,
      codigoIspb: participant.bankIspb,
    }),
  });
  if (!response.ok) {
    throw new Error(`Error creating participant: ${response.statusText}`);
  }
  const data = await response.json();
  if (data.errors || data.erros) {
    throw new Error(`Error creating participant: ${JSON.stringify(data)}`);
  }
  return { ...participant, id: data.numeroParticipante } as ParticipantWithID;
};

export const createSolicitation = async (
  offer: Offer,
): Promise<Solicitation> => {
  const response = await fetch(`${API_URL}/request`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: offer.amount,
      pixTarget: offer.sellerId.split('-').pop(),
      lockId: offer.lockID.toString(),
      chainId: offer.chainId,
    }),
  });
  if (!response.ok) {
    throw new Error(`Error creating solicitation: ${response.status}`);
  }
  const data: unknown = await response.json();
  const numero = isRecord(data) ? String(data.numeroSolicitacao) : '';
  // The number goes into `GET /release/:n` and into the proof: only digits are one.
  if (!isRecord(data) || !/^\d+$/.test(numero))
    throw new Error('Unexpected /request answer');
  return {
    numeroSolicitacao: numero,
    textoQrCode: [
      data.textoQrCode,
      ...[data.informacoesPix, data.informacoesPIX]
        .filter(isRecord)
        .map((pix) => pix.textoQrCode),
    ].find((text): text is string => typeof text === 'string' && text !== ''),
    timestampLimiteSolicitacao: toLimit(data.timestampLimiteSolicitacao),
  };
};

/**
 * Where the prover stands on a charge: `waiting` (402, or 503 retry: not paid
 * yet), `proving` (202: payment received, proof being produced), `ready`
 * (200: the proof `release` takes) or `unreachable` (502: the bank could not
 * be asked right now; keep polling) or `expired` (410: the charge was not paid
 * and passed its limit; only a newer prover sends it). Any other failure throws.
 */
export type ReleaseStatus =
  | { status: 'waiting' | 'proving' | 'unreachable' | 'expired' }
  | { status: 'ready'; proof: PixProof };

const hasStatus = (body: unknown, status: string): boolean =>
  isRecord(body) && body.status === status;

export const getSolicitation = async (
  numeroSolicitacao: string,
): Promise<ReleaseStatus> => {
  const response = await fetch(`${API_URL}/release/${numeroSolicitacao}`);
  if ([402, 503].includes(response.status)) return { status: 'waiting' };
  if (response.status === 502) return { status: 'unreachable' };
  if (response.status === 202) {
    // Only the documented body counts as "proving"; anything else is not a claim of payment.
    const body: unknown = await response.json().catch(() => null);
    return { status: hasStatus(body, 'proving') ? 'proving' : 'waiting' };
  }
  if (response.status === 410) {
    const body: unknown = await response.json().catch(() => null);
    if (hasStatus(body, 'expired')) return { status: 'expired' };
  }
  if (!response.ok) {
    throw new Error(`Error checking solicitation: ${response.status}`);
  }
  const body: unknown = await response.json();
  if (!isRecord(body)) throw new Error('Unexpected /release answer');
  const proof = body.proof;
  const numero = String(body.numeroSolicitacao ?? numeroSolicitacao);
  if (!isRawProof(proof) || !/^\d+$/.test(numero))
    throw new Error('Unexpected /release answer');
  return { status: 'ready', proof: toPixProof(numero, proof) };
};

/** The prover's reads, as the payment-check notice weighs them. */
export interface FailedReads {
  /** Failed reads not yet offset by usable ones, from 0 to 2. */
  count: number;
  notice: boolean;
}

export const NO_FAILED_READS: FailedReads = { count: 0, notice: false };

/**
 * One more settled read: its `status`, or `undefined` for a read that threw.
 * The notice shows when the count reaches 2 and hides only when it is back to
 * 0, so a prover alternating 502 and 402 never brings it up and, once up,
 * never drops it between reads. A proof or an expired charge ends the poll:
 * nothing is left to retry.
 */
export const nextFailedReads = (
  { count, notice }: FailedReads,
  status: ReleaseStatus['status'] | undefined,
): FailedReads => {
  if (status === 'ready' || status === 'expired') return NO_FAILED_READS;
  const next =
    status === undefined || status === 'unreachable'
      ? Math.min(count + 1, 2)
      : Math.max(count - 1, 0);
  return { count: next, notice: next === 2 || (notice && next > 0) };
};
