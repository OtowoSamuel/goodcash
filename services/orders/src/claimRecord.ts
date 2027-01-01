/**
 * Daily G$ claims made with the Claim button in GoodCash (30 Nov 2026).
 *
 * A claim is sent by the person's own wallet straight to GoodDollar's claim contract, so on the chain it looks the
 * same wherever it was made. To know which claims happened in GoodCash, the app reports the transaction right after
 * the claim confirms (POST /claim/record). We only record it when the chain shows a successful claim for that very
 * wallet from GoodDollar's claim contract, and only within a few minutes of it, so a claim made in another app long
 * ago cannot be passed off as a GoodCash one. Each transaction is recorded once.
 *
 * What it is used for:
 *  - referrals: a friend counts once they claim in GoodCash after accepting (see lastClaimedAt in referral.ts)
 *  - the public stats page: claims made in GoodCash, wallets that claimed, and G$ claimed (running totals)
 *
 * Kept per wallet: how many claims, the first and the last. No name, bank or other detail.
 */
import { decodeAbiParameters, toEventSelector, type Hex } from 'viem';
import type { Store } from './referral';
import { excludedWallets, weekStart } from './topupStats';

export const GOODDOLLAR_UBI = '0x43d72ff17701b2da814620735c39c620ce0ea4a1';
const UBI_CLAIMED = toEventSelector('event UBIClaimed(address indexed account, uint256 amount)');
export const CLAIM_WALLET_PREFIX = 'claimw:';
export const CLAIM_TX_PREFIX = 'claimtx:';
export const CLAIM_TOTALS_KEY = 'stats:claims';
/** How long after the claim the app may report it. The app reports it seconds after it confirms. */
export const RECORD_WINDOW_MS = 15 * 60 * 1000;
const TX_TTL = 60 * 60 * 24 * 400;
const WEEKS_KEPT = 12;
const WALLET = /^0x[0-9a-fA-F]{40}$/;
const TX = /^0x[0-9a-fA-F]{64}$/;

export interface ClaimWallet {
  n: number;
  first: number;
  last: number;
}

export interface ClaimTotals {
  claims: number;
  wallets: number;
  g: number;
  firstAt: string | null;
  weeks: Record<string, { claims: number; g: number }>;
}

export type RecordResult =
  | { ok: true; status: 'recorded' | 'already'; g: number }
  | { ok: false; reason: 'bad_input' | 'pending' | 'not_claim' | 'too_old' | 'error' };

export interface ClaimRecordEnv {
  ORDER_STORE: Store;
  STATS_EXCLUDE_WALLETS?: string;
}

export interface ClaimRecordDeps {
  rpc: (method: string, params: unknown[]) => Promise<unknown>;
  now: () => number;
}

interface RpcLog {
  address: string;
  topics: string[];
  data: string;
}

export function parseClaimWallet(raw: string | null): ClaimWallet | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<ClaimWallet>;
    return typeof v.last === 'number' ? { n: v.n ?? 1, first: v.first ?? v.last, last: v.last } : null;
  } catch {
    return null;
  }
}

/** When this wallet last claimed in GoodCash (ms), 0 if never */
export async function lastGoodCashClaim(store: Pick<Store, 'get'>, wallet: string): Promise<number> {
  return parseClaimWallet(await store.get(`${CLAIM_WALLET_PREFIX}${wallet.toLowerCase()}`))?.last ?? 0;
}

/** Every wallet that has claimed in GoodCash (from the per-wallet records; names only, no values read) */
export async function listClaimWallets(store: Pick<Store, 'list'>): Promise<string[]> {
  const out: string[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20; page++) {
    const res = (await store.list({ prefix: CLAIM_WALLET_PREFIX, limit: 1000, cursor })) as { keys: Array<{ name: string }>; list_complete?: boolean; cursor?: string };
    for (const k of res.keys) {
      const w = k.name.slice(CLAIM_WALLET_PREFIX.length).toLowerCase();
      if (WALLET.test(w)) out.push(w);
    }
    if (res.list_complete !== false || !res.cursor) break;
    cursor = res.cursor;
  }
  return out;
}

const emptyTotals = (): ClaimTotals => ({ claims: 0, wallets: 0, g: 0, firstAt: null, weeks: {} });

export async function readClaimTotals(store: Pick<Store, 'get'>): Promise<ClaimTotals> {
  const raw = await store.get(CLAIM_TOTALS_KEY);
  if (!raw) return emptyTotals();
  try {
    return { ...emptyTotals(), ...(JSON.parse(raw) as Partial<ClaimTotals>) };
  } catch {
    return emptyTotals();
  }
}

/** This wallet's newest claim in the last 15 minutes or so (Celo makes a block a second), or null */
async function findRecentClaim(wallet: string, deps: ClaimRecordDeps): Promise<string | null> {
  const head = Number(BigInt((await deps.rpc('eth_blockNumber', [])) as string));
  const from = Math.max(0, head - RECORD_WINDOW_MS / 1000);
  const logs = (await deps.rpc('eth_getLogs', [{ address: GOODDOLLAR_UBI, fromBlock: `0x${from.toString(16)}`, toBlock: 'latest', topics: [UBI_CLAIMED, `0x${'0'.repeat(24)}${wallet.slice(2)}`] }])) as Array<{ transactionHash?: string }> | null;
  const tx = Array.isArray(logs) ? logs[logs.length - 1]?.transactionHash : undefined;
  return typeof tx === 'string' && TX.test(tx) ? tx.toLowerCase() : null;
}

