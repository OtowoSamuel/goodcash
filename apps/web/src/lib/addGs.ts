import { ORDERS_API_BASE } from './rate';
import { savedReferral } from './referral';

/**
 * Add G$ (naira in): the customer pays naira by bank transfer, and the G$ arrives in their wallet by itself.
 * The dollars go to a one-time address that can only deliver to (or refund to) the customer's own wallet, so the
 * customer never signs anything (18 Dec 2026).
 * All calls go through our own server; customer ID details are sent once and never kept.
 */

/** The least naira an Add G$ order may be. The server enforces the same number. */
export const ONRAMP_MIN_NAIRA = 1000;


/** What the customer is adding: G$, or CELO (the coin that pays the small network fee when cashing out). */
export type AddAsset = 'g' | 'celo';
export const ASSET_LABEL: Record<AddAsset, string> = { g: 'G$', celo: 'CELO' };

export interface OnrampQuote {
  naira: number;
  ngnPerUsd: number;
  gOut: number;
  gOutMin: number;
  /** The amount of whichever asset was asked for (same numbers as gOut / gOutMin) */
  amountOut?: number;
  amountOutMin?: number;
  /** Dollars that reach the wallet before the G$ / CELO step (History label only) */
  usdtDelivered?: number;
  asset?: AddAsset;
  swapFeeUsd: number;
  minNaira: number;
  validForSeconds: number;
}

export interface OnrampOrder {
  orderId: string;
  status: string;
  bank: { institution: string; accountIdentifier: string; accountName: string };
  amountToTransfer: string;
  validUntil: string;
  /** The most dollars (6 decimals) this order's conversion may use: what the order itself delivers. */
  maxUsdc?: string;
}

export type OnrampStage = 'waiting' | 'received' | 'done' | 'expired' | 'refund' | 'review';

export interface OnrampInput {
  asset?: AddAsset;
  naira: number;
  wallet: string;
  fullName: string;
  birthDate: string;
  idType: 'BVN' | 'NIN';
  idNumber: string;
  /** What the app showed the customer. Used only to label History. */
  expectedOut?: number;
  /** Dollars the app said would reach the wallet. Used only to label History. */
  expectedUsd?: number;
  refundAccount: { institution: string; accountIdentifier: string; accountName: string };
}

/** An error answer from the GoodCash server, with its HTTP status */
export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

/** The server no longer knows this top-up (orders are kept 14 days): the device should forget it and start fresh */
export function isOrderGone(e: unknown): boolean {
  return e instanceof ApiError && e.status === 404;
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${ORDERS_API_BASE}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    });
  } catch {
    // The browser's own text here ("Failed to fetch", "Load failed") means nothing to a customer
    throw new Error("We couldn't reach GoodCash. Check your internet connection and try again.");
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    // The server says when it cannot tell whether the signature was taken: the caller must follow it, not retry
    throw new ApiError(data.error || 'Something went wrong. Please try again.', res.status);
  }
  return data as T;
}

export const fetchOnrampQuote = (naira: number, wallet?: string, asset: AddAsset = 'g') =>
  api<OnrampQuote>(`/onramp/quote?naira=${naira}&asset=${asset}${wallet ? `&wallet=${wallet}` : ''}`);

export const createOnrampOrder = (input: OnrampInput) => {
  const ref = savedReferral(input.wallet);
  return api<OnrampOrder>('/onramp/orders', { method: 'POST', body: JSON.stringify(ref ? { ...input, ref } : input) });
};

/** Ask to be emailed when the naira arrives and when the G$ lands. The email is only used for those two messages. */
export const saveOnrampEmail = (orderId: string, email: string, naira: string) =>
  api<unknown>(`/onramp/orders/${orderId}/notify`, { method: 'POST', body: JSON.stringify({ email, naira }) });

export const fetchOnrampStatus = (orderId: string) =>
  api<{
    orderId: string;
    status: string;
    stage: OnrampStage;
    arrived?: boolean;
    txHash?: string;
    maxUsdc?: string;
    /** No-signature order: where the swap service is with it */
    auto?: boolean;
    convert?: 'waiting' | 'working' | 'done' | 'refund';
  }>(`/onramp/orders/${orderId}`);

/** Whole-day check used by the form (the server checks again). */
export function isAdultDate(birthDate: string, now = new Date()): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDate);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const born = new Date(Date.UTC(y, mo - 1, d));
  if (born.getUTCMonth() !== mo - 1 || y < 1900) return false;
  let age = now.getUTCFullYear() - y;
  if (now.getUTCMonth() < mo - 1 || (now.getUTCMonth() === mo - 1 && now.getUTCDate() < d)) age -= 1;
  return age >= 18;
}

/** 4,50,000 style is avoided; plain thousands separators. */
export const formatNaira = (n: number) => `₦${Math.round(n).toLocaleString('en-US')}`;
