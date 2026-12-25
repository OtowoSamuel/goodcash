import { describe, expect, it } from 'vitest';
import { privateKeyToAccount } from 'viem/accounts';
import { fakeLockNamespace } from './lock.fake';
import { buildCashOutFeeMessage, canCoverPartnerFee, giveCashOutFee, givePartnerCashOutFee, type CashOutFeeEnv } from './cashOutFee';
import { bonusFor, payFirstCashOutBonus, type BonusDeps, type BonusEnv } from './bonus';
import { G_TOKEN, type Payer } from './referral';
import type { TankDeps } from './voteTank';
import type { CashOutRow } from './stats';

// A throwaway key made up for these tests. It has never held anything.
const KEY = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';
const person = privateKeyToAccount(KEY);
const ME = person.address.toLowerCase();
const TANK = '0x00000000000000000000000000000000000000aa';
const ROOT = '0x1111111111111111111111111111111111111111';
const ZERO = '0x' + '0'.repeat(40);
const E18 = 10n ** 18n;
const hex = (n: bigint) => `0x${n.toString(16)}`;
const NOW = Date.UTC(2026, 11, 11, 12);

function kv() {
  const m = new Map<string, string>();
  return {
    m,
    ns: {
      get: async (k: string) => m.get(k) ?? null,
      put: async (k: string, v: string) => void m.set(k, v),
      delete: async (k: string) => void m.delete(k),
      list: async ({ prefix }: { prefix: string }) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }),
    } as unknown as KVNamespace,
  };
}

async function signed(issuedAt = NOW) {
  return { address: person.address, issuedAt, signature: await person.signMessage({ message: buildCashOutFeeMessage(person.address, issuedAt) }) };
}

