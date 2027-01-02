import { describe, expect, it } from 'vitest';
import { alertInvites, checkInvites, HOLD_DAYS, INVITE_G, inviteCommand, inviteState, inviteView, joinInvite, payInvites, VERIFY_DAYS, type InviteEnv, type Pay } from './invite';
import { invitesReply } from './inviteFounder';
import { fakeLockNamespace } from './lock.fake';
import { buildJoinMessage, type Chain, type Payer } from './referral';
import { decide } from './telegram';

const NOW = Date.UTC(2027, 0, 5, 12);
const DAY = 86_400_000;
const E18 = 10n ** 18n;
const ME = '0x' + 'a'.repeat(40);
const F = (i: number) => '0x' + String(i).padStart(40, '1');

function setup(o: { pot?: number; env?: Partial<InviteEnv>; walletG?: bigint; fail?: boolean } = {}) {
  const m = new Map<string, { v: string; meta?: unknown }>();
  const kv = {
    get: async (k: string) => m.get(k)?.v ?? null,
    put: async (k: string, v: string, opt?: { metadata?: unknown }) => void m.set(k, { v, meta: opt?.metadata }),
    delete: async (k: string) => void m.delete(k),
    list: async ({ prefix, limit = 1000, cursor }: { prefix: string; limit?: number; cursor?: string }) => {
      const all = [...m.keys()].filter((k) => k.startsWith(prefix)).sort();
      const at = Number(cursor ?? 0);
      const more = at + limit < all.length;
      return { keys: all.slice(at, at + limit).map((name) => ({ name, metadata: m.get(name)!.meta })), list_complete: !more, ...(more ? { cursor: String(at + limit) } : {}) };
    },
  };
  const env = { ORDER_STORE: kv, KEY_LOCK: fakeLockNamespace(), INVITE_ENABLED: 'true', REFERRAL_PAY_ENABLED: 'true', FIRST_BONUS_ENABLED: 'true', FIRST_BONUS_UNTIL: '2027-01-31T22:59:59Z', FIRST_BONUS_DAYS: '3', FIRST_BONUS_MAX: '50', ...o.env } as unknown as InviteEnv;
  const person = new Map<string, string>([[ME, ME]]);
  const used = new Map<string, number>();
  const chain: Chain = {
    personOf: async (w) => person.get(w) ?? null,
    firstUseAt: async (w) => used.get(w) ?? null,
    lastClaimedAt: async () => 0,
    verifySignature: async (w, message, s) => s === sig(w, message),
  };
  const sends: Array<{ to: string; wei: bigint; nonce: number }> = [];
  const receipts = { now: 'success' as 'success' | 'reverted' | null };
  const payer: Payer = {
    address: F(99), gBalance: async () => o.walletG ?? 1_000_000n * E18, celoBalance: async () => E18, nonce: async () => 7,
    sendG: async (to, wei, nonce) => { if (o.fail) throw new Error('timeout'); sends.push({ to, wei, nonce }); return '0x' + 'ab'.repeat(32); },
    receipt: async () => receipts.now,
  };
  m.set('inv:pot', { v: String(o.pot ?? 100_000) });
  const join = (f: string, ref = ME, at = NOW) => joinInvite(env, chain, { wallet: f, ref, issuedAt: at, signature: sig(f, buildJoinMessage(f, ref, at)) }, at, async () => undefined);
  const claims = (f: string, n: number, first = NOW) => m.set(`claimw:${f}`, { v: JSON.stringify({ n, first, last: first }) });
  const bonus = (f: string, at = NOW + 3 * DAY, status = 'paid') => { person.set(f, person.get(f) ?? f); claims(f, 3); m.set(`fbonus:paid:${person.get(f)}`, { v: JSON.stringify({ wallet: f, g: 4900, at, status, hash: '0x1' }) }); };
  const run = (at = NOW + 3 * DAY) => checkInvites(env, chain, payer, at);
  const pays = () => [...m].filter(([k]) => k.startsWith('inv:pay:')).map(([, x]) => JSON.parse(x.v) as Pay);
  const keys = (p: string) => [...m.keys()].filter((k) => k.startsWith(p));
  return { m, env, chain, person, used, payer, sends, receipts, join, claims, bonus, run, pays, keys };
}
const sig = (w: string, message: string) => '0x' + [...new TextEncoder().encode(`${w}|${message}`)].map((b) => b.toString(16).padStart(2, '0')).join('');

