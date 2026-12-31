import { describe, expect, it } from 'vitest';
import { privateKeyToAccount } from 'viem/accounts';
import { fakeLockNamespace } from './lock.fake';
import { BANK_PREFIX, buildFirstBonusMessage, firstBonusFor, giveFirstBonus, PAID_PREFIX, parseFirstBonusBody, type FirstBonusDeps, type FirstBonusEnv } from './firstBonus';
import type { Payer } from './referral';

// A throwaway key made up for these tests. It has never held anything.
const person = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const ME = person.address.toLowerCase();
const ROOT = '0x1111111111111111111111111111111111111111';
const OTHER = '0x2222222222222222222222222222222222222222';
const ZERO = '0x' + '0'.repeat(40);
const E18 = 10n ** 18n;
const NOW = Date.UTC(2027, 0, 5, 12);
const HASH = '0x' + 'ab'.repeat(32);

function setup(o: { days?: number; have?: bigint; money?: string[] | null; roots?: Record<string, string>; bankOk?: boolean | null; env?: Partial<FirstBonusEnv>; walletG?: bigint; fail?: boolean } = {}) {
  const m = new Map<string, string>([['stats:logscan', JSON.stringify({ block: 1, v1: [], v2: [] })]]);
  if (o.days !== 0) m.set(`claimw:${ME}`, JSON.stringify({ n: o.days ?? 3, first: 1, last: 2 }));
  const ns = {
    get: async (k: string) => m.get(k) ?? null,
    put: async (k: string, v: string) => void m.set(k, v),
    delete: async (k: string) => void m.delete(k),
    list: async ({ prefix }: { prefix: string }) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }),
  } as unknown as KVNamespace;
  const sends: Array<{ to: string; wei: bigint }> = [];
  const payer: Payer = {
    address: OTHER,
    gBalance: async () => o.walletG ?? 1_000_000n * E18,
    celoBalance: async () => E18,
    nonce: async () => 7,
    sendG: async (to: string, wei: bigint) => { if (o.fail) throw new Error('timeout'); sends.push({ to, wei }); return HASH; },
    receipt: async () => 'success',
  } as unknown as Payer;
  const roots: Record<string, string> = { [ME]: ROOT, ...o.roots };
  const deps: FirstBonusDeps = {
    now: () => NOW,
    payer,
    gOf: async () => o.have ?? 640n * E18,
    minimumG: async () => 5060,
    roots: async (ws) => new Map(ws.map((w) => [w.toLowerCase(), roots[w.toLowerCase()] ?? ZERO])),
    moneyWallets: async () => (o.money === undefined ? [] : o.money),
    bankOk: async () => (o.bankOk === undefined ? true : o.bankOk),
    bankPrint: async (i, a) => `print-${i}-${a}`,
  };
  const env = { ORDER_STORE: ns, KEY_LOCK: fakeLockNamespace(), FIRST_BONUS_ENABLED: 'true', FIRST_BONUS_UNTIL: '2027-01-31T22:59:59Z', ...o.env } as unknown as FirstBonusEnv;
  return { m, deps, env, sends };
}
const ask = async (issuedAt = NOW, account = '0123456789') => ({ address: person.address, issuedAt, signature: await person.signMessage({ message: buildFirstBonusMessage(person.address, issuedAt) }), institution: 'GTBINGLA', account, x: 'ada_example', group: 'whatsapp' as const });

