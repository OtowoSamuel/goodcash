// Cash Out Week: a first cash out bonus of ₦300 in G$.
//
// Who gets it: a GoodDollar-verified PERSON whose first ever cash out through GoodCash happens between BONUS_START and
// BONUS_END. "First ever" means none of their wallets cashed out or added G$ with naira through GoodCash before
// BONUS_START. Once per person, paid in G$ (BONUS_G) from the referral wallet (secret REFERRAL_KEY), automatically on
// the server's 10-minute schedule, at most BONUS_MAX people in all.
//
// How it finds new cash outs: the same on-chain cash out records the stats use (stats:logscan), read from Celo.
// The people who had already moved money before the start are worked out once and kept (bonus:prior).
// Nothing runs unless BONUS_ENABLED is "true".

import { listAll, livePayer, type Payer, type ReferralEnv } from './referral';
import { decodeCashOut, readScan, scanNewLogs, SCAN_KEY, type CashOutRow, type StatsEnv } from './stats';
import { excludedWallets } from './topupStats';
import { listTopUpWallets } from './usage';
import { isZero, rootsOf, type VerifiedEnv } from './verified';

export interface BonusEnv extends ReferralEnv, StatsEnv, VerifiedEnv {
  BONUS_ENABLED?: string;
  /** G$ paid to each person (worth ₦300 at the price when the campaign started) */
  BONUS_G?: string;
  /** ISO dates: first cash outs between these count */
  BONUS_START?: string;
  BONUS_END?: string;
  /** Most people paid in all */
  BONUS_MAX?: string;
}

export const BONUS_NAIRA = 300;
const PRIOR_KEY = 'bonus:prior';
const COUNT_KEY = 'bonus:count';
const PAID_PREFIX = 'bonus:paid:';
const WEI = 10n ** 18n;
/** Most sends in one schedule run, so a run never takes long */
const MAX_PER_RUN = 15;

export interface BonusWindow { start: number; end: number; g: number; max: number }

export function bonusWindow(env: BonusEnv): BonusWindow | null {
  if (env.BONUS_ENABLED !== 'true') return null;
  const start = Date.parse(env.BONUS_START ?? '');
  const end = Date.parse(env.BONUS_END ?? '');
  const g = Number(env.BONUS_G);
  const max = Number(env.BONUS_MAX ?? '200');
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || !(g > 0)) return null;
  return { start, end, g, max: Number.isFinite(max) && max > 0 ? max : 200 };
}

interface Paid { wallet: string; at: number; hash?: string; paidAt?: number }

/** Everyone (as people) who had moved money before the start. Worked out once, then kept. */
async function priorPeople(env: BonusEnv, rows: CashOutRow[], startSec: number, deps: BonusDeps): Promise<Set<string> | null> {
  const kept = await env.ORDER_STORE.get(PRIOR_KEY);
  if (kept) {
    try {
      return new Set(JSON.parse(kept) as string[]);
    } catch {
      // rebuilt below
    }
  }
  const wallets = new Set(rows.filter((r) => r.time < startSec).map((r) => r.wallet.toLowerCase()));
  for (const t of await deps.topUpWallets()) wallets.add(t.toLowerCase());
  const list = [...wallets];
  const roots = await deps.roots(list);
  if (!roots) return null;
  // A wallet that is not verified now counts as its own person, so it can never collect the bonus on a new link
  const people = new Set(list.map((w) => {
    const r = roots.get(w);
    return r && !isZero(r) ? r : w;
  }));
  await env.ORDER_STORE.put(PRIOR_KEY, JSON.stringify([...people]));
  return people;
}

export interface BonusRunResult { checked: number; paid: number; skipped: number }

/** Chain and storage reads, so tests can stand in for them. */
export interface BonusDeps {
  /** Every GoodCash cash out so far (reads new ones from Celo first) */
  rows: () => Promise<CashOutRow[] | null>;
  /** Verified main wallet ("root") for each wallet; zero address when not verified. Null when unreadable */
  roots: (wallets: string[]) => Promise<Map<string, string> | null>;
  /** Wallets that ever added G$ with naira */
  topUpWallets: () => Promise<string[]>;
}

export function liveBonusDeps(env: BonusEnv): BonusDeps {
  return {
    rows: async () => {
      const v2 = env.ROUTER_V2_ADDRESS?.toLowerCase();
      const saved = await readScan(env.ORDER_STORE);
      if (!saved || !v2) return null;
      const next = await scanNewLogs(env, saved, v2);
      if (next.block > saved.block) await env.ORDER_STORE.put(SCAN_KEY, JSON.stringify(next)).catch(() => undefined);
      return [...next.v1.map((l) => decodeCashOut(l, 'v1')), ...next.v2.map((l) => decodeCashOut(l, 'v2'))].filter((r): r is CashOutRow => r !== null);
    },
    roots: (wallets) => rootsOf(env, wallets),
    topUpWallets: async () => (await listTopUpWallets(env.ORDER_STORE)).map((t) => t.wallet),
  };
}