describe('invite friends: joining', () => {
  it('sets the reward aside, once per friend', async () => {
    const s = setup();
    expect(await s.join(F(1))).toEqual({ ok: true, days: 3 });
    expect(await s.join(F(1))).toEqual({ ok: false, reason: 'already' });
    expect(s.keys('inv:hold:')).toHaveLength(1);
  });

  it('refuses people who are not new, yourself, and a signature that is not theirs', async () => {
    const s = setup();
    s.claims(F(1), 2, NOW - 2 * DAY);
    expect(await s.join(F(1))).toEqual({ ok: false, reason: 'already_used' });
    s.used.set(F(2), 1);
    expect(await s.join(F(2))).toEqual({ ok: false, reason: 'already_used' });
    s.person.set(F(3), F(4)); // a fresh wallet of someone who already claims here
    s.claims(F(4), 5, NOW - 9 * DAY);
    expect(await s.join(F(3))).toEqual({ ok: false, reason: 'already_used' });
    s.person.set(F(5), ME);
    expect(await s.join(F(5))).toEqual({ ok: false, reason: 'self' });
    expect(await s.join(ME)).toEqual({ ok: false, reason: 'self' });
    expect(await joinInvite(s.env, s.chain, { wallet: F(6), ref: ME, issuedAt: NOW, signature: '0x12' }, NOW)).toEqual({ ok: false, reason: 'bad_signature' });
    expect(s.keys('inv:hold:')).toHaveLength(0);
  });

  it('lets someone in who claimed for the first time minutes before accepting', async () => {
    const s = setup();
    s.claims(F(1), 1, NOW - 60_000);
    expect((await s.join(F(1))).ok).toBe(true);
  });

  it('never sets aside more than the pot, even when friends join together', async () => {
    const s = setup({ pot: 2 * INVITE_G });
    const rs = await Promise.all([1, 2, 3, 4].map((i) => s.join(F(i))));
    expect(rs.filter((r) => r.ok)).toHaveLength(2);
    expect(rs.filter((r) => !r.ok).every((r) => !r.ok && r.reason === 'ended')).toBe(true);
    expect(await inviteState(s.env, NOW)).toBe('over');
  });

  it('is closed when off, with no pot, stopped, or when the bonus has ended or has no places', async () => {
    expect(await inviteState(setup({ env: { INVITE_ENABLED: 'false' } }).env, NOW)).toBe('off');
    expect(await inviteState(setup({ pot: 0 }).env, NOW)).toBe('over');
    expect(await inviteState(setup({ env: { FIRST_BONUS_UNTIL: '2027-01-01T00:00:00Z' } }).env, NOW)).toBe('over');
    const full = setup({ env: { FIRST_BONUS_MAX: '1' } });
    full.bonus(F(9));
    expect(await inviteState(full.env, NOW)).toBe('over');
    const s = setup();
    expect(await inviteState(s.env, NOW)).toBe('open');
    await inviteCommand(s.env, 'off', NOW);
    expect(await inviteState(s.env, NOW)).toBe('over');
    await inviteCommand(s.env, 'on', NOW);
    expect(await inviteState(s.env, NOW)).toBe('open');
  });
});