describe('Cash Out Week: GoodCash pays the network fee', () => {
  function setup(opts: { root?: string; g?: bigint; celo?: bigint; tank?: bigint; env?: Partial<CashOutFeeEnv>; now?: number } = {}) {
    const k = kv();
    const balances: Record<string, bigint> = { [ME]: opts.celo ?? 0n, [TANK]: opts.tank ?? 10n * E18 };
    const sends: Array<{ to: string; wei: bigint }> = [];
    const deps: TankDeps = {
      rpc: async (method, params) => {
        if (method === 'eth_getBalance') return hex(balances[String(params[0]).toLowerCase()] ?? 0n);
        if (method === 'eth_gasPrice') return hex(200n * 10n ** 9n); // 200 gwei
        if (method === 'eth_call') {
          const call = params[0] as { to: string };
          if (call.to.toLowerCase() === G_TOKEN.toLowerCase()) return hex(opts.g ?? 9000n * E18);
          return `0x${'0'.repeat(24)}${(opts.root ?? ROOT).slice(2)}`;
        }
        throw new Error('unexpected');
      },
      tank: { address: TANK, send: async (to, wei) => { sends.push({ to, wei }); balances[to] = (balances[to] ?? 0n) + wei; return '0x' + 'ab'.repeat(32); } },
      now: () => opts.now ?? NOW,
    };
    const env: CashOutFeeEnv = { ORDER_STORE: k.ns, KEY_LOCK: fakeLockNamespace(), CASHOUT_FEE_ENABLED: 'true', ...opts.env };
    return { k, deps, env, sends };
  }

  it('sends just enough CELO for a cash out, sized from today\'s gas price, once per person', async () => {
    const s = setup();
    const r = await giveCashOutFee(s.env, await signed(), s.deps);
    // 1,650,000 gas x 200 gwei x 1.5, plus 0.01 CELO
    expect(r).toEqual({ ok: true, status: 'sent', hash: '0x' + 'ab'.repeat(32), amountCelo: 0.505 });
    expect(s.sends).toHaveLength(1);
    expect([...s.k.m.entries()].find(([k]) => k.startsWith(`cashfee:${ROOT}:`))?.[1]).toContain('hash');
    // The same person again (even from a new request) gets nothing more; they already have the CELO
    expect(await giveCashOutFee(s.env, await signed(), s.deps)).toEqual({ ok: true, status: 'enough' });
  });

  it('gives the fee again, as often as the person is short of CELO (no limit per person)', async () => {
    const s = setup();
    s.k.m.set(`cashfee:${ROOT}`, '{"at":1}'); // the old once-ever marker no longer blocks
    expect(await giveCashOutFee(s.env, await signed(), s.deps)).toMatchObject({ ok: true, status: 'sent' });
    const again = setup({ env: {} });
    for (const [k, v] of s.k.m) again.k.m.set(k, v);
    expect(await giveCashOutFee({ ...again.env }, await signed(), again.deps, async () => true)).toMatchObject({ ok: true, status: 'sent' }); // after a cash out
  });

  it('no limit, but the next fee waits until the last one was used for a cash out (security audit 22 Dec 2026)', async () => {
    const s = setup();
    let cashedOut: boolean | null = false;
    const check = async () => cashedOut;
    const empty = () => { s.deps.rpc = ((orig) => async (m: string, p: unknown[]) => (m === 'eth_getBalance' && String(p[0]).toLowerCase() === ME ? '0x0' : orig(m, p)))(s.deps.rpc); };
    empty();
    expect(await giveCashOutFee(s.env, await signed(), s.deps, check)).toMatchObject({ ok: true, status: 'sent' });
    // CELO moved away without a cash out: no second fee
    empty();
    expect(await giveCashOutFee(s.env, await signed(), s.deps, check)).toEqual({ ok: false, reason: 'already' });
    // The explorer cannot answer: try again later, nothing sent
    cashedOut = null;
    expect(await giveCashOutFee(s.env, await signed(), s.deps, check)).toEqual({ ok: false, reason: 'busy' });
    // They cashed out: the next fee is given, and again after each cash out
    for (let i = 0; i < 4; i++) {
      cashedOut = true;
      empty();
      expect(await giveCashOutFee(s.env, await signed(), s.deps, check)).toMatchObject({ ok: true, status: 'sent' });
    }
    expect(s.sends).toHaveLength(5);
  });

  it('only for verified people whose G$ already covers the minimum', async () => {
    expect(await giveCashOutFee(setup({ root: ZERO }).env, await signed(), setup({ root: ZERO }).deps)).toEqual({ ok: false, reason: 'not_verified' });
    const low = setup({ g: 4000n * E18 });
    expect(await giveCashOutFee(low.env, await signed(), low.deps)).toEqual({ ok: false, reason: 'low_balance' });
    expect(low.sends).toHaveLength(0);
  });

  it('caps the amount, keeps the reserve, and stops after the end date', async () => {
    const capped = setup({ env: { CASHOUT_FEE_MAX_CELO: '0.3' } });
    expect(await giveCashOutFee(capped.env, await signed(), capped.deps)).toMatchObject({ ok: true, amountCelo: 0.3 });
    const dry = setup({ tank: E18 / 2n });
    expect(await giveCashOutFee(dry.env, await signed(), dry.deps)).toEqual({ ok: false, reason: 'empty' });
    const late = setup({ now: Date.UTC(2026, 11, 16) });
    expect(await giveCashOutFee(late.env, await signed(Date.UTC(2026, 11, 16)), late.deps)).toEqual({ ok: false, reason: 'ended' });
  });

  it('refuses a signature for someone else\'s wallet, and is off unless switched on', async () => {
    const s = setup();
    const other = { ...(await signed()), address: '0x2222222222222222222222222222222222222222' };
    expect(await giveCashOutFee(s.env, other, s.deps)).toEqual({ ok: false, reason: 'bad_signature' });
    expect(await giveCashOutFee({ ...s.env, CASHOUT_FEE_ENABLED: 'false' }, await signed(), s.deps)).toEqual({ ok: false, reason: 'off' });
  });

  it('partner cash outs get the same fee with no signature, under the same rules (25 Dec 2026)', async () => {
    const s = setup({ env: { PARTNER_FEE_ENABLED: 'true' } as Partial<CashOutFeeEnv> });
    const env = s.env as CashOutFeeEnv & { PARTNER_FEE_ENABLED?: string };
    // Off unless both switches are on
    expect(await givePartnerCashOutFee({ ...env, PARTNER_FEE_ENABLED: undefined }, ME, s.deps)).toEqual({ ok: false, reason: 'off' });
    expect(await givePartnerCashOutFee({ ...env, CASHOUT_FEE_ENABLED: 'false' }, ME, s.deps)).toEqual({ ok: false, reason: 'off' });
    let cashedOut = false;
    const check = async () => cashedOut;
    expect(await givePartnerCashOutFee(env, ME.toUpperCase().replace('0X', '0x'), s.deps, check)).toMatchObject({ ok: true, status: 'sent', amountCelo: 0.505 });
    expect(s.sends).toEqual([{ to: ME, wei: 505n * 10n ** 15n }]);
    // The CELO is there now
    expect(await givePartnerCashOutFee(env, ME, s.deps, check)).toEqual({ ok: true, status: 'enough' });
    // Spent elsewhere without a cash out: no second fee, even through the app
    s.deps.rpc = ((orig) => async (m: string, p: unknown[]) => (m === 'eth_getBalance' && String(p[0]).toLowerCase() === ME ? '0x0' : orig(m, p)))(s.deps.rpc);
    expect(await givePartnerCashOutFee(env, ME, s.deps, check)).toEqual({ ok: false, reason: 'already' });
    expect(await giveCashOutFee(env, await signed(), s.deps, check)).toEqual({ ok: false, reason: 'already' });
    cashedOut = true;
    expect(await givePartnerCashOutFee(env, ME, s.deps, check)).toMatchObject({ ok: true, status: 'sent' });
    // Verified people with enough G$ only; a bad address gets nothing
    const nobody = setup({ root: ZERO, env: { PARTNER_FEE_ENABLED: 'true' } as Partial<CashOutFeeEnv> });
    expect(await givePartnerCashOutFee(nobody.env, ME, nobody.deps)).toEqual({ ok: false, reason: 'not_verified' });
    const poor = setup({ g: 4000n * E18, env: { PARTNER_FEE_ENABLED: 'true' } as Partial<CashOutFeeEnv> });
    expect(await givePartnerCashOutFee(poor.env, ME, poor.deps)).toEqual({ ok: false, reason: 'low_balance' });
    expect(await givePartnerCashOutFee(env, 'not-a-wallet', s.deps)).toEqual({ ok: false, reason: 'error' });
  });

  it('the network fee check can say "we cover it" without sending anything', async () => {
    const on = { PARTNER_FEE_ENABLED: 'true' } as Partial<CashOutFeeEnv>;
    const s = setup({ env: on });
    expect(await canCoverPartnerFee(s.env, ME, s.deps)).toBe(true);
    expect(s.sends).toHaveLength(0);
    expect([...s.k.m.keys()]).toHaveLength(0);
    // Off, not verified, too little G$, a capped amount that can't cover it, a dry tank, the daily cap: no
    expect(await canCoverPartnerFee({ ...s.env, PARTNER_FEE_ENABLED: undefined } as CashOutFeeEnv, ME, s.deps)).toBe(false);
    expect(await canCoverPartnerFee(setup({ root: ZERO, env: on }).env, ME, setup({ root: ZERO, env: on }).deps)).toBe(false);
    expect(await canCoverPartnerFee(setup({ g: 10n * E18, env: on }).env, ME, setup({ g: 10n * E18, env: on }).deps)).toBe(false);
    const capped = setup({ env: { ...on, CASHOUT_FEE_MAX_CELO: '0.1' } });
    expect(await canCoverPartnerFee(capped.env, ME, capped.deps)).toBe(false);
    const dry = setup({ tank: E18 / 2n, env: on });
    expect(await canCoverPartnerFee(dry.env, ME, dry.deps)).toBe(false);
    s.k.m.set(`cashfee:day:${new Date(NOW).toISOString().slice(0, 10)}`, '80');
    expect(await canCoverPartnerFee(s.env, ME, s.deps)).toBe(false);
    // A fee still waiting to be used for a cash out: no
    const waiting = setup({ env: on });
    waiting.k.m.set(`cashfee:wait:${ROOT}`, JSON.stringify({ wallet: ME, at: NOW }));
    expect(await canCoverPartnerFee(waiting.env, ME, waiting.deps)).toBe(false);
  });
});

