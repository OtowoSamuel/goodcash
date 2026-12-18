// Add G$ with no signature (board docs/design/add-gs-no-signature.html, founder 18 Dec 2026).
//
// Before: the payout partner sent USDC on Base to the customer's wallet, and the customer signed a USDC
// "ReceiveWithAuthorization" so Relay could take it and deliver G$ on Celo. Wallets show that signature as a
// high-risk request, and Blockaid keeps goodcash.xyz flagged because of it.
//
// Now: for each naira order we ask Relay for a ONE-TIME deposit address (strict, EXACT_INPUT) that can only deliver
// the chosen asset to the customer's own wallet on Celo, and the payout partner sends the USDC straight there.
// Nobody signs anything. If Relay cannot deliver, it refunds the USDC on Base to the customer's own wallet.
//
// Relay docs: https://docs.relay.link/features/deposit-addresses (read 18 Dec 2026). The deposit address, not the
// quote's request id, is the stable way to follow the order: a deposit can move to a new request id.

export const BASE_CHAIN_ID = 8453;
export const CELO_CHAIN_ID = 42220;
export const BASE_USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
export const DEPOSIT_OUT_TOKEN = {
  g: '0x62b8b11039fcfe5ab0c56e502b1c372a3d2a9c7a',
  celo: '0x0000000000000000000000000000000000000000',
} as const;
export type DepositAsset = keyof typeof DEPOSIT_OUT_TOKEN;

const ADDR = /^0x[0-9a-fA-F]{40}$/;
const HASH = /^0x[0-9a-fA-F]{64}$/;
const lower = (v: unknown) => String(v ?? '').toLowerCase();
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

export interface DepositAddressEnv {
  RELAY_API_KEY?: string;
}

export interface DepositAddress {
  /** Where the payout partner sends the USDC on Base */
  address: string;
  /** The quote's request id (may be replaced by a new one when the deposit lands) */
  requestId: string;
  /** What the quote said the customer gets, in the asset's smallest unit */
  amountOut: bigint;
}

function headers(env: DepositAddressEnv): Record<string, string> {
  return { 'Content-Type': 'application/json', Accept: 'application/json', ...(env.RELAY_API_KEY ? { 'x-api-key': env.RELAY_API_KEY } : {}) };
}

/** The exact request sent to Relay. Delivery and refunds both go only to the customer's own wallet. */
export function depositQuoteBody(wallet: string, asset: DepositAsset, amountUsdc: bigint) {
  return {
    user: wallet,
    recipient: wallet,
    refundTo: wallet,
    originChainId: BASE_CHAIN_ID,
    originCurrency: BASE_USDC,
    destinationChainId: CELO_CHAIN_ID,
    destinationCurrency: DEPOSIT_OUT_TOKEN[asset],
    tradeType: 'EXACT_INPUT',
    amount: amountUsdc.toString(),
    useDepositAddress: true,
    strict: true,
  };
}

/**
 * Throws (short reason for the team's logs) unless Relay's answer is exactly a one-time deposit address on Base for
 * USDC that delivers the chosen asset to this wallet on Celo.
 */
export function checkDepositQuote(q: unknown, expect: { wallet: string; asset: DepositAsset }): DepositAddress {
  const fail = (why: string): never => {
    throw new Error(`deposit address did not match: ${why}`);
  };
  const wallet = lower(expect.wallet);
  if (!isObj(q)) return fail('body');
  if (typeof q.requestId !== 'string' || !HASH.test(q.requestId)) fail('request id');
  const steps = q.steps;
  if (!Array.isArray(steps) || steps.length !== 1 || !isObj(steps[0])) fail('steps');
  const step = (steps as Obj[])[0];
  const da = step.depositAddress;
  if (!isObj(da) || typeof da.address !== 'string' || !ADDR.test(da.address)) fail('no deposit address');
  const address = lower((da as Obj).address);
  if (address === wallet) fail('deposit address is the wallet');
  if ((da as Obj).type !== undefined && (da as Obj).type !== 'strict') fail('not one-time');

  const d = q.details;
  if (!isObj(d)) return fail('details');
  if (lower(d.recipient) !== wallet) fail('recipient');
  const cin = isObj(d.currencyIn) && isObj(d.currencyIn.currency) ? (d.currencyIn.currency as Obj) : null;
  if (!cin || Number(cin.chainId) !== BASE_CHAIN_ID || lower(cin.address) !== BASE_USDC) fail('input');
  const coutWrap = isObj(d.currencyOut) ? (d.currencyOut as Obj) : null;
  const cout = coutWrap && isObj(coutWrap.currency) ? (coutWrap.currency as Obj) : null;
  if (!cout || Number(cout.chainId) !== CELO_CHAIN_ID || lower(cout.address) !== DEPOSIT_OUT_TOKEN[expect.asset]) fail('output');
  const out = String(coutWrap?.amount ?? '');
  if (!/^\d{1,78}$/.test(out) || out === '0') fail('output amount');
  return { address, requestId: q.requestId as string, amountOut: BigInt(out) };
}

