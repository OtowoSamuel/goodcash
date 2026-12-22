import { describe, expect, it } from 'vitest';
import { privateKeyToAccount } from 'viem/accounts';
import { fakeLockNamespace } from './lock.fake';
import { buildSendFeeMessage, giveSendFee, type SendFeeEnv } from './sendFee';
import { G_TOKEN } from './referral';
import type { TankDeps } from './voteTank';

// A throwaway key made up for these tests. It has never held anything.
const KEY = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';
const person = privateKeyToAccount(KEY);
const ME = person.address.toLowerCase();
const TANK = '0x00000000000000000000000000000000000000aa';
const ROOT = '0x1111111111111111111111111111111111111111';
const ZERO = '0x' + '0'.repeat(40);
const E18 = 10n ** 18n;
const hex = (n: bigint) => `0x${n.toString(16)}`;
const NOW = Date.UTC(2026, 11, 16, 12);

function setup(opts: { root?: string; g?: bigint; celo?: bigint; tank?: bigint; env?: Partial<SendFeeEnv>; failSend?: boolean } = {}) {
  const m = new Map<string, string>();
  const ns = {
    get: async (k: string) => m.get(k) ?? null,
    put: async (k: string, v: string) => void m.set(k, v),
    delete: async (k: string) => void m.delete(k),
  } as unknown as KVNamespace;
  const balances: Record<string, bigint> = { [ME]: opts.celo ?? 0n, [TANK]: opts.tank ?? 10n * E18 };
  const sends: Array<{ to: string; wei: bigint }> = [];
  const deps: TankDeps = {
    rpc: async (method, params) => {
      if (method === 'eth_getBalance') return hex(balances[String(params[0]).toLowerCase()] ?? 0n);
      if (method === 'eth_gasPrice') return hex(200n * 10n ** 9n); // 200 gwei
      if (method === 'eth_call') {
        const call = params[0] as { to: string };
        if (call.to.toLowerCase() === G_TOKEN.toLowerCase()) return hex(opts.g ?? 2000n * E18);
        return `0x${'0'.repeat(24)}${(opts.root ?? ROOT).slice(2)}`;
      }
      throw new Error('unexpected');
    },
    tank: {
      address: TANK,
      send: async (to, wei) => {
        if (opts.failSend) throw new Error('rpc down');
        sends.push({ to, wei });
        balances[to] = (balances[to] ?? 0n) + wei;
        return '0x' + 'ab'.repeat(32);
      },
    },
    now: () => NOW,
  };
  const env: SendFeeEnv = { ORDER_STORE: ns, KEY_LOCK: fakeLockNamespace(), SEND_FEE_ENABLED: 'true', ...opts.env };
  const spend = (wei: bigint) => { balances[ME] = (balances[ME] ?? 0n) - wei; };
  return { m, deps, env, sends, spend };
}

async function signed(issuedAt = NOW) {
  return { address: person.address, issuedAt, signature: await person.signMessage({ message: buildSendFeeMessage(person.address, issuedAt) }) };
}

describe('Free network fee for G$ sends', () => {
  it('sends just enough CELO for one send, sized from today\'s gas price', async () => {
    const s = setup();
    // 300,000 gas x 200 gwei x 1.5 = 0.09 CELO
    expect(await giveSendFee(s.env, await signed(), s.deps)).toEqual({ ok: true, status: 'sent', hash: '0x' + 'ab'.repeat(32), amountCelo: 0.09 });
    // Still holding it: nothing more
    expect(await giveSendFee(s.env, await signed(), s.deps)).toEqual({ ok: true, status: 'enough' });
  });

  it('only tops up what is missing', async () => {
    const s = setup({ celo: 5n * 10n ** 16n }); // 0.05 CELO already
    expect(await giveSendFee(s.env, await signed(), s.deps)).toMatchObject({ ok: true, status: 'sent', amountCelo: 0.04 });
  });

  it('5 free sends a day for one person, then no more', async () => {
    const s = setup();
    for (let i = 0; i < 5; i++) {
      expect(await giveSendFee(s.env, await signed(), s.deps)).toMatchObject({ ok: true, status: 'sent' });
      s.spend(9n * 10n ** 16n); // they used it on the send
    }
    expect(await giveSendFee(s.env, await signed(), s.deps)).toEqual({ ok: false, reason: 'limit' });
  });

  it('stops for everyone at the daily cap, apart from the cash out fee', async () => {
    const s = setup({ env: { SEND_FEE_DAILY_CAP: '1' } });
    s.m.set('cashfee:day:2026-12-16', '80'); // the cash out fee being full does not matter
    expect(await giveSendFee(s.env, await signed(), s.deps)).toMatchObject({ ok: true, status: 'sent' });
    s.spend(9n * 10n ** 16n);
    expect(await giveSendFee(s.env, await signed(), s.deps)).toEqual({ ok: false, reason: 'empty' });
  });

  it('refuses people who are not verified, wallets with no G$, and a wrong signature', async () => {
    expect(await giveSendFee(setup({ root: ZERO }).env, await signed(), setup({ root: ZERO }).deps)).toEqual({ ok: false, reason: 'not_verified' });
    const noG = setup({ g: 0n });
    expect(await giveSendFee(noG.env, await signed(), noG.deps)).toEqual({ ok: false, reason: 'no_g' });
    const s = setup();
    const bad = await signed();
    expect(await giveSendFee(s.env, { ...bad, issuedAt: bad.issuedAt + 5000 }, s.deps)).toEqual({ ok: false, reason: 'bad_signature' });
    expect(s.sends).toHaveLength(0);
  });

  it('refuses a signature older than 15 minutes, and less than 1 G$ (security audit 22 Dec 2026)', async () => {
    const s = setup();
    expect(await giveSendFee(s.env, await signed(NOW - 16 * 60_000), s.deps)).toEqual({ ok: false, reason: 'bad_signature' });
    const dust = setup({ g: 10n ** 17n });
    expect(await giveSendFee(dust.env, await signed(), dust.deps)).toEqual({ ok: false, reason: 'no_g' });
    expect(s.sends).toHaveLength(0);
  });

  it('never takes the tank below its reserve', async () => {
    const s = setup({ tank: 3n * 10n ** 17n }); // 0.3 CELO = the reserve
    expect(await giveSendFee(s.env, await signed(), s.deps)).toEqual({ ok: false, reason: 'empty' });
  });

  it('a failed send gives the person their free send back', async () => {
    const s = setup({ failSend: true });
    expect(await giveSendFee(s.env, await signed(), s.deps)).toEqual({ ok: false, reason: 'error' });
    expect(s.m.get(`sendfee:p:${ROOT}:2026-12-16`)).toBe('0');
    expect(s.m.get('sendfee:day:2026-12-16')).toBe('0');
  });

  it('is off unless switched on', async () => {
    const s = setup({ env: { SEND_FEE_ENABLED: undefined } });
    expect(await giveSendFee(s.env, await signed(), s.deps)).toEqual({ ok: false, reason: 'off' });
  });
});