describe('invite friends: counting and paying', () => {
  it('pays 2,000 G$ once the friend got the bonus, and only once', async () => {
    const s = setup();
    await s.join(F(1));
    s.claims(F(1), 3);
    s.person.set(F(1), F(1));
    expect(await s.run()).toMatchObject({ counted: 0, waiting: 1 }); // 3 claims alone are not enough
    s.bonus(F(1));
    expect(await s.run()).toMatchObject({ counted: 1 });
    expect(await payInvites(s.env, s.payer, NOW + 3 * DAY)).toEqual({ paid: 1, check: 0 });
    await s.run();
    await payInvites(s.env, s.payer, NOW + 3 * DAY);
    expect(s.sends).toEqual([{ to: ME, wei: 2000n * E18, nonce: 7 }]);
    expect(s.pays()[0]).toMatchObject({ s: 'paid', ok: true, g: 2000 });
    expect(s.keys('inv:hold:')).toHaveLength(0);
  });

  it('waits while the bonus is unproven, and for an inviter who is not verified yet', async () => {
    const s = setup();
    await s.join(F(1));
    s.bonus(F(1), NOW + 3 * DAY, 'check');
    expect(await s.run()).toMatchObject({ waiting: 1 });
    s.bonus(F(1));
    s.receipts.now = null;
    expect(await s.run()).toMatchObject({ waiting: 1 });
    s.receipts.now = 'success';
    s.person.delete(ME);
    expect(await s.run()).toMatchObject({ waiting: 1 });
    s.person.set(ME, ME);
    expect(await s.run()).toMatchObject({ counted: 1 });
  });

  it('counts a person once, even with two wallets and two inviters', async () => {
    const s = setup();
    const other = F(50);
    s.person.set(other, other);
    await s.join(F(1));
    await s.join(F(2), other);
    s.person.set(F(1), F(1));
    s.person.set(F(2), F(1));
    s.bonus(F(1));
    s.claims(F(2), 3);
    expect(await s.run()).toEqual({ counted: 1, waiting: 0, dropped: 1 });
    expect(s.pays()).toHaveLength(1);
  });

  it('never pays someone for their own second wallet, verified after joining', async () => {
    const s = setup();
    await s.join(F(1));
    s.person.set(F(1), ME);
    s.bonus(F(1));
    expect(await s.run()).toMatchObject({ dropped: 1 });
    expect(s.pays()).toHaveLength(0);
  });

  it('still counts and pays friends who joined before invites were stopped', async () => {
    const s = setup();
    await s.join(F(1));
    await inviteCommand(s.env, 'off', NOW);
    expect(await s.join(F(2))).toEqual({ ok: false, reason: 'ended' });
    s.bonus(F(1));
    await s.run();
    expect((await payInvites(s.env, s.payer, NOW + 3 * DAY)).paid).toBe(1);
  });

  it('gives the place back when a friend never verifies', async () => {
    const s = setup({ pot: INVITE_G });
    await s.join(F(1));
    expect(await s.run(NOW + (VERIFY_DAYS - 1) * DAY)).toMatchObject({ waiting: 1 });
    expect(await s.run(NOW + (VERIFY_DAYS + 1) * DAY)).toMatchObject({ dropped: 1 });
    expect(await inviteState(s.env, NOW + 8 * DAY)).toBe('open');
    expect(HOLD_DAYS).toBe(30);
  });

  it('keeps the reward waiting while the wallet is low, and never sends again after a failed send', async () => {
    const low = setup({ walletG: 1999n * E18 });
    await low.join(F(1));
    low.bonus(F(1));
    await low.run();
    expect(await payInvites(low.env, low.payer, NOW)).toEqual({ paid: 0, check: 0, skipped: 'low' });
    expect(low.pays()[0].s).toBe('pending');
    const bad = setup({ fail: true });
    await bad.join(F(1));
    bad.bonus(F(1));
    await bad.run();
    expect(await payInvites(bad.env, bad.payer, NOW)).toEqual({ paid: 0, check: 1 });
    expect(await payInvites(bad.env, bad.payer, NOW)).toEqual({ paid: 0, check: 0 });
    expect(bad.pays()[0].s).toBe('check');
  });

  it('walks a long list over several runs, and numbers sends one after another', async () => {
    const s = setup({ pot: 1_000_000 });
    for (let i = 1; i <= 45; i++) await s.join(F(i));
    s.bonus(F(1));
    s.bonus(F(45));
    expect((await s.run()).counted + (await s.run()).counted).toBe(2);
    await payInvites(s.env, s.payer, NOW + 3 * DAY);
    expect(s.sends.map((x) => x.nonce)).toEqual([7, 8]);
  });
});

