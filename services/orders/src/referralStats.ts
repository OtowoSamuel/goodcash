/**
 * GET /referral/stats: the referral campaign at a glance for the team's dashboard (goodcash.xyz/referrals).
 * Totals and shortened wallets only, the same detail the public stats page shows for cash outs. Read from ORDER_STORE
 * (see the storage list at the top of referral.ts), with the waiting friends checked on the chain to see who has
 * verified but not claimed yet. Cached for 5 minutes.
 */
import { listAll, livePayer, REFERRAL, type Chain, type ReferralEnv, type Reward, type Store } from './referral';

const CACHE_SECONDS = 300;
const DAYS = 21;
/** Most waiting friends checked on the chain per build; the rest are reported as not checked */
const CHAIN_CHECKS = 40;
/**
 * Most records read per build. A Worker may make about 1,000 storage and network calls per request, so a big campaign
 * is read in part (and says so) instead of failing.
 */
const READ_BUDGET = 600;
/** One saved copy shared by every visitor and every data centre, rebuilt at most this often */
const SNAPSHOT_KEY = 'refstats-snapshot';
const DAY_MS = 24 * 3600 * 1000;
const LAGOS_MS = 3600 * 1000;

export interface ReferralStats {
  updatedAt: string;
  endsAt: string;
  open: boolean;
  rewardG: number;
  welcomeG: number;
  perFriends: number;
  budgetG: number;
  /** G$ promised so far (paid, on its way, or waiting for a person) */
  committedG: number;
  paidG: number;
  onItsWayG: number;
  needsCheckG: number;
  /** Rewards held for a person to look at (big inviters) */
  reviewG: number;
  /** True when there were more records than one build reads: the numbers are a lower bound */
  partial: boolean;
  /** The referral wallet, read on the chain (null when its key is not set) */
  wallet: { address: string; g: number; celo: number } | null;
  funnel: { joined: number; waiting: number; verifiedNotClaimed: number; notVerified: number; notChecked: number; counted: number; dropped: number };
  inviters: { withJoins: number; withCounted: number };
  rewards: { inviter: { made: number; paid: number }; welcome: { made: number; paid: number } };
  daily: Array<{ date: string; joined: number; counted: number }>;
  top: Array<{ inviter: string; joined: number; counted: number; earnedG: number }>;
}

const short = (w: string) => `${w.slice(0, 6)}…${w.slice(-4)}`;
const lagosDay = (ms: number) => new Date(ms + LAGOS_MS).toISOString().slice(0, 10);

async function values<T>(store: Store, names: string[], budget: { left: number }): Promise<Array<[string, T]>> {
  const out: Array<[string, T]> = [];
  for (const name of names) {
    if (budget.left <= 0) break;
    budget.left--;
    const raw = await store.get(name);
    if (!raw) continue;
    try {
      out.push([name, JSON.parse(raw) as T]);
    } catch {
      // a record that does not read is skipped
    }
  }
  return out;
}

