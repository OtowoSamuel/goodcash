import { describe, it, expect } from 'vitest';
import { watchOnrampPrice, readOnrampWatch, onrampMaxNaira, ONRAMP_WATCH_KEY } from './onrampWatch';

function kv() {
  const m = new Map<string, string>();
  return {
    map: m,
    ns: {
      get: async (k: string, type?: string) => {
        const v = m.get(k);
        if (v === undefined) return null;
        return type === 'json' ? JSON.parse(v) : v;
      },
      put: async (k: string, v: string) => void m.set(k, v),
    } as unknown as KVNamespace,
  };
}

// Paycrest has a naira-to-dollars provider for top-ups up to `upTo` dollars (null: none at all)
function paycrest(upTo: number | null, emails: { subject: string; text: string }[]): typeof fetch {
  return (async (url: string, init?: RequestInit) => {
    if (String(url).includes('api.resend.com')) {
      emails.push(JSON.parse(String(init?.body)));
      return new Response('{}');
    }
    const usd = Number(/USDC\/([\d.]+)\//.exec(String(url))?.[1]);
    return upTo !== null && usd <= upTo
      ? new Response(JSON.stringify({ status: 'success', data: { buy: { rate: '1476.23' } } }))
      : new Response(JSON.stringify({ status: 'error', message: `no provider available for NGN to USDC conversion with amount ${usd} on base` }), { status: 404 });
  }) as typeof fetch;
}

describe('top-up price watch', () => {
  const base = { RESEND_API_KEY: 'k', SUPPORT_INBOX: 'ops@example.com' };

  it('stays quiet on a healthy first run, emails on each change, and says the most naira that works', async () => {
    const store = kv();
    const env = { ...base, ORDER_STORE: store.ns };
    const emails: { subject: string; text: string }[] = [];

    expect((await watchOnrampPrice(env, 1, paycrest(1000, emails))).state).toMatchObject({ health: 'ok', maxUsd: 100 });
    expect(emails).toHaveLength(0);

    // 7 Dec 2026: only up to about $0.90
    const low = await watchOnrampPrice(env, 2, paycrest(0.9, emails));
    expect(low.state).toMatchObject({ health: 'low', maxUsd: 0.75, rate: 1476.23 });
    expect(onrampMaxNaira(low.state)).toBe(1100);
    expect(emails).toHaveLength(1);
    expect(emails[0].subject).toMatch(/LIMITED/);
    expect(emails[0].text).toMatch(/₦1,100/);
    expect(emails[0].text).toMatch(/Paycrest team on Telegram/);

    await watchOnrampPrice(env, 3, paycrest(0.9, emails));
    expect(emails).toHaveLength(1);
    expect((await readOnrampWatch(store.ns))?.since).toBe(2);

    expect((await watchOnrampPrice(env, 4, paycrest(null, emails))).state.health).toBe('down');
    expect(emails[1].subject).toMatch(/PAUSED/);

    expect((await watchOnrampPrice(env, 5, paycrest(1000, emails))).state.health).toBe('ok');
    expect(emails[2].subject).toMatch(/back/);
    expect(onrampMaxNaira(JSON.parse(store.map.get(ONRAMP_WATCH_KEY)!))).toBeNull();
  });

  it('emails on the first run when top-ups are already in trouble', async () => {
    const emails: { subject: string; text: string }[] = [];
    await watchOnrampPrice({ ...base, ORDER_STORE: kv().ns }, 1, paycrest(0.9, emails));
    expect(emails).toHaveLength(1);
  });
});