describe('first cash out bonus: paying', () => {
  it('signs exactly this text (pinned in apps/web/src/components/FirstBonus.test.tsx too)', () => {
    expect(buildFirstBonusMessage('0xDeaDbeefdEAdbeefdEadbEEFdeadbeEFdEaDbeeF', Date.UTC(2027, 0, 5, 12, 0, 0, 500))).toBe(
      'Ask GoodCash for the first cash out bonus.\n\nChain: 42220\nWallet: 0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef\nIssued at: 2027-01-05T12:00:00Z',
    );
  });

  it('pays only the missing G$, with 1% over the minimum, and keeps no bank number', async () => {
    const s = setup();
    expect(await giveFirstBonus(s.env, await ask(), s.deps)).toEqual({ ok: true, g: 4471, hash: HASH });
    expect(s.sends).toEqual([{ to: ME, wei: 4471n * E18 }]);
    expect(JSON.parse(s.m.get(`${PAID_PREFIX}${ROOT}`)!)).toMatchObject({ status: 'paid', g: 4471, wallet: ME, x: 'ada_example', group: 'whatsapp' });
    expect([...s.m.values()].join()).not.toContain('0123456789');
  });

  it('covers someone who only holds their 3 claims, but not an empty wallet (prices of 31 Dec 2026)', async () => {
    const s = setup({ have: 279n * E18 });
    expect(await giveFirstBonus(s.env, await ask(), { ...s.deps, minimumG: async () => 5260 })).toEqual({ ok: true, g: 5034, hash: HASH });
    const t = setup({ have: 0n });
    expect(await giveFirstBonus(t.env, await ask(), { ...t.deps, minimumG: async () => 5260 })).toEqual({ ok: false, reason: 'low_balance' });
    expect(t.sends).toHaveLength(0);
  });

  it('pays once when the same person asks twice at the same moment', async () => {
    const s = setup();
    const input = await ask();
    const rs = await Promise.all([giveFirstBonus(s.env, input, s.deps), giveFirstBonus(s.env, input, s.deps)]);
    expect(rs.filter((r) => r.ok)).toHaveLength(1);
    expect(s.sends).toHaveLength(1);
  });

  it('refuses the same person later, and the same bank for someone else', async () => {
    const s = setup();
    s.m.set(`${PAID_PREFIX}${ROOT}`, '{}');
    expect(await giveFirstBonus(s.env, await ask(), s.deps)).toEqual({ ok: false, reason: 'already' });
    const t = setup();
    t.m.set(`${BANK_PREFIX}print-GTBINGLA-0123456789`, '{}');
    expect(await giveFirstBonus(t.env, await ask(), t.deps)).toEqual({ ok: false, reason: 'bank_used' });
    expect([...s.sends, ...t.sends]).toHaveLength(0);
  });

  it('never pays again by itself after a send that failed halfway', async () => {
    const s = setup({ fail: true });
    expect(await giveFirstBonus(s.env, await ask(), s.deps)).toEqual({ ok: false, reason: 'error' });
    expect(JSON.parse(s.m.get(`${PAID_PREFIX}${ROOT}`)!).status).toBe('check');
  });

  const cases: Array<[string, Parameters<typeof setup>[0], string]> = [
    ['switched off', { env: { FIRST_BONUS_ENABLED: 'false' } }, 'off'],
    ['after the end date', { env: { FIRST_BONUS_UNTIL: '2027-01-01T00:00:00Z' } }, 'off'],
    ['no end date set', { env: { FIRST_BONUS_UNTIL: undefined } }, 'off'],
    ['2 claims', { days: 2 }, 'days'],
    ['not verified', { roots: { [ME]: ZERO } }, 'not_verified'],
    ['cashed out before', { money: [ME] }, 'used_before'],
    ['cashed out before from another wallet', { money: [OTHER], roots: { [OTHER]: ROOT } }, 'used_before'],
    ['cash outs cannot be read', { money: null }, 'error'],
    ['bank does not exist', { bankOk: false }, 'bad_bank'],
    ['bank check is down', { bankOk: null }, 'error'],
    ['already has enough', { have: 5060n * E18 }, 'enough'],
    ['spent the G$ they claimed', { have: 10n * E18 }, 'low_balance'],
    ['our wallet is low', { walletG: 100n * E18 }, 'empty'],
  ];
  it.each(cases)('sends nothing: %s', async (_name, o, reason) => {
    const s = setup(o);
    expect(await giveFirstBonus(s.env, await ask(), s.deps)).toEqual({ ok: false, reason });
    expect(s.sends).toHaveLength(0);
    expect([...s.m.keys()].some((k) => k.startsWith('fbonus:'))).toBe(false);
  });

  it('stops at the limit', async () => {
    const s = setup({ env: { FIRST_BONUS_MAX: '1' } });
    s.m.set(`${PAID_PREFIX}${OTHER}`, '{}');
    expect(await giveFirstBonus(s.env, await ask(), s.deps)).toEqual({ ok: false, reason: 'full' });
  });

  it('refuses an old signature and someone else\'s', async () => {
    const s = setup();
    expect(await giveFirstBonus(s.env, await ask(NOW - 16 * 60_000), s.deps)).toEqual({ ok: false, reason: 'bad_signature' });
    expect(await giveFirstBonus(s.env, { ...(await ask()), address: OTHER }, s.deps)).toEqual({ ok: false, reason: 'bad_signature' });
  });

  it('checks the shape of a request', async () => {
    const good = await ask();
    expect(parseFirstBonusBody(good)).toEqual(good);
    expect(parseFirstBonusBody({ ...good, account: '12345' })).toBeNull();
    for (const x of ['', '@ada', 'a b', 'x'.repeat(16)]) expect(parseFirstBonusBody({ ...good, x })).toBeNull();
    expect(parseFirstBonusBody({ ...good, group: 'none' })).toBeNull();
    expect(parseFirstBonusBody(null)).toBeNull();
  });
});

describe('first cash out bonus: what Home shows', () => {
  const see = (s: ReturnType<typeof setup>) => firstBonusFor(s.env, person.address, s.deps);
  it('counts days, then ready, then paid', async () => {
    expect(await see(setup({ days: 0 }))).toEqual({ state: 'claiming', days: 0, need: 3 });
    expect(await see(setup({ days: 2 }))).toEqual({ state: 'claiming', days: 2, need: 3 });
    expect(await see(setup({ days: 8 }))).toEqual({ state: 'ready', days: 3, need: 3 });
    const s = setup();
    await giveFirstBonus(s.env, await ask(), s.deps);
    expect(await see(s)).toEqual({ state: 'paid', g: 4471 });
  });
  it('shows nothing when off, full, not verified, or after adding G$ with naira', async () => {
    expect(await see(setup({ env: { FIRST_BONUS_ENABLED: 'false' } }))).toEqual({ state: 'none' });
    expect(await see(setup({ roots: { [ME]: ZERO } }))).toEqual({ state: 'none' });
    const full = setup({ env: { FIRST_BONUS_MAX: '1' } });
    full.m.set(`${PAID_PREFIX}${OTHER}`, '{}');
    expect(await see(full)).toEqual({ state: 'none' });
    const topped = setup();
    topped.m.set(`topupwallet:${ME}`, '');
    expect(await see(topped)).toEqual({ state: 'none' });
  });
});