describe('invite friends: what people see', () => {
  const who = async (w: string) => ({ name: `n${w.slice(-1)}`, avatar: 4 });
  it('shows names, days and rewards, and never a friend\'s wallet', async () => {
    const s = setup();
    await s.join(F(1));
    await s.join(F(2));
    s.claims(F(2), 1);
    s.person.set(F(2), F(2));
    s.bonus(F(1));
    await s.run();
    const v = await inviteView(s.env, s.chain, ME, who, NOW + 3 * DAY);
    expect(v).toMatchObject({ state: 'open', rewardG: 2000, need: 3, earnedG: 2000, done: 1, waiting: 1, verified: true });
    expect(v.friends).toEqual([{ name: 'n1', avatar: 4, days: 3, done: true, paid: false }, { name: 'n2', avatar: 4, days: 1, done: false, paid: false }]);
    expect(JSON.stringify(v)).not.toContain('0x');
    // The pot and the totals are private
    expect(JSON.stringify(v)).not.toContain('100000');
  });

  it('says which friend still needs the face check, and stays quiet when it cannot be read', async () => {
    const s = setup();
    s.person.set(F(1), F(1));
    await s.join(F(1)); await s.join(F(2));
    s.claims(F(1), 1);
    const v = await inviteView(s.env, s.chain, ME, who, NOW + DAY);
    expect(v.friends.map((f) => [f.name, f.check])).toEqual(expect.arrayContaining([['n1', undefined], ['n2', true]]));
    const down = await inviteView(s.env, { ...s.chain, personOf: async (w) => { if (w === ME) return ME; throw new Error('down'); } }, ME, who, NOW + DAY);
    expect(down.friends.some((f) => 'check' in f)).toBe(false);
  });

  it('says only "off" while the round is off', async () => {
    const s = setup({ env: { INVITE_ENABLED: 'false' } });
    expect(await inviteView(s.env, s.chain, ME, who, NOW)).toMatchObject({ state: 'off', friends: [], earnedG: 0 });
  });

  it('gives the private count only to the founder, only in private', async () => {
    const cool = { take: async () => true };
    const msg = (id: number, type = 'private') => ({ message: { message_id: 1, chat: { id, type }, from: { id, first_name: 'x' }, text: '/invites pot 5,000' } }) as unknown as Parameters<typeof decide>[0];
    expect(await decide(msg(555), { TELEGRAM_OWNER_ID: '555' }, cool)).toEqual([{ kind: 'invites', chatId: 555, arg: 'pot 5,000' }]);
    expect(await decide(msg(7), { TELEGRAM_OWNER_ID: '555' }, cool)).toEqual([]);
    expect(await decide(msg(555, 'group'), { TELEGRAM_OWNER_ID: '555' }, cool)).toEqual([]);
    expect(await decide(msg(555), {}, cool)).toEqual([]);
  });

  it('counts, sets the pot, and alerts once', async () => {
    const s = setup();
    expect(await inviteCommand(s.env, 'pot 6,000', NOW)).toContain('enough for 3 friends');
    expect(await inviteCommand(s.env, 'pot lots', NOW)).toContain('Send a number');
    await s.join(F(1));
    await s.join(F(2));
    s.bonus(F(1));
    await s.run();
    const text = (await invitesReply(s.env, s.payer, '', NOW)).text;
    for (const line of ['Invites: on', '2 joined, 1 got their bonus', '1 still going, 0 stopped', 'Sent 0 G$, to send 2,000 G$', 'Set aside 2,000 G$', 'Pot 6,000 G$, 2,000 left', 'In the wallet (it pays bonuses too): 1,000,000 G$']) expect(text).toContain(line);
    await inviteCommand(s.env, 'alert 1', NOW);
    const told: string[] = [];
    const tell = async (t: string) => { told.push(t); return true; };
    await alertInvites(s.env, tell, NOW);
    await alertInvites(s.env, tell, NOW);
    expect(told).toHaveLength(1);
  });
});
