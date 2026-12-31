import { describe, expect, it, vi } from 'vitest';
import { QUEUE_KEY, runBonusEmails, STATE_KEY, type BonusEmailEnv } from './bonusEmail';
import type { FirstBonusState } from './firstBonus';

vi.stubGlobal('setTimeout', ((f: () => void) => { queueMicrotask(f); return 0; }) as never);
const w = (n: number) => `0x${n.toString(16).padStart(40, '0')}`;

function setup(count: number, over: { states?: Record<string, FirstBonusState>; emails?: Record<string, string | null>; down?: string[]; magic?: number; resend?: number; cap?: string } = {}) {
  const kv = new Map<string, string>([[QUEUE_KEY, JSON.stringify(Array.from({ length: count }, (_, i) => w(i + 1)))]]);
  const mails: Array<{ to: string[]; subject: string; text: string }> = [];
  const o = { ...over };
  const env = {
    ORDER_STORE: { get: async (k: string) => kv.get(k) ?? null, put: async (k: string, v: string) => void kv.set(k, v) },
    BONUS_EMAILS_ENABLED: 'true', BONUS_EMAILS_DAILY_CAP: o.cap, MAGIC_SECRET_KEY: 'sk_v2_x', RESEND_API_KEY: 're_x', REFERRAL_KEY: 'k',
  } as unknown as BonusEmailEnv;
  let day = Date.parse('2026-12-31T09:00:00Z');
  const deps = {
    now: () => day,
    stateOf: async (x: string) => o.states?.[x] ?? ({ state: 'ready', days: 3, need: 3 } as FirstBonusState),
    fetch: (async (url: string, init?: RequestInit) => {
      if (url.includes('magic.link')) {
        if (o.magic) return new Response('{}', { status: o.magic });
        const x = new URL(url).searchParams.get('issuer')!.slice(9);
        if (o.down?.includes(x)) return new Response('{}', { status: 500 });
        const e = o.emails && x in o.emails ? o.emails[x] : `${x}@x.test`;
        return e === null ? new Response('{}', { status: 404 }) : Response.json({ email: e });
      }
      if (o.resend) return new Response('{}', { status: o.resend });
      mails.push(JSON.parse(String(init?.body)));
      return Response.json({ id: '1' });
    }) as typeof fetch,
  };
  return { env, deps, mails, kv, o, nextDay: () => { day += 86_400_000; }, at: (iso: string) => { day = Date.parse(iso); } };
}

describe('bonus emails', () => {
  it('does nothing when switched off or without the Magic key', async () => {
    const t = setup(3);
    await runBonusEmails({ ...t.env, BONUS_EMAILS_ENABLED: 'false' }, t.deps);
    await runBonusEmails({ ...t.env, MAGIC_SECRET_KEY: undefined }, t.deps);
    expect(t.mails).toHaveLength(0);
  });

  it('sends the email that fits, skips paid people, people without an email and second wallets', async () => {
    const t = setup(6, {
      states: { [w(2)]: { state: 'claiming', days: 2, need: 3 }, [w(3)]: { state: 'paid', g: 1 }, [w(6)]: { state: 'claiming', days: 1, need: 3 } },
      emails: { [w(4)]: null, [w(5)]: `${w(1).toUpperCase()}@X.test` },
    });
    const { state } = await runBonusEmails(t.env, t.deps);
    expect(t.mails.map((m) => m.subject)).toEqual(['Your GoodCash bonus is ready', 'One more claim to get your GoodCash bonus']);
    expect(state).toMatchObject({ ready: 1, claiming: 1, notNow: 2, noEmail: 1, twice: 1, next: 6 });
    expect(state?.doneAt).toBeTruthy();
    expect([...t.kv.entries()].filter(([k]) => k !== QUEUE_KEY).flat().join()).not.toContain('@'); // no address is kept
    await runBonusEmails(t.env, t.deps);
    expect(t.mails).toHaveLength(2);
  });

  it('goes a few at a time, stops at the daily limit and carries on the next day, nobody twice', async () => {
    const t = setup(40, { cap: '20' });
    for (let i = 0; i < 5; i++) await runBonusEmails(t.env, t.deps);
    expect(t.mails).toHaveLength(20);
    t.nextDay();
    for (let i = 0; i < 5; i++) await runBonusEmails(t.env, t.deps);
    expect(new Set(t.mails.map((m) => m.to[0])).size).toBe(40);
    expect(t.mails).toHaveLength(40);
  });

  it('keeps its place when Magic or Resend refuses, then carries on', async () => {
    for (const bad of [{ magic: 401 }, { resend: 429 }]) {
      const t = setup(2, bad);
      const { state } = await runBonusEmails(t.env, t.deps);
      expect(state).toMatchObject({ next: 0 });
      expect(state?.stopped).toBeTruthy();
      expect(t.kv.get(STATE_KEY)).toContain('stopped');
      t.o.magic = undefined; t.o.resend = undefined;
      await runBonusEmails(t.env, t.deps);
      expect(t.mails).toHaveLength(2);
    }
  });

  it('is never held up by people Magic cannot look up, and tries them once more at the end', async () => {
    const t = setup(30, { down: [w(2), w(3), w(9)] });
    for (let i = 0; i < 2; i++) await runBonusEmails(t.env, t.deps);
    t.o.down = [w(3)];
    let last = null;
    for (let i = 0; i < 3; i++) last = (await runBonusEmails(t.env, t.deps)).state;
    expect(t.mails).toHaveLength(29);
    expect(last).toMatchObject({ failed: 1 });
    expect(last?.doneAt).toBeTruthy();
  });

  it('sends nothing at night, and only checks that the key works', async () => {
    const t = setup(2);
    for (const night of ['2026-12-30T23:30:00Z', '2026-12-31T06:59:00Z', '2026-12-31T19:00:00Z']) {
      t.at(night);
      const { state } = await runBonusEmails(t.env, t.deps);
      expect(state).toMatchObject({ next: 0, keyCheck: 200 });
    }
    expect(t.mails).toHaveLength(0);
    t.at('2026-12-31T07:00:00Z'); // 8am in Nigeria
    await runBonusEmails(t.env, t.deps);
    expect(t.mails).toHaveLength(2);
  });

  it('never says how many bonuses there are', async () => {
    const t = setup(1);
    await runBonusEmails(t.env, t.deps);
    expect(t.mails[0]!.text).not.toMatch(/\b50\b/);
  });
});