/** Runs with the server's schedule: pays the bonus to new first cash outs in the window. */
export async function payFirstCashOutBonus(env: BonusEnv, payer: Payer | null = livePayer(env), now = Date.now(), deps: BonusDeps = liveBonusDeps(env)): Promise<BonusRunResult> {
  const out: BonusRunResult = { checked: 0, paid: 0, skipped: 0 };
  const w = bonusWindow(env);
  if (!w || !payer) return out;
  // Keep going a little past the end, so a cash out at 23:59 is still paid
  if (now < w.start || now > w.end + 6 * 3600_000) return out;

  const rows = await deps.rows();
  if (!rows) return out;

  const startSec = Math.floor(w.start / 1000);
  const endSec = Math.floor(w.end / 1000);
  const prior = await priorPeople(env, rows, startSec, deps);
  if (!prior) return out;

  const exclude = excludedWallets(env.STATS_EXCLUDE_WALLETS);
  const fresh = rows.filter((r) => r.time >= startSec && r.time <= endSec && !exclude.has(r.wallet.toLowerCase()));
  if (fresh.length === 0) return out;
  const wallets = [...new Set(fresh.map((r) => r.wallet.toLowerCase()))];
  const roots = await deps.roots(wallets);
  if (!roots) return out;

  let count = Number((await env.ORDER_STORE.get(COUNT_KEY)) ?? '0') || 0;
  const amount = BigInt(Math.round(w.g)) * WEI;
  let nonce: number | null = null;
  for (const wallet of wallets) {
    if (out.paid >= MAX_PER_RUN || count >= w.max) break;
    out.checked++;
    const root = roots.get(wallet);
    if (!root || isZero(root) || prior.has(root) || prior.has(wallet)) {
      out.skipped++;
      continue;
    }
    const paidKey = `${PAID_PREFIX}${root}`;
    if (await env.ORDER_STORE.get(paidKey)) continue;
    try {
      if ((await payer.gBalance()) < amount) {
        console.error('[bonus] referral wallet is low on G$: bonuses paused');
        break;
      }
      if (nonce === null) nonce = await payer.nonce();
      // Mark first, so a person can never be paid twice; undone if the send fails
      await env.ORDER_STORE.put(paidKey, JSON.stringify({ wallet, at: now } satisfies Paid));
      const hash = await payer.sendG(wallet, amount, nonce);
      nonce++;
      count++;
      out.paid++;
      await env.ORDER_STORE.put(paidKey, JSON.stringify({ wallet, at: now, hash, paidAt: now } satisfies Paid));
      await env.ORDER_STORE.put(COUNT_KEY, String(count));
    } catch (e) {
      await env.ORDER_STORE.delete(paidKey).catch(() => undefined);
      console.error('[bonus] send failed:', (e as Error)?.name);
      break;
    }
  }
  return out;
}

export type BonusState = 'offer' | 'pending' | 'paid' | 'none';

/** GET /bonus/me?wallet=0x…: what the Home row shows for this wallet. */
export async function bonusFor(env: BonusEnv, wallet: string, now = Date.now()): Promise<{ state: BonusState; naira: number; endsAt: number | null; paidAt?: number }> {
  const w = bonusWindow(env);
  const none = { state: 'none' as const, naira: BONUS_NAIRA, endsAt: w?.end ?? null };
  if (!w || !/^0x[0-9a-fA-F]{40}$/.test(wallet)) return none;
  const lower = wallet.toLowerCase();
  const roots = await rootsOf(env, [lower]);
  const root = roots?.get(lower);
  if (!root || isZero(root)) return none;
  const paid = await env.ORDER_STORE.get(`${PAID_PREFIX}${root}`);
  if (paid) {
    try {
      const p = JSON.parse(paid) as Paid;
      // The paid row shows for a day, then goes away
      if (p.paidAt && now - p.paidAt < 24 * 3600_000) return { ...none, state: 'paid', paidAt: p.paidAt };
    } catch {
      // fall through
    }
    return none;
  }
  if (now < w.start || now > w.end) return none;
  const kept = await env.ORDER_STORE.get(PRIOR_KEY);
  if (!kept) return none; // not worked out yet: say nothing rather than promise
  let prior: string[];
  try {
    prior = JSON.parse(kept) as string[];
  } catch {
    return none;
  }
  if (prior.includes(root) || prior.includes(lower)) return none;
  // Cashed out in the window but not paid yet (the schedule pays within minutes)
  const scan = await readScan(env.ORDER_STORE);
  const startSec = Math.floor(w.start / 1000);
  const cashed = scan?.v2.some((l) => {
    const r = decodeCashOut(l, 'v2');
    return r !== null && r.wallet.toLowerCase() === lower && r.time >= startSec;
  });
  return { ...none, state: cashed ? 'pending' : 'offer' };
}

/** For the founder's count: people paid so far. */
export async function bonusCount(store: KVNamespace): Promise<number> {
  return (await listAll(store, PAID_PREFIX)).length;
}
