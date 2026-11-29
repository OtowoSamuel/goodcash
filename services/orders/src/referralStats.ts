/**
 * GET /referral/stats: the referral campaign at a glance for the team's dashboard (goodcash.xyz/referrals).
 * Totals and shortened wallets only, the same detail the public stats page shows for cash outs. Read from ORDER_STORE
 * (see the storage list at the top of referral.ts), with the waiting friends checked on the chain to see who has
 * verified but not claimed yet. Cached for 5 minutes.
 */
import { listAll, REFERRAL, type Chain, type Reward, type Store } from './referral';

const CACHE_SECONDS = 300;
const DAYS = 21;
/** Most waiting friends checked on the chain per build; the rest are reported as not checked */
const CHAIN_CHECKS = 60;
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
  funnel: { joined: number; waiting: number; verifiedNotClaimed: number; notVerified: number; notChecked: number; counted: number; dropped: number };
  inviters: { withJoins: number; withCounted: number };
  rewards: { inviter: { made: number; paid: number }; welcome: { made: number; paid: number } };
  daily: Array<{ date: string; joined: number; counted: number }>;
  top: Array<{ inviter: string; joined: number; counted: number; earnedG: number }>;
}

const short = (w: string) => `${w.slice(0, 6)}…${w.slice(-4)}`;
const lagosDay = (ms: number) => new Date(ms + LAGOS_MS).toISOString().slice(0, 10);

async function values<T>(store: Store, names: string[]): Promise<Array<[string, T]>> {
  const out: Array<[string, T]> = [];
  for (const name of names) {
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

export async function buildReferralStats(store: Store, chain: Pick<Chain, 'personOf' | 'lastClaimedAt'>, now = Date.now()): Promise<ReferralStats> {
  const joins = await values<{ inviter: string; at: number }>(store, await listAll(store, 'refj:'));
  const counted = await values<{ friend: string; inviter: string; at: number }>(store, await listAll(store, 'refc:'));
  const rewards = await values<Reward>(store, await listAll(store, 'refpay:'));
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
  const made = { inviter: { made: 0, paid: 0 }, welcome: { made: 0, paid: 0 } };
  const earned = new Map<string, number>();
  for (const [key, r] of rewards) {
    const kind = key.startsWith('refpay:welcome:') ? made.welcome : made.inviter;
    kind.made++;
    if (r.status === 'paid') {
      paidG += r.g;
      kind.paid++;
    } else if (r.status === 'check') needsCheckG += r.g;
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
    funnel: {
      joined: joins.length,
      waiting: waitingNames.length,
      verifiedNotClaimed,
      notVerified,
      notChecked,
      counted: counted.length,
      dropped: Math.max(0, joins.length - counted.length - waitingNames.length),
    },
    inviters: { withJoins: new Set(joins.map(([, j]) => j.inviter)).size, withCounted: new Set(counted.map(([, c]) => c.inviter)).size },
    rewards: made,
    daily: [...byDay.values()],
    top,
  };
}

export async function handleReferralStats(store: Store, chain: Pick<Chain, 'personOf' | 'lastClaimedAt'>): Promise<Response> {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${CACHE_SECONDS}`, 'Access-Control-Allow-Origin': '*' };
  const edge = typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined;
  const cacheKey = new Request('https://cache.goodcash.invalid/referral-stats');
  const hit = await edge?.match(cacheKey);
  if (hit) return new Response(hit.body, { status: 200, headers });
  try {
    const res = new Response(JSON.stringify(await buildReferralStats(store, chain)), { status: 200, headers });
    await edge?.put(cacheKey, res.clone()).catch(() => undefined);
    return res;
  } catch (e) {
    console.error('[referral-stats] build failed:', (e as Error)?.message);
    return new Response(JSON.stringify({ error: 'Numbers are not available right now. Please try again shortly.' }), { status: 503, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
  }
}
