import { describe, expect, it } from 'vitest';
import { count, founderData, hasFounderLink, invitesReply, isFounder, LINK_DAYS, type FriendRow, type InviterRow, readPeople, type Overview, type PersonView, type Row } from './inviteFounder';
import { checkHold, joinInvite, type InviteEnv } from './invite';
import { recordBonusAnswer } from './bonusSteps';
import { checkVerified, recordInviteStep, recordJoinRefusal } from './inviteSteps';
import { fakeLockNamespace } from './lock.fake';
import { handleTelegramWebhook, INVITES_PAGE, REFERRALS_PAGE, webhookSecret } from './telegram';
import type { Chain } from './referral';

const DAY = 86_400_000;
const NOW = Date.UTC(2027, 0, 20, 12);
const ME = '0x' + 'a'.repeat(40);
const F = (i: number) => '0x' + String(i).padStart(40, 'b');
const ID = (i: number) => String(i).padStart(16, '0');

function setup(enabled = 'true') {
  const m = new Map<string, { v: string; meta?: unknown }>();
  const kv = {
    get: async (k: string) => m.get(k)?.v ?? null,
    put: async (k: string, v: string, o?: { metadata?: unknown }) => void m.set(k, { v, meta: o?.metadata }),
    delete: async (k: string) => void m.delete(k),
    list: async ({ prefix }: { prefix: string }) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((name) => ({ name, metadata: m.get(name)!.meta })), list_complete: true }),
  };
  const env = { ORDER_STORE: kv, KEY_LOCK: fakeLockNamespace(), INVITE_ENABLED: enabled, FIRST_BONUS_ENABLED: 'true', FIRST_BONUS_UNTIL: '2027-01-31T22:59:59Z', FIRST_BONUS_DAYS: '3', FIRST_BONUS_MAX: '50' } as unknown as InviteEnv;
  const put = (k: string, v: object) => m.set(k, { v: JSON.stringify(v), meta: v });
  put('inv:pot', {}); m.set('inv:pot', { v: '100000' });
  const step = (body: object, at: number) => recordInviteStep(env, body, at);
  const signIn = async (w: string, at: number, id?: number) => { if (id !== undefined) await step({ step: 'link', ref: ME, id: ID(id) }, at - 60_000); await step({ step: 'in', wallet: w, ref: ME, ...(id !== undefined ? { id: ID(id) } : {}) }, at); };
  const accept = (w: string, at: number) => { put(`invs:acc:${w}`, { i: ME, at }); put(`inv:hold:${w}`, { i: ME, at }); };
  const claims = (w: string, n: number, last: number) => put(`claimw:${w}`, { n, first: last - (n - 1) * DAY, last });
  const fb = (w: string, s: string, at: number, more = {}) => m.set(`fbstep:${w}:${s}`, { v: '1', meta: { at, ...more } });
  const see = async (range: 'all' | '7d' | 'today' = 'all') => count(await readPeople(env, NOW), range, NOW);
  const reached = (o: Pick<Overview, 'steps'>) => Object.fromEntries(o.steps.map((s) => [s.key, [s.reached, s.stopped, s.going]]));
  return { m, env, put, step, signIn, accept, claims, fb, see, reached };
}
const who = async (w: string) => ({ name: `n${w.slice(-1)}`, avatar: 4 });