/** Asks Relay for a one-time deposit address for this order. Throws when it cannot get a checked one. */
export async function getDepositAddress(
  env: DepositAddressEnv,
  input: { wallet: string; asset: DepositAsset; amountUsdc: bigint },
  fetchFn: typeof fetch = fetch,
): Promise<DepositAddress> {
  const res = await fetchFn('https://api.relay.link/quote/v3', {
    method: 'POST',
    headers: headers(env),
    body: JSON.stringify(depositQuoteBody(input.wallet.toLowerCase(), input.asset, input.amountUsdc)),
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) {
    const msg = isObj(body) ? String(body.errorCode ?? body.message ?? '') : '';
    throw new Error(`deposit quote ${res.status} ${msg.slice(0, 80)}`);
  }
  return checkDepositQuote(body, input);
}

/** Where a deposit-address order is: nothing arrived yet, being turned into G$, delivered, or sent back. */
export type DepositState = { state: 'waiting' } | { state: 'working' } | { state: 'done'; txHash?: string } | { state: 'refund'; txHash?: string };

const DONE = new Set(['success']);
const BACK = new Set(['refund', 'refunded', 'failure']);

/** Reads what Relay did with this deposit address. Every request on it is looked at (a deposit can be re-quoted). */
export function depositStateFrom(body: unknown, address: string): DepositState {
  const reqs = isObj(body) && Array.isArray(body.requests) ? (body.requests as unknown[]).filter(isObj) : [];
  const mine = reqs.filter((r) => !isObj(r.depositAddress) || lower((r.depositAddress as Obj).address) === lower(address));
  if (mine.length === 0) return { state: 'waiting' };
  const outHash = (r: Obj, chainId?: number): string | undefined => {
    const outs = isObj(r.data) && Array.isArray((r.data as Obj).outTxs) ? ((r.data as Obj).outTxs as unknown[]).filter(isObj) : [];
    const hit = outs.find((t) => typeof (t as Obj).hash === 'string' && HASH.test(String((t as Obj).hash)) && (chainId === undefined || Number((t as Obj).chainId) === chainId));
    return hit ? String((hit as Obj).hash) : undefined;
  };
  const done = mine.find((r) => DONE.has(String(r.status)));
  if (done) return { state: 'done', txHash: outHash(done, CELO_CHAIN_ID) };
  // A superseded request is replaced by a newer one: only count a refund that nothing replaced
  const live = mine.filter((r) => !r.supersededByRequestId);
  if (live.length > 0 && live.every((r) => BACK.has(String(r.status)))) return { state: 'refund', txHash: outHash(live[0], BASE_CHAIN_ID) };
  return { state: 'working' };
}

export async function readDepositState(env: DepositAddressEnv, address: string, fetchFn: typeof fetch = fetch): Promise<DepositState> {
  const qs = new URLSearchParams({ depositAddress: address, sortBy: 'updatedAt', sortDirection: 'desc', limit: '20' });
  const res = await fetchFn(`https://api.relay.link/requests/v3?${qs}`, { headers: headers(env), signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`deposit status ${res.status}`);
  return depositStateFrom(await res.json(), address);
}
