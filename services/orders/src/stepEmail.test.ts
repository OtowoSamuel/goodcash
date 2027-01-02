import { describe, expect, it, vi } from 'vitest';
import { STATE_KEY as BONUS_STATE } from './bonusEmail';
import type { FirstBonusState } from './firstBonus';
import { handleStopEmail, MARK, markNewPerson, runStepEmails, sendTestEmails, STEP_STATE_KEY, TEST_KEY, stepEmail, stepEmailHtml, stopEmailCommand, type Mark, type StepEmailEnv } from './stepEmail';
import type { FaceCheck } from './verified';

vi.stubGlobal('setTimeout', ((f: () => void) => { queueMicrotask(f); return 0; }) as never);
const w = (n: number) => `0x${n.toString(16).padStart(40, '0')}`;
const ZERO = w(0);
const HOUR = 3_600_000;
const START = Date.parse('2027-01-02T09:00:00Z'); // 10am in Lagos

interface Who { at?: number; verified?: boolean; check?: FaceCheck; claims?: number; last?: number; ready?: boolean; email?: string | null; moved?: boolean; reward?: number; holds?: number }
function setup(people: Who[], over: { env?: Partial<StepEmailEnv>; resend?: number; magic?: number; chainDown?: boolean } = {}) {
  const m = new Map<string, { v: string; meta?: unknown }>();
  const kv = {
    get: async (k: string) => m.get(k)?.v ?? null,
    put: async (k: string, v: string, o?: { metadata?: unknown }) => void m.set(k, { v, meta: o?.metadata }),
    delete: async (k: string) => void m.delete(k),
    list: async ({ prefix }: { prefix: string }) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name, metadata: m.get(name)!.meta })), list_complete: true }),
  };
  const env = {
    ORDER_STORE: kv, STEP_EMAILS_ENABLED: 'true', MAGIC_SECRET_KEY: 'sk_x', RESEND_API_KEY: 're_x', REFERRAL_KEY: 'k',
    FIRST_BONUS_ENABLED: 'true', FIRST_BONUS_DAYS: '3', FIRST_BONUS_MAX: '50', FIRST_BONUS_CAP_G: '5100', FIRST_BONUS_UNTIL: '2027-01-31T22:59:59Z', ...over.env,
  } as unknown as StepEmailEnv;
  const t = { now: START, over };
  const who = new Map(people.map((p, i) => [w(i + 1), p]));
  for (const [x, p] of who) {
    m.set(`${MARK}${x}`, { v: '1', meta: { at: p.at ?? START - 2 * HOUR, ...(p.reward ? { g: p.reward } : {}) } });
    if (p.claims) m.set(`claimw:${x}`, { v: JSON.stringify({ n: p.claims, first: START - 30 * HOUR, last: p.last ?? START - 26 * HOUR }) });
  }
  const mails: Array<{ to: string[]; subject: string; text: string; html: string; headers: Record<string, string> }> = [];
  const down = <T>(v: T) => (t.over.chainDown ? null : v);
  const deps = {
    now: () => t.now,
    roots: async (l: string[]) => down(new Map(l.map((x) => [x, who.get(x)!.verified ? x : ZERO]))),
    faceChecks: async (l: string[]) => down(new Map(l.map((x) => [x, who.get(x)!.check ?? ('never' as FaceCheck)]))),
    claimReady: async (l: string[]) => down(new Map(l.map((x) => [x, who.get(x)!.ready !== false]))),
    gHeld: async (l: string[]) => down(new Map(l.map((x) => [x, who.get(x)!.holds ?? 0]))),
    stateOf: async (x: string): Promise<FirstBonusState> => { const n = who.get(x)!.claims ?? 0; return n >= 3 ? { state: 'ready', days: n, need: 3 } : { state: 'claiming', days: n, need: 3 }; },
    movedMoney: async (x: string) => !!who.get(x)!.moved,
    fetch: (async (url: string, init?: RequestInit) => {
      if (url.includes('magic.link')) {
        if (t.over.magic) return new Response('{}', { status: t.over.magic });
        const x = new URL(url).searchParams.get('issuer')!.slice(9);
        const e = who.get(x)!.email === undefined ? `${x}@x.test` : who.get(x)!.email;
        return e === null ? new Response('{}', { status: 404 }) : Response.json({ email: e });
      }
      if (t.over.resend) return new Response('{}', { status: t.over.resend });
      mails.push(JSON.parse(String(init?.body)));
      return Response.json({ id: '1' });
    }) as typeof fetch,
  };
  const run = () => runStepEmails(env, deps);
  return { env, m, mails, t, who, run, subjects: () => mails.map((x) => x.subject), nextDay: () => { t.now += 24 * HOUR; } };
}
const FACE = 'Your free G$ is waiting', CLAIM = "Today's G$ is ready", AGAIN = 'One more face check';