/** The app reports a claim it just made. Checks it on the chain and records it once. */
export async function recordClaim(env: ClaimRecordEnv, input: { wallet?: unknown; tx?: unknown }, deps: ClaimRecordDeps): Promise<RecordResult> {
  const noTx = input.tx === undefined || input.tx === null;
  if (typeof input.wallet !== 'string' || !WALLET.test(input.wallet) || (!noTx && (typeof input.tx !== 'string' || !TX.test(input.tx)))) return { ok: false, reason: 'bad_input' };
  const wallet = input.wallet.toLowerCase();
  const store = env.ORDER_STORE;
  try {
    // Some wallets never hand the transaction back to the app (a real customer lost a day this way, 31 Dec 2026): the app
    // then reports the wallet alone and the claim is looked up here. Every check below still applies.
    const tx = noTx ? await findRecentClaim(wallet, deps) : (input.tx as string).toLowerCase();
    if (!tx) return { ok: false, reason: 'pending' };
    const seen = await store.get(`${CLAIM_TX_PREFIX}${tx}`);
    if (seen !== null) {
      const s = JSON.parse(seen) as { wallet: string; g: number };
      return s.wallet === wallet ? { ok: true, status: 'already', g: s.g } : { ok: false, reason: 'not_claim' };
    }

    const receipt = (await deps.rpc('eth_getTransactionReceipt', [tx])) as { status?: string; blockNumber?: string; logs?: RpcLog[] } | null;
    if (!receipt) return { ok: false, reason: 'pending' };
    if (receipt.status !== '0x1' || typeof receipt.blockNumber !== 'string') return { ok: false, reason: 'not_claim' };
    const topic = `0x${'0'.repeat(24)}${wallet.slice(2)}`;
    const log = (receipt.logs ?? []).find((l) => l.address?.toLowerCase() === GOODDOLLAR_UBI && l.topics?.[0]?.toLowerCase() === UBI_CLAIMED && l.topics?.[1]?.toLowerCase() === topic);
    if (!log) return { ok: false, reason: 'not_claim' };
    const [amount] = decodeAbiParameters([{ type: 'uint256' }], log.data as Hex);
    const g = Number(amount / 10n ** 14n) / 1e4;

    const block = (await deps.rpc('eth_getBlockByNumber', [receipt.blockNumber, false])) as { timestamp?: string } | null;
    if (!block?.timestamp) return { ok: false, reason: 'error' };
    const at = Number(BigInt(block.timestamp)) * 1000;
    if (deps.now() - at > RECORD_WINDOW_MS) return { ok: false, reason: 'too_old' };

    // The transaction marker first: if a later write fails, one claim goes uncounted rather than counted twice
    await store.put(`${CLAIM_TX_PREFIX}${tx}`, JSON.stringify({ wallet, g, at }), { expirationTtl: TX_TTL });
    const before = parseClaimWallet(await store.get(`${CLAIM_WALLET_PREFIX}${wallet}`));
    const mine: ClaimWallet = { n: (before?.n ?? 0) + 1, first: before ? before.first : at, last: Math.max(before?.last ?? 0, at) };
    await store.put(`${CLAIM_WALLET_PREFIX}${wallet}`, JSON.stringify(mine), { metadata: mine }); // in the list too, for the founder's view of invites

    if (!excludedWallets(env.STATS_EXCLUDE_WALLETS).has(wallet)) {
      const totals = await readClaimTotals(store);
      const week = weekStart(at);
      const w = totals.weeks[week] ?? { claims: 0, g: 0 };
      totals.weeks[week] = { claims: w.claims + 1, g: Math.round((w.g + g) * 1e4) / 1e4 };
      totals.weeks = Object.fromEntries(Object.keys(totals.weeks).sort().slice(-WEEKS_KEPT).map((k) => [k, totals.weeks[k]]));
      totals.claims += 1;
      totals.g = Math.round((totals.g + g) * 1e4) / 1e4;
      if (!before) totals.wallets += 1;
      const iso = new Date(at).toISOString();
      if (!totals.firstAt || iso < totals.firstAt) totals.firstAt = iso;
      await store.put(CLAIM_TOTALS_KEY, JSON.stringify(totals));
    }
    return { ok: true, status: 'recorded', g };
  } catch (e) {
    console.error('[claims] could not record a claim:', (e as Error)?.message);
    return { ok: false, reason: 'error' };
  }
}

export interface ClaimSummary {
  claims: number;
  wallets: number;
  gDollars: number;
  firstAt: string | null;
  thisWeek: { claims: number; gDollars: number };
  /** Last 12 weeks, oldest first, zeros included */
  weekly: Array<{ date: string; claims: number; gDollars: number }>;
}

export function summariseClaims(t: ClaimTotals, now = new Date()): ClaimSummary {
  const thisWeek = weekStart(now.getTime());
  const weekly: ClaimSummary['weekly'] = [];
  for (let i = WEEKS_KEPT - 1; i >= 0; i--) {
    const date = new Date(new Date(`${thisWeek}T00:00:00Z`).getTime() - i * 7 * 86400000).toISOString().slice(0, 10);
    weekly.push({ date, claims: t.weeks[date]?.claims ?? 0, gDollars: t.weeks[date]?.g ?? 0 });
  }
  const cur = weekly[weekly.length - 1];
  return { claims: t.claims, wallets: t.wallets, gDollars: t.g, firstAt: t.firstAt, thisWeek: { claims: cur.claims, gDollars: cur.gDollars }, weekly };
}
