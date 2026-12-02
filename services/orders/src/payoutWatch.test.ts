import { describe, it, expect } from 'vitest';
import { watchPayoutPrice, payoutHealth, PAYOUT_WATCH_KEY } from './payoutWatch';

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

// Paycrest answers by amount: `providers` says which amounts (5 and 100 USDT) have a naira provider
function paycrest(providers: { small: boolean; large: boolean }, emails: { subject: string; text: string }[]): typeof fetch {
  return (async (url: string, init?: RequestInit) => {
    if (String(url).includes('api.resend.com')) {
      emails.push(JSON.parse(String(init?.body)));
      return new Response('{}');
    }
    const amount = Number(/USDT\/(\d+)\//.exec(String(url))?.[1]);
    const has = amount <= 5 ? providers.small : providers.large;
    return has
      ? new Response(JSON.stringify({ status: 'success', data: { sell: { rate: '1430.57' } } }))
      : new Response(JSON.stringify({ status: 'error', message: `no provider available for USDT to NGN conversion with amount ${amount} on celo` }), { status: 404 });
  }) as typeof fetch;
}

describe('payout price watch', () => {
  const base = { RESEND_API_KEY: 'k', SUPPORT_INBOX: 'ops@example.com' };

  it('emails once when cash out pauses, stays quiet while it stays paused, and emails when it is back', async () => {
    const store = kv();
    const env = { ...base, ORDER_STORE: store.ns };
    const emails: { subject: string; text: string }[] = [];

    expect(await watchPayoutPrice(env, 1, paycrest({ small: true, large: true }, emails))).toEqual({ health: 'ok', changed: false });
    expect(emails).toHaveLength(0);

    expect((await watchPayoutPrice(env, 2, paycrest({ small: false, large: false }, emails))).health).toBe('down');
    expect(emails).toHaveLength(1);
    expect(emails[0].subject).toMatch(/PAUSED/);
    expect(emails[0].text).toMatch(/no provider available/);
    expect(emails[0].text).toMatch(/Paycrest team on Telegram/);

    await watchPayoutPrice(env, 3, paycrest({ small: false, large: false }, emails));
    expect(emails).toHaveLength(1);
    expect(await payoutHealth(env)).toEqual({ health: 'down', since: 2 });

    expect((await watchPayoutPrice(env, 4, paycrest({ small: true, large: true }, emails))).health).toBe('ok');
    expect(emails).toHaveLength(2);
    expect(emails[1].subject).toMatch(/back/);
  });

  it('warns about low liquidity when only bigger amounts have no provider', async () => {
    const store = kv();
    const env = { ...base, ORDER_STORE: store.ns };
    const emails: { subject: string; text: string }[] = [];
    expect((await watchPayoutPrice(env, 1, paycrest({ small: true, large: false }, emails))).health).toBe('low');
    expect(emails[0].subject).toMatch(/LOW/);
    expect(JSON.parse(store.map.get(PAYOUT_WATCH_KEY)!)).toEqual({ health: 'low', since: 1 });
  });

  it('still saves the state without email settings', async () => {
    const store = kv();
    const emails: { subject: string; text: string }[] = [];
    await watchPayoutPrice({ ORDER_STORE: store.ns }, 1, paycrest({ small: false, large: false }, emails));
    expect(emails).toHaveLength(0);
    expect(await payoutHealth({ ORDER_STORE: store.ns })).toEqual({ health: 'down', since: 1 });
  });
});