describe('step emails', () => {
  it('sends nothing unless it is switched on, at night, or when Celo cannot be read', async () => {
    for (const env of [{ STEP_EMAILS_ENABLED: 'false' }, { STEP_EMAILS_ENABLED: undefined }, { MAGIC_SECRET_KEY: undefined }]) {
      const s = setup([{}], { env });
      expect((await s.run()).sent).toBe(0);
      expect(s.mails).toHaveLength(0);
    }
    const night = setup([{}]);
    night.t.now = Date.parse('2027-01-02T19:30:00Z');
    await night.run();
    expect(night.mails).toHaveLength(0);
    const down = setup([{}, { verified: true, claims: 1 }], { chainDown: true });
    await down.run();
    expect(down.mails).toHaveLength(0);
  });

  it('gives each person the email for the step they stopped at, closest to the bonus first', async () => {
    const s = setup([
      {}, // no face check
      { verified: true, claims: 1 },
      { check: 'first', claims: 2 }, // ran out
      { verified: true, claims: 2 },
      { at: START - HOUR / 2 }, // came half an hour ago
      { verified: true }, // verified, never claimed
      { verified: true, claims: 3 },
      { verified: true, claims: 1, last: START - HOUR }, // claimed today
      { verified: true, claims: 1, ready: false },
      { check: 'later' }, { check: 'blocked' }, { email: null },
    ]);
    const { state } = await s.run();
    expect(s.subjects()).toEqual([AGAIN, CLAIM, CLAIM, FACE]);
    expect(s.mails[1].text).toContain("You've claimed 2 of 3 days");
    expect(s.mails[2].text).toContain("You've claimed 1 of 3 days");
    expect(state).toMatchObject({ face: 1, claim: 2, again: 1, noEmail: 1, today: 4 });
    await s.run();
    expect(s.mails).toHaveLength(4); // one a day
    expect(JSON.stringify([...s.m])).not.toContain('@'); // no address is kept
  });

  it('stops at 2 for the face check, 3 for claiming and 1 for checking again', async () => {
    const s = setup([{}, { verified: true, claims: 1 }, { check: 'first', claims: 1 }]);
    for (let d = 0; d < 6; d++) { await s.run(); s.nextDay(); }
    const count = (x: string) => s.subjects().filter((y) => y === x).length;
    expect([count(FACE), count(CLAIM), count(AGAIN)]).toEqual([2, 3, 1]);
  });

  it('leaves people alone about the first steps after 14 days, but still says when their face check ran out', async () => {
    const s = setup([{ at: START - 30 * 24 * HOUR }, { at: START - 30 * 24 * HOUR, verified: true, claims: 1 }, { at: START - 30 * 24 * HOUR, check: 'first', claims: 2 }]);
    await s.run();
    expect(s.subjects()).toEqual([AGAIN]);
    expect(s.mails[0].text).not.toMatch(/lasts?( about)? 3 days/);
  });

  it('tells people on the reward list once, only while the G$ is still there and never cashed out', async () => {
    const s = setup([{ reward: 6500, holds: 6722, check: 'first' }, { reward: 6500, holds: 100 }, { reward: 6500, holds: 6605, moved: true }, { reward: 6500, holds: 6605, email: null }]);
    for (let d = 0; d < 3; d++) { await s.run(); s.nextDay(); }
    expect(s.subjects()).toEqual(['Your 6,500 G$ is waiting']);
    expect(s.mails[0].text).toContain('Cash out');
    expect(s.mails[0].text + s.mails[0].html).not.toMatch(/bonus/i);
  });

  it('stops once they do the step', async () => {
    const s = setup([{}]);
    await s.run();
    s.who.get(w(1))!.verified = true;
    s.nextDay();
    await s.run();
    expect(s.mails).toHaveLength(1);
  });

  it('emails one person once, also with two wallets', async () => {
    const s = setup([{ email: 'Ada@x.test' }, { email: 'ada@x.test' }]);
    await s.run();
    expect(s.mails).toHaveLength(1);
    s.nextDay(); await s.run(); s.nextDay(); await s.run();
    expect(s.mails).toHaveLength(2);
  });

  it('shares the daily limit with the bonus emails', async () => {
    const s = setup(Array.from({ length: 30 }, () => ({})), { env: { BONUS_EMAILS_DAILY_CAP: '20' } as Partial<StepEmailEnv> });
    s.m.set(BONUS_STATE, { v: JSON.stringify({ day: '2027-01-02', today: 15 }) });
    await s.run(); await s.run();
    expect(s.mails).toHaveLength(5);
  });

  it('keeps its place when Resend or Magic refuses, and gives up on a wallet Magic cannot look up after 3 tries', async () => {
    const s = setup([{}], { resend: 429 });
    expect((await s.run()).state?.stopped).toBe('resend 429');
    s.t.over.resend = undefined;
    await s.run();
    expect(s.mails).toHaveLength(1);
    const d = setup([{}], { magic: 500 });
    for (let i = 0; i < 4; i++) await d.run();
    expect(d.m.get(`${MARK}${w(1)}`)!.meta).toMatchObject({ x: 1 });
    expect(JSON.parse(d.m.get(STEP_STATE_KEY)!.v).failed).toBe(1);
  });

  it('promises no bonus to someone who cannot get it', async () => {
    const s = setup([{ moved: true }, { check: 'first', claims: 1, moved: true }]);
    await s.run();
    expect(s.mails).toHaveLength(2);
    for (const m of s.mails) expect(m.text + m.html).not.toMatch(/bonus/i);
    const over = setup([{}, { verified: true, claims: 1 }], { env: { FIRST_BONUS_UNTIL: '2027-01-01T00:00:00Z' } as Partial<StepEmailEnv> });
    await over.run();
    expect(over.subjects()).toEqual([FACE]);
    expect(over.mails[0].text).not.toMatch(/bonus/i);
  });

  it('never shows a limit, and always says why and how to stop', () => {
    for (const kind of ['face', 'claim', 'again'] as const) {
      const words = { kind, days: 1, need: 3, bonusG: 5100 };
      expect(stepEmail(words).small).toContain('Once per person. While bonuses last.');
      const html = stepEmailHtml(words, 'https://api.goodcash.xyz/email/stop?p=x');
      expect(html).toContain('5,100 G$');
      expect(html).toContain('Stop these emails');
      expect(html).not.toMatch(/\b50\b(?!px)|1,000 (users|people)/);
    }
    // Pictures come from our own site only
    expect(stepEmailHtml({ kind: 'face', days: 0, need: 3, bonusG: 5100 }, 'x').match(/<img src="([^"]+)/g)!.every((x) => x.includes('https://goodcash.xyz/email/'))).toBe(true);
  });

  it('stops from the link only after a tap, and keeps them stopped', async () => {
    const s = setup([{}]);
    await s.run();
    const p = new URL(s.mails[0].headers['List-Unsubscribe'].slice(1, -1)).searchParams.get('p')!;
    const ask = await handleStopEmail(s.env, 'GET', p);
    expect(await ask.text()).toContain('Stop these emails?');
    s.nextDay();
    expect(s.m.has(`smail:stop:${p}`)).toBe(false);
    expect(await (await handleStopEmail(s.env, 'POST', p)).text()).toContain('Done');
    await s.run();
    expect(s.mails).toHaveLength(1);
    // Made-up links store nothing
    for (const bad of [null, 'x', 'a'.repeat(64)]) expect((await handleStopEmail(s.env, 'POST', bad)).status).toBe(404);
    expect(s.m.has(`smail:stop:${'a'.repeat(64)}`)).toBe(false);
  });

  it('lets the founder stop someone who replied STOP', async () => {
    const s = setup([{ email: 'Ada@x.test' }]);
    expect(await stopEmailCommand(s.env, 'hello')).toContain('/stopmail');
    expect(await stopEmailCommand(s.env, 'ada@x.test')).toContain('Done');
    await s.run();
    expect(s.mails).toHaveLength(0);
  });

  it('sends the four test emails once, to the one address, while sending is off', async () => {
    const s = setup([{}], { env: { STEP_EMAILS_ENABLED: 'false' } });
    const to: string[] = [];
    const f = (async (_: string, init?: RequestInit) => { to.push(...JSON.parse(String(init?.body)).to); return Response.json({}); }) as typeof fetch;
    expect(await sendTestEmails(s.env, f)).toBe(0);
    await s.env.ORDER_STORE.put(TEST_KEY, 'me@x.test');
    expect(await sendTestEmails(s.env, f)).toBe(4);
    expect(await sendTestEmails(s.env, f)).toBe(0);
    expect(to).toEqual(Array(4).fill('me@x.test'));
    expect(JSON.stringify([...s.m])).not.toContain('@');
  });

  it('marks a new person, and never breaks when it cannot', async () => {
    const s = setup([]);
    await markNewPerson(s.env.ORDER_STORE, '0xAB', START);
    expect(s.m.get(`${MARK}0xab`)!.meta).toEqual({ at: START } satisfies Mark);
    await expect(markNewPerson({ put: async () => { throw new Error('full'); } } as never, '0xab', 1)).resolves.toBeUndefined();
  });
});
