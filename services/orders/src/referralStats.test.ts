import { describe, expect, it } from 'vitest';
import { buildReferralStats, handleReferralStats } from './referralStats';
import { REFERRAL, type Store } from './referral';

/** In-memory storage with paging like Cloudflare's */
function store(rows: Record<string, string>): Store {
  const m = new Map(Object.entries(rows));
  return {
    get: (async (k: string) => m.get(k) ?? null) as Store['get'],
    put: (async (k: string, v: string) => void m.set(k, v)) as Store['put'],
    delete: (async (k: string) => void m.delete(k)) as Store['delete'],
    list: (async (o: { prefix?: string; limit?: number; cursor?: string } = {}) => {
      const all = [...m.keys()].filter((k) => k.startsWith(o.prefix ?? '')).sort();
      const start = o.cursor ? Number(o.cursor) : 0;
      const end = start + (o.limit ?? 1000);
      const done = end >= all.length;
      return { keys: all.slice(start, end).map((name) => ({ name })), list_complete: done, ...(done ? {} : { cursor: String(end) }) };
    }) as unknown as Store['list'],
  };
}

const W = (n: number) => '0x' + String(n).padStart(40, '0');
const NOW = Date.parse('2026-11-29T12:00:00Z');
const A = W(1); // inviter with 2 counted friends
const B = W(2); // inviter with 1 joined friend, still waiting

describe('referral dashboard numbers', () => {
  it('adds up the funnel, the money, the days and the top inviters, and only shows shortened wallets', async () => {
    const rows: Record<string, string> = {
      [`refj:${W(11)}`]: JSON.stringify({ inviter: A, at: NOW - 3600_000 }),
      [`refj:${W(12)}`]: JSON.stringify({ inviter: A, at: NOW - 3600_000 }),
      [`refj:${W(13)}`]: JSON.stringify({ inviter: B, at: NOW - 3600_000 }),
      [`refj:${W(14)}`]: JSON.stringify({ inviter: B, at: NOW - 3600_000 }),
      [`refwait:${W(13)}`]: '1',
      [`refwait:${W(14)}`]: '1',
      [`refc:${A}:${W(11)}`]: JSON.stringify({ friend: W(11), inviter: A, at: NOW - 1800_000 }),
      [`refc:${A}:${W(12)}`]: JSON.stringify({ friend: W(12), inviter: A, at: NOW - 1800_000 }),
      [`refpay:${A}:1`]: JSON.stringify({ wallet: A, person: A, n: 1, g: REFERRAL.rewardG, at: NOW, status: 'paid' }),
      [`refpay:welcome:${W(11)}`]: JSON.stringify({ wallet: W(11), person: W(11), n: 0, g: REFERRAL.welcomeG, at: NOW, status: 'paid' }),
      [`refpay:welcome:${W(12)}`]: JSON.stringify({ wallet: W(12), person: W(12), n: 0, g: REFERRAL.welcomeG, at: NOW, status: 'pending' }),
      'refpay-total': String(REFERRAL.rewardG + 2 * REFERRAL.welcomeG),
    };
    const chain = { personOf: async (w: string) => (w === W(13) ? W(13) : null), lastClaimedAt: async () => 0 };
    const s = await buildReferralStats(store(rows), chain, NOW);
    expect(s.funnel).toEqual({ joined: 4, waiting: 2, verifiedNotClaimed: 1, notVerified: 1, notChecked: 0, counted: 2, dropped: 0 });
    expect(s.paidG).toBe(REFERRAL.rewardG + REFERRAL.welcomeG);
    expect(s.onItsWayG).toBe(REFERRAL.welcomeG);
    expect(s.committedG).toBe(REFERRAL.rewardG + 2 * REFERRAL.welcomeG);
    expect(s.rewards).toEqual({ inviter: { made: 1, paid: 1 }, welcome: { made: 2, paid: 1 } });
    expect(s.inviters).toEqual({ withJoins: 2, withCounted: 1 });
    expect(s.daily.at(-1)).toEqual({ date: '2026-11-29', joined: 4, counted: 2 });
    expect(s.daily.length).toBe(21);
    expect(s.top[0]).toEqual({ inviter: '0x0000…0001', joined: 2, counted: 2, earnedG: REFERRAL.rewardG });
    expect(JSON.stringify(s)).not.toContain(A); // no full wallet anywhere
  });

  it('works with nothing yet', async () => {
    const s = await buildReferralStats(store({}), { personOf: async () => null, lastClaimedAt: async () => 0 }, NOW);
    expect(s.funnel.joined).toBe(0);
    expect(s.top).toEqual([]);
    expect(s.open).toBe(true);
  });

  it('reads in part and says so when there are more records than one build may read', async () => {
    const rows: Record<string, string> = {};
    for (let i = 1; i <= 700; i++) rows[`refj:${W(1000 + i)}`] = JSON.stringify({ inviter: A, at: NOW });
    const s = await buildReferralStats(store(rows), { personOf: async () => null, lastClaimedAt: async () => 0 }, NOW);
    expect(s.partial).toBe(true);
    expect(s.funnel.joined).toBe(700); // counts come from the key list, so they stay right
  });

  it('serves one saved copy to everyone for 5 minutes instead of re-reading', async () => {
    const st = store({ [`refj:${W(11)}`]: JSON.stringify({ inviter: A, at: NOW }) });
    let reads = 0;
    const chain = { personOf: async () => { reads++; return null; }, lastClaimedAt: async () => 0 };
    const env = { ORDER_STORE: st } as never;
    const first = await (await handleReferralStats(env, chain, NOW)).json();
    await st.put(`refj:${W(12)}`, JSON.stringify({ inviter: A, at: NOW }));
    const second = await (await handleReferralStats(env, chain, NOW + 60_000)).json();
    expect(second).toEqual(first); // still the saved copy
    const later = (await (await handleReferralStats(env, chain, NOW + 6 * 60_000)).json()) as { funnel: { joined: number } };
    expect(later.funnel.joined).toBe(2);
    expect((first as { wallet: unknown }).wallet).toBeNull(); // no referral key in tests
  });
});
