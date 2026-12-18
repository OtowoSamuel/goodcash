import { describe, expect, it, vi } from 'vitest';
import { assetHealth, priceLooksWrong, RELAY_WATCH_KEY, watchRelay } from './relayWatch';

const p = (usd: number, perUsd: number | null) => ({ usd, perUsd, message: perUsd === null ? '400 no route' : 'ok' });

describe('relay watch', () => {
  it('a price far from the normal price, or no price, counts as broken', () => {
    expect(priceLooksWrong(8800, 8700)).toBe(false);
    expect(priceLooksWrong(16959, 8800)).toBe(true); // 6 Dec 2026: twice the real amount
    expect(priceLooksWrong(5000, 8800)).toBe(true);
    expect(priceLooksWrong(null, 8800)).toBe(true);
    expect(priceLooksWrong(8800, null)).toBe(false);
  });
  it('ok when every size looks right, low with the smallest working size, down when even $20 has no price', () => {
    expect(assetHealth([p(0.7, 8700), p(1.5, 8750), p(3, 8720), p(20, 8800)])).toEqual({ health: 'ok', minUsd: 0.7, refPerUsd: 8800 });
    expect(assetHealth([p(0.7, 16959), p(1.5, 8750), p(3, 8720), p(20, 8800)])).toEqual({ health: 'low', minUsd: 1.5, refPerUsd: 8800 });
    // a broken middle size means the smaller ones are not trusted either
    expect(assetHealth([p(0.7, 8700), p(1.5, null), p(3, 8720), p(20, 8800)])).toEqual({ health: 'low', minUsd: 3, refPerUsd: 8800 });
    expect(assetHealth([p(0.7, 8700), p(1.5, 8750), p(3, 8720), p(20, null)])).toEqual({ health: 'down', minUsd: null, refPerUsd: null });
  });
  it('saves the state every run and emails the support inbox only when it changes', async () => {
    const store = new Map<string, string>();
    const kv = { get: async (k: string, t?: string) => { const v = store.get(k); return v && t === 'json' ? JSON.parse(v) : v ?? null; }, put: async (k: string, v: string) => void store.set(k, v) } as unknown as KVNamespace;
    let small = 8700;
    const emails: string[] = [];
    const fetchFn = vi.fn(async (url: string, init: RequestInit) => {
      if (url.includes('resend')) { emails.push(JSON.parse(String(init.body)).subject); return new Response('{}'); }
      const body = JSON.parse(String(init.body)) as { amount: string };
      const usd = Number(body.amount) / 1e6;
      const per = usd < 1 ? small : 8800;
      return new Response(JSON.stringify({ details: { currencyOut: { amount: (BigInt(Math.round(per * usd * 1e6)) * 10n ** 12n).toString() } } }));
    }) as unknown as typeof fetch;
    const env = { ORDER_STORE: kv, RESEND_API_KEY: 'k', SUPPORT_INBOX: 'team@example.com' };
    expect((await watchRelay(env, 1, fetchFn)).state.g.health).toBe('ok'); // first run: saved, no email
    expect(emails).toEqual([]);
    small = 16959;
    const second = await watchRelay(env, 2, fetchFn);
    expect(second.state.g).toMatchObject({ health: 'low', minUsd: 1.5 });
    expect(emails).toEqual(['[GoodCash] Adding G$ with naira is LIMITED (Relay)']);
    await watchRelay(env, 3, fetchFn); // no change: no second email
    expect(emails).toHaveLength(1);
    expect(JSON.parse(store.get(RELAY_WATCH_KEY)!).since).toBe(2);
  });
});