describe('what the app may save', () => {
  it('saves nothing while invites are off', async () => {
    const s = setup('false');
    expect(await s.step({ step: 'link', ref: ME, id: ID(1) }, NOW)).toBe(false);
    expect(await s.step({ step: 'in', wallet: F(1), ref: ME }, NOW)).toBe(false);
    await recordJoinRefusal(s.env, F(1), { ok: false, reason: 'self' }, NOW);
    expect([...s.m.keys()]).toEqual(['inv:pot']);
  });

  it('ignores wrong input, and errors from wallets that came with no invite', async () => {
    const s = setup();
    for (const b of [null, {}, { step: 'link', ref: ME, id: 'x' }, { step: 'link', id: ID(1) }, { step: 'in', wallet: ME, ref: ME }, { step: 'in', wallet: 'x', ref: ME }, { step: 'tap', wallet: F(1) }, { step: 'claim', wallet: F(1), why: 'failed' }, { step: 'bonus', wallet: F(1) }]) expect(await s.step(b as object, NOW)).toBe(false);
    await s.signIn(F(1), NOW);
    expect(await s.step({ step: 'claim', wallet: F(1), why: '<b>anything</b>' }, NOW)).toBe(false);
    expect([...s.m.keys()].sort()).toEqual(['inv:pot', `invs:in:${F(1)}`]);
  });

  it('keeps the first link and sign in, and counts repeated errors', async () => {
    const s = setup();
    await s.signIn(F(1), NOW, 1);
    await s.signIn(F(1), NOW + 5000, 1);
    await s.step({ step: 'claim', wallet: F(1), why: 'failed' }, NOW);
    await s.step({ step: 'claim', wallet: F(1), why: 'failed' }, NOW + 1);
    expect(s.m.get(`invs:in:${F(1)}`)?.meta).toEqual({ i: ME, at: NOW, l: ID(1), la: NOW - 60_000 });
    expect(s.m.get(`invs:err:${F(1)}:claim`)?.meta).toEqual({ at: NOW + 1, r: 'failed', c: 2 });
  });
});

describe('where each friend is', () => {
  it('puts everyone on one step, and the numbers add up', async () => {
    const s = setup();
    const old = NOW - 5 * DAY;
    for (const i of [20, 21]) await s.step({ step: 'link', ref: ME, id: ID(i) }, old); // never signed in
    await s.signIn(F(1), old, 1); // stopped before accepting
    await s.signIn(F(2), old, 2); s.accept(F(2), old); // stopped before verifying
    s.accept(F(3), NOW - DAY); // still going, and its sign in was missed
    s.accept(F(4), old); s.claims(F(4), 1, old + DAY); // claimed once, stopped
    s.accept(F(5), old); s.claims(F(5), 2, NOW - DAY); // claimed twice, still going
    s.accept(F(6), old); s.claims(F(6), 3, NOW - 3 * DAY); // no Join us
    s.accept(F(7), old); s.claims(F(7), 3, NOW - 3 * DAY); s.fb(F(7), 'bank', NOW - 3 * DAY); // no bonus
    s.accept(F(8), old); s.claims(F(8), 4, NOW - 2 * DAY); s.fb(F(8), 'ask', NOW - DAY, { r: 'paid' });
    const o = await s.see();
    expect(s.reached(o)).toEqual({ link: [10, 2, 0], in: [8, 1, 0], acc: [7, 1, 1], ver: [5, 0, 0], c1: [5, 1, 0], c2: [4, 0, 1], c3: [3, 1, 0], join: [2, 0, 0], bank: [2, 1, 0], bonus: [1, 0, 0] });
    expect(o).toMatchObject({ joined: 7, bonus: 1, going: 2, stopped: 4 });
    expect(o.joined).toBe(o.bonus + o.going + o.stopped);
    for (const [i, st] of o.steps.entries()) if (i < o.steps.length - 1) expect(st.reached - st.stopped - st.going).toBe(o.steps[i + 1].reached);
  });

  it('says stopped only after 2 full days', async () => {
    const s = setup();
    s.accept(F(1), NOW - 2 * DAY + 1);
    expect((await s.see()).stopped).toBe(0);
    s.accept(F(1), NOW - 2 * DAY);
    expect(await s.see()).toMatchObject({ stopped: 1, worst: 'acc' });
  });

  it('7 days and Today look at when people started', async () => {
    const s = setup();
    s.accept(F(1), NOW - 9 * DAY);
    s.accept(F(2), NOW - 3 * DAY);
    s.accept(F(3), Date.UTC(2027, 0, 19, 23, 5)); // 00:05 in Lagos, so today there
    expect([(await s.see()).joined, (await s.see('7d')).joined, (await s.see('today')).joined]).toEqual([3, 2, 1]);
  });

  it('shows the reason for the step they are on, and forgets errors they got past', async () => {
    const s = setup();
    const old = NOW - 5 * DAY;
    await s.signIn(F(1), old);
    await recordJoinRefusal(s.env, F(1), { ok: false, reason: 'already_used' }, old);
    await s.signIn(F(2), old); s.accept(F(2), old);
    await s.step({ step: 'claim', wallet: F(2), why: 'failed' }, old);
    s.claims(F(2), 1, old + DAY); // it worked the next day
    await s.signIn(F(3), old); s.accept(F(3), old); s.claims(F(3), 3, old + 2 * DAY);
    await recordBonusAnswer(s.env, F(3), { ok: false, reason: 'bank_used' }, old + 2 * DAY);
    await recordBonusAnswer(s.env, F(3), { ok: false, reason: 'bank_used' }, old + 2 * DAY + 1);
    const o = await s.see();
    expect(o.why).toEqual([{ text: 'Bank already used for a bonus', where: 'Getting the bonus', count: 1 }, { text: 'Not a new person', where: 'Accepting the invite', count: 1 }]);
    expect(o.noError).toBe(1);
    expect((await founderData(s.env, null, { person: F(3) }, who, NOW) as PersonView).reason).toMatchObject({ text: 'Bank already used for a bonus', tries: 2 });
  });

  it('remembers friends who lost their place, and who accepted and verified for real', async () => {
    const s = setup();
    const person = new Map<string, string>();
    const chain = { personOf: async (w: string) => person.get(w) ?? null, firstUseAt: async () => null, lastClaimedAt: async () => 0, verifySignature: async () => true } as Chain;
    const at = NOW - 8 * DAY;
    for (const i of [1, 2]) expect((await joinInvite(s.env, chain, { wallet: F(i), ref: ME, issuedAt: at, signature: '0x12' }, at)).ok).toBe(true);
    person.set(F(2), F(2));
    expect(await checkVerified(s.env, chain, at + DAY)).toBe(1);
    expect(await checkHold(s.env, chain, async () => true, F(1), { i: ME, at }, NOW, new Set())).toBe('dropped');
    const o = await s.see();
    expect(s.reached(o)).toMatchObject({ acc: [2, 1, 0], ver: [1, 1, 0] });
    expect(o.why).toEqual([{ text: 'Ran out of time to verify', where: 'Lost their place', count: 1 }]);
  });

  it('is fine with nobody at all', async () => {
    expect(await setup().see()).toMatchObject({ joined: 0, going: 0, stopped: 0, worst: null, why: [], noError: 0 });
  });
});