describe('Cash Out Week: first cash out bonus', () => {
  const START = Date.UTC(2026, 11, 9, 18);
  const sec = (ms: number) => Math.floor(ms / 1000);
  const OLD = '0x00000000000000000000000000000000000000a1';
  const NEW1 = '0x00000000000000000000000000000000000000b1';
  const NEW2 = '0x00000000000000000000000000000000000000b2'; // second wallet of NEW1's person
  const NOTV = '0x00000000000000000000000000000000000000c1';
  const rootMap: Record<string, string> = {
    [OLD]: '0x00000000000000000000000000000000000000f1',
    [NEW1]: '0x00000000000000000000000000000000000000f2',
    [NEW2]: '0x00000000000000000000000000000000000000f2',
    [NOTV]: ZERO,
  };
  const row = (wallet: string, ms: number): CashOutRow => ({ tx: `0x${wallet.slice(-4)}${ms}`, wallet, time: sec(ms), g: 9000, usd: 1, router: 'v2' });

  function setup(rows: CashOutRow[], opts: { gBalance?: bigint; env?: Partial<BonusEnv> } = {}) {
    const k = kv();
    const sends: Array<{ to: string; wei: bigint }> = [];
    const payer: Payer = {
      address: '0xpayer',
      gBalance: async () => opts.gBalance ?? 1_000_000n * E18,
      celoBalance: async () => E18,
      nonce: async () => 7,
      sendG: async (to, wei) => { sends.push({ to, wei }); return '0x' + 'cd'.repeat(32); },
      receipt: async () => 'success',
    };
    const deps: BonusDeps = {
      rows: async () => rows,
      roots: async (ws) => new Map(ws.map((w) => [w, rootMap[w] ?? ZERO])),
      topUpWallets: async () => [],
    };
    const env = {
      ORDER_STORE: k.ns, BONUS_ENABLED: 'true', BONUS_G: '1900', BONUS_START: new Date(START).toISOString(), BONUS_END: '2026-12-15T22:59:59Z', BONUS_MAX: '200', ...opts.env,
    } as BonusEnv;
    return { k, sends, payer, deps, env };
  }

  it('pays a verified person\'s first cash out once, and never someone who moved money before', async () => {
    const s = setup([row(OLD, START - 86400_000), row(OLD, START + 3600_000), row(NEW1, START + 3600_000), row(NEW2, START + 7200_000), row(NOTV, START + 3600_000)]);
    const r = await payFirstCashOutBonus(s.env, s.payer, NOW, s.deps);
    expect(r.paid).toBe(1);
    expect(s.sends).toEqual([{ to: NEW1, wei: 1900n * E18 }]);
    // Next run: nothing new to pay (the person's second wallet is the same person)
    expect((await payFirstCashOutBonus(s.env, s.payer, NOW, s.deps)).paid).toBe(0);
    expect(s.sends).toHaveLength(1);
  });

  it('ignores cash outs before the start, and pays nothing when the wallet is short of G$', async () => {
    const before = setup([row(NEW1, START - 60_000)]);
    expect((await payFirstCashOutBonus(before.env, before.payer, NOW, before.deps)).paid).toBe(0);
    const poor = setup([row(NEW1, START + 60_000)], { gBalance: 100n * E18 });
    expect((await payFirstCashOutBonus(poor.env, poor.payer, NOW, poor.deps)).paid).toBe(0);
    expect(poor.k.m.has('bonus:paid:0x00000000000000000000000000000000000000f2')).toBe(false);
  });

  it('stops at the most people allowed, and does nothing when switched off', async () => {
    const full = setup([row(NEW1, START + 60_000)], { env: { BONUS_MAX: '1' } });
    full.k.m.set('bonus:count', '1');
    expect((await payFirstCashOutBonus(full.env, full.payer, NOW, full.deps)).paid).toBe(0);
    const off = setup([row(NEW1, START + 60_000)], { env: { BONUS_ENABLED: 'false' } });
    expect((await payFirstCashOutBonus(off.env, off.payer, NOW, off.deps)).paid).toBe(0);
  });
});

describe('the bonus row on Home', () => {
  it('says nothing for a bad wallet or when switched off', async () => {
    const k = kv();
    const env = { ORDER_STORE: k.ns, BONUS_ENABLED: 'true', BONUS_G: '1900', BONUS_START: '2026-12-09T18:00:00Z', BONUS_END: '2026-12-15T22:59:59Z' } as BonusEnv;
    expect((await bonusFor(env, 'nope', NOW)).state).toBe('none');
    expect((await bonusFor({ ...env, BONUS_ENABLED: 'false' }, ME, NOW)).state).toBe('none');
  });
});

describe('the signed message matches the app', () => {
  it('is exactly the text apps/web/src/lib/cashOutWeek.ts asks the customer to sign', () => {
    expect(buildCashOutFeeMessage('0xDeaDbeefdEAdbeefdEadbEEFdeadbeEFdEaDbeeF', Date.UTC(2026, 11, 10, 12, 0, 0, 789))).toBe(
      ['Ask GoodCash for the small network fee needed to cash out.', '', 'Chain: 42220', 'Wallet: 0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef', 'Issued at: 2026-12-10T12:00:00Z'].join('\n'),
    );
  });
});