export async function buildReferralStats(
  store: Store,
  chain: Pick<Chain, 'personOf' | 'lastClaimedAt'>,
  now = Date.now(),
  wallet: ReferralStats['wallet'] = null,
): Promise<ReferralStats> {
  const budget = { left: READ_BUDGET };
  const names = { joins: await listAll(store, 'refj:'), counted: await listAll(store, 'refc:'), rewards: await listAll(store, 'refpay:') };
  // Money first, so the totals paid and owed are right even when the rest is read in part
  const rewards = await values<Reward>(store, names.rewards, budget);
  const counted = await values<{ friend: string; inviter: string; at: number }>(store, names.counted, budget);
  const joins = await values<{ inviter: string; at: number }>(store, names.joins, budget);
  const partial = rewards.length < names.rewards.length || counted.length < names.counted.length || joins.length < names.joins.length;
  const waitingNames = await listAll(store, 'refwait:');
  const committedG = Number((await store.get('refpay-total')) ?? '0') || 0;

  // Waiting friends: verified but not claimed yet, or not verified yet
  let verifiedNotClaimed = 0;
  let notVerified = 0;
  for (const name of waitingNames.slice(0, CHAIN_CHECKS)) {
    const friend = name.slice('refwait:'.length);
    try {
      if (await chain.personOf(friend)) verifiedNotClaimed++;
      else notVerified++;
    } catch {
      notVerified++;
    }
  }
  const notChecked = Math.max(0, waitingNames.length - CHAIN_CHECKS);

  let paidG = 0;
  let onItsWayG = 0;
  let needsCheckG = 0;
  let reviewG = 0;
  const made = { inviter: { made: 0, paid: 0 }, welcome: { made: 0, paid: 0 } };
  const earned = new Map<string, number>();
  for (const [key, r] of rewards) {
    const kind = key.startsWith('refpay:welcome:') ? made.welcome : made.inviter;
    kind.made++;
    if (r.status === 'paid') {
      paidG += r.g;
      kind.paid++;
    } else if (r.status === 'check') needsCheckG += r.g;
    else if (r.status === 'review') reviewG += r.g;
    else onItsWayG += r.g;
    if (kind === made.inviter) earned.set(r.wallet, (earned.get(r.wallet) ?? 0) + r.g);
  }

  // Day by day, Lagos time, for the last few weeks
  const days: string[] = [];
  for (let i = DAYS - 1; i >= 0; i--) days.push(lagosDay(now - i * DAY_MS));
  const byDay = new Map(days.map((d) => [d, { date: d, joined: 0, counted: 0 }]));
  for (const [, j] of joins) byDay.get(lagosDay(j.at)) && byDay.get(lagosDay(j.at))!.joined++;
  for (const [, c] of counted) byDay.get(lagosDay(c.at)) && byDay.get(lagosDay(c.at))!.counted++;

  // Top inviters by counted friends, then joins
  const per = new Map<string, { joined: number; counted: number }>();
  for (const [, j] of joins) {
    const p = per.get(j.inviter) ?? { joined: 0, counted: 0 };
    p.joined++;
    per.set(j.inviter, p);
  }
  for (const [, c] of counted) {
    const p = per.get(c.inviter) ?? { joined: 0, counted: 0 };
    p.counted++;
    per.set(c.inviter, p);
  }
  const top = [...per.entries()]
    .map(([w, p]) => ({ inviter: short(w), joined: p.joined, counted: p.counted, earnedG: earned.get(w) ?? 0 }))
    .sort((a, b) => b.counted - a.counted || b.joined - a.joined)
    .slice(0, 10);

  const open = now <= Date.parse(REFERRAL.endsAt) && committedG + REFERRAL.rewardG <= REFERRAL.budgetG;
  return {
    updatedAt: new Date(now).toISOString(),
    endsAt: REFERRAL.endsAt,
    open,
    rewardG: REFERRAL.rewardG,
    welcomeG: REFERRAL.welcomeG,
    perFriends: REFERRAL.perFriends,
    budgetG: REFERRAL.budgetG,
    committedG,
    paidG,
    onItsWayG,
    needsCheckG,
    reviewG,
    partial,
    wallet,
    funnel: {
      joined: names.joins.length,
      waiting: waitingNames.length,
      verifiedNotClaimed,
      notVerified,
      notChecked,
      counted: names.counted.length,
      dropped: Math.max(0, names.joins.length - names.counted.length - waitingNames.length),
    },
    inviters: { withJoins: new Set(joins.map(([, j]) => j.inviter)).size, withCounted: new Set(counted.map(([, c]) => c.inviter)).size },
    rewards: made,
    daily: [...byDay.values()],
    top,
  };
}

async function walletInfo(env: ReferralEnv): Promise<ReferralStats['wallet']> {
  const payer = livePayer(env);
  if (!payer) return null;
  const [g, celo] = await Promise.all([payer.gBalance().catch(() => -1n), payer.celoBalance().catch(() => -1n)]);
  const num = (wei: bigint) => (wei < 0n ? -1 : Number(wei / 10n ** 14n) / 10_000);
  return { address: payer.address, g: num(g), celo: num(celo) };
}

export async function handleReferralStats(env: ReferralEnv, chain: Pick<Chain, 'personOf' | 'lastClaimedAt'>, now = Date.now()): Promise<Response> {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${CACHE_SECONDS}`, 'Access-Control-Allow-Origin': '*' };
  const store = env.ORDER_STORE;
  // Serve the shared saved copy while it is fresh, so visitors cannot make the server re-read everything
  const saved = await store.get(SNAPSHOT_KEY).catch(() => null);
  const prev = saved ? (JSON.parse(saved) as ReferralStats) : null;
  if (prev && now - Date.parse(prev.updatedAt) < CACHE_SECONDS * 1000) return new Response(saved, { status: 200, headers });
  try {
    const stats = await buildReferralStats(store, chain, now, await walletInfo(env).catch(() => null));
    const body = JSON.stringify(stats);
    await store.put(SNAPSHOT_KEY, body, { expirationTtl: 7 * 24 * 3600 }).catch(() => undefined);
    return new Response(body, { status: 200, headers });
  } catch (e) {
    console.error('[referral-stats] build failed:', (e as Error)?.message);
    if (saved) return new Response(saved, { status: 200, headers }); // an older copy beats nothing
    return new Response(JSON.stringify({ error: 'Numbers are not available right now. Please try again shortly.' }), { status: 503, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
  }
}