describe('the page', () => {
  it('lists one step, stopped longest first, and pages through a long list', async () => {
    const s = setup();
    for (let i = 1; i <= 35; i++) s.accept(F(i), NOW - (4 + i) * (DAY / 2));
    s.accept(F(40), NOW - 1000);
    await s.step({ step: 'tap', wallet: F(35) }, NOW);
    const a = (await founderData(s.env, null, { step: 'acc' }, who, NOW)) as { total: number; stopped: number; going: number; rows: Row[] };
    expect(a).toMatchObject({ total: 36, stopped: 35, going: 1 });
    expect(a.rows).toHaveLength(30);
    expect(a.rows[0]).toMatchObject({ w: F(35), stopped: true, note: 'Opened GoodDollar, did not finish' });
    const b = (await founderData(s.env, null, { step: 'acc', from: 30 }, who, NOW)) as typeof a;
    expect(b.rows.map((r) => r.w).at(-1)).toBe(F(40));
    expect(await founderData(s.env, null, { step: 'link' }, who, NOW)).toBeNull();
    expect(await founderData(s.env, null, { step: 'nope' }, who, NOW)).toBeNull();
  });

  it('shows one person step by step, with the refusal in its place', async () => {
    const s = setup();
    const t = NOW - 3 * DAY;
    await s.signIn(F(1), t, 1); s.accept(F(1), t + 1); s.claims(F(1), 3, t + 2); s.fb(F(1), 'join', t + 3); s.fb(F(1), 'bank', t + 4); s.fb(F(1), 'ask', t + 5, { r: 'bank_used', c: 3 });
    const p = (await founderData(s.env, null, { person: F(1).toUpperCase().replace('0X', '0x') }, who, NOW)) as PersonView;
    expect(p.rows.map((r) => r.name)).toEqual(['Opened the link', 'Signed in', 'Accepted the invite', 'Verified', 'Claimed 3 days', 'Joined us', 'Added a bank', 'Bonus refused', 'Got the bonus']);
    expect(p.rows.at(-1)!.at).toBeNull();
    expect(p).toMatchObject({ stopped: true, reason: { text: 'Bank already used for a bonus', tries: 3 }, inviter: { name: 'na' } });
    s.claims(F(1), 1, t + 2);
    const q = (await founderData(s.env, null, { person: F(1) }, who, NOW)) as PersonView;
    expect(q.rows.slice(-5).map((r) => r.name)).toEqual(['Claimed 1 day', 'Claimed 3 days', 'Joined us', 'Added a bank', 'Got the bonus']);
    expect(await founderData(s.env, null, { person: F(9) }, who, NOW)).toBeNull();
  });
});

describe('only the founder', () => {
  const TOKEN = '12345:test-token';
  const env = { TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_OWNER_ID: '555' };
  const mac = async (key: Uint8Array<ArrayBuffer>, text: string) => new Uint8Array(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), new TextEncoder().encode(text)));
  const raw = (t: string) => new TextEncoder().encode(t) as Uint8Array<ArrayBuffer>;
  const sign = async (o: { id?: number; at?: number; token?: string } = {}) => {
    const d = new URLSearchParams({ auth_date: String(Math.floor((o.at ?? NOW) / 1000)), query_id: 'AA', user: JSON.stringify({ id: o.id ?? 555, first_name: 'O & O' }), signature: 'x' });
    const text = [...d].map(([k, v]) => `${k}=${v}`).sort().join('\n');
    d.set('hash', [...(await mac(await mac(raw('WebAppData'), o.token ?? TOKEN), text))].map((b) => b.toString(16).padStart(2, '0')).join(''));
    return `tma ${d}`;
  };
  it('lets in Telegram\'s real sign-in for the founder, and nobody else', async () => {
    expect(await isFounder(await sign(), env, NOW)).toBe(true);
    expect(await isFounder(await sign({ id: 7 }), env, NOW)).toBe(false);
    expect(await isFounder(await sign({ token: '1:other' }), env, NOW)).toBe(false);
    expect(await isFounder((await sign({ id: 7 })).replace('%22id%22%3A7', '%22id%22%3A555'), env, NOW)).toBe(false);
    expect(await isFounder(await sign({ at: NOW - 13 * 3600_000 }), env, NOW)).toBe(false);
    expect(await isFounder(await sign({ at: NOW + 3600_000 }), env, NOW)).toBe(false);
    for (const h of [null, '', 'tma ', 'tma hash=', 'Bearer x', (await sign()).slice(4)]) expect(await isFounder(h, env, NOW)).toBe(false);
    expect(await isFounder(await sign(), { TELEGRAM_OWNER_ID: '555' }, NOW)).toBe(false);
    expect(await isFounder(await sign(), { TELEGRAM_BOT_TOKEN: TOKEN }, NOW)).toBe(false);
  });

  it('the Telegram message says where people stopped and has the button', async () => {
    const s = setup();
    s.accept(F(1), NOW - 3 * DAY);
    s.accept(F(2), NOW - 3 * DAY); s.claims(F(2), 2, NOW - 3 * DAY);
    const r = await invitesReply(s.env, null, '', NOW);
    for (const line of ['2 joined, 0 got their bonus', '0 still going, 2 stopped', '1 before verifying', '1 after 2 days']) expect(r.text.split('\n')).toContain(line);
    expect(r.button).toBe(true);
    expect((await invitesReply(s.env, null, 'off', NOW)).button).toBe(false);

    const sent: Array<Record<string, unknown>> = [];
    const fetchFn = async (_u: string, init?: RequestInit) => { sent.push(JSON.parse(String(init?.body))); return new Response('{"ok":true}'); };
    const tg = { ...env, TELEGRAM_BOT_ENABLED: 'true', ORDER_STORE: s.env.ORDER_STORE } as unknown as Parameters<typeof handleTelegramWebhook>[1];
    const ask = async (id: number) => handleTelegramWebhook(new Request('https://x/', { method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': await webhookSecret(TOKEN) }, body: JSON.stringify({ message: { message_id: 1, chat: { id, type: 'private' }, from: { id, first_name: 'x' }, text: '/invites' } }) }), tg, { fetchFn, readMoneyPeople: async () => 0, invites: (a) => invitesReply(s.env, null, a, NOW) });
    await ask(7);
    expect(sent).toHaveLength(0);
    await ask(555);
    expect(sent[0].reply_markup).toEqual({ inline_keyboard: [[{ text: 'See everyone', web_app: { url: INVITES_PAGE } }], [{ text: 'See who is inviting', web_app: { url: REFERRALS_PAGE } }]] });
  });
});

describe('who is inviting', () => {
  const YOU = '0x' + 'c'.repeat(40);
  type List = { total: number; friends: number; toCome: number; rows: InviterRow[] };
  type One = InviterRow & { rows: FriendRow[] };
  const world = () => {
    const s = setup();
    const join = (w: string, i: string, at: number) => { s.put(`invs:in:${w}`, { i, at }); s.put(`invs:acc:${w}`, { i, at }); };
    const done = (w: string, i: string, st: string) => { join(w, i, NOW - 6 * DAY); s.put(`invs:ver:${w}`, { at: NOW - 5 * DAY }); s.claims(w, 3, NOW - DAY); s.fb(w, 'bank', NOW - DAY); s.fb(w, 'ask', NOW - DAY, { r: 'paid' }); s.put(`inv:pay:p${w}`, { to: i, f: w, g: 2000, at: NOW, s: st }); };
    done(F(1), ME, 'paid');
    done(F(2), ME, 'pending');
    join(F(3), ME, NOW - 3 * DAY); // accepted, stopped
    join(F(4), ME, NOW - 9 * DAY); s.put(`invs:end:${F(4)}`, { at: NOW - 2 * DAY, r: 'unverified' }); // lost their place
    s.put(`invs:in:${F(5)}`, { i: ME, at: NOW - 3600_000 }); // never accepted
    join(F(6), YOU, NOW - 3600_000); s.put(`invs:ver:${F(6)}`, { at: NOW - 1800_000 }); s.claims(F(6), 1, NOW - 600_000);
    return s;
  };

  it('adds up what each inviter earned and may still earn', async () => {
    const d = (await founderData(world().env, null, { view: 'inviters' }, who, NOW)) as List;
    expect([d.total, d.friends, d.toCome]).toEqual([2, 6, 4000]);
    expect(d.rows[0]).toMatchObject({ w: ME, friends: 5, finished: 2, earned: 4000, sent: 2000, toCome: 2000 });
    expect(d.rows[1]).toMatchObject({ w: YOU, friends: 1, finished: 0, earned: 0, sent: 0, toCome: 2000 });
  });

  it('shows how far each friend got, and never a friend\'s wallet', async () => {
    const d = (await founderData(world().env, null, { inviter: ME }, who, NOW)) as One;
    expect(d.rows.map((r) => [r.name, r.step, r.state, r.counts]).sort()).toEqual([['nb1', 6, 'sent', true], ['nb2', 6, 'due', true], ['nb3', 1, 'stopped', true], ['nb4', 1, 'lost', false], ['nb5', 0, 'going', false]].map(([n, ...r]) => [`n${String(n).slice(-1)}`, ...r]).sort());
    for (const i of [1, 2, 3, 4, 5]) expect(JSON.stringify(d)).not.toContain(F(i));
    expect(((await founderData(world().env, null, { inviter: YOU }, who, NOW)) as One).rows[0]).toMatchObject({ step: 2, days: 1, state: 'going' });
    expect(await founderData(world().env, null, { inviter: F(9) }, who, NOW)).toBeNull();
    expect(await founderData(world().env, null, { inviter: 5 }, who, NOW)).toBeNull();
  });
});

describe('the private link', () => {
  it('works until it is old or replaced, and the code itself is never stored', async () => {
    const s = setup();
    const code = (t: string) => /#k=([0-9a-f]{64})/.exec(t)![1];
    const first = code((await invitesReply(s.env, null, 'link', NOW)).text);
    const ok = (c: string, at = NOW) => hasFounderLink(`link ${c}`, s.env.ORDER_STORE, at);
    expect(await ok(first)).toBe(true);
    expect([...s.m.values()].some((v) => v.v.includes(first))).toBe(false);
    expect(await ok(first, NOW + LINK_DAYS * DAY)).toBe(false);
    const second = code((await invitesReply(s.env, null, 'link', NOW)).text);
    expect([await ok(first), await ok(second)]).toEqual([false, true]);
    for (const h of [null, '', 'link ', `link ${'0'.repeat(64)}`, `tma ${second}`, second]) expect(await hasFounderLink(h, s.env.ORDER_STORE, NOW)).toBe(false);
    expect(await hasFounderLink(`link ${second}`, setup().env.ORDER_STORE, NOW)).toBe(false);
  });
});
