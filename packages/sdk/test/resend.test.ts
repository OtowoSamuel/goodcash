import { describe, expect, it, vi } from 'vitest';
import { buildResendTransaction, USDT, decodeTransfer } from '../src/core';
import { GoodCash, type CreatedResend } from '../src';

const PK_LIVE = 'gc_pk_live_' + 'a'.repeat(32);
const PK_TEST = 'gc_pk_test_' + 'a'.repeat(32);
const WALLET = '0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef' as const;
const PAY_TO = '0x9999999999999999999999999999999999999999' as const;
const ROOT = '04d8c11d-67ec-4375-ba36-3f57fe5f6c8b';
const NEW = '7d0c3a52-1f7e-4c55-9a51-2b7e0a1d9f00';
const HASH = `0x${'ab'.repeat(32)}`;
const word = (v: bigint) => v.toString(16).padStart(64, '0');

function resend(over: { payTo?: `0x${string}`; payAmount?: bigint; token?: `0x${string}`; resendOf?: string } = {}): CreatedResend {
  const validUntil = new Date(Date.now() + 30 * 60_000).toISOString();
  const tx = buildResendTransaction({ payTo: over.payTo ?? PAY_TO, payAmount: over.payAmount ?? 5_500_000n });
  return {
    id: NEW, object: 'cashout', mode: 'live', status: 'awaiting_signature', wallet: WALLET, amountG: '0', receive: { naira: 7950, minimumNaira: 7950 },
    feePercent: 1, partnerRef: null, txHash: null, expiresAt: validUntil, createdAt: '', updatedAt: '', paidAt: null, resendOf: over.resendOf ?? ROOT,
    bank: { institution: 'OPAYNGPC', institutionName: 'OPay', last4: '4821', accountName: 'ADA O.' }, fees: [],
    transaction: { ...tx, to: over.token ?? USDT },
    order: { token: USDT, payTo: PAY_TO, payAmount: '5500000', maxAmount: '5606171', validUntil },
  };
}

function setup(created: CreatedResend, opts: { usdt?: bigint } = {}) {
  const calls: string[] = [];
  const f = vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    calls.push(`${init?.method ?? 'GET'} ${u}`);
    if (u.includes('forno')) return new Response(JSON.stringify({ result: `0x${word(opts.usdt ?? 5_606_171n)}` }));
    if (u.endsWith(`/v1/cashouts/${ROOT}/resend`)) return new Response(JSON.stringify(created), { status: 201 });
    if (u.endsWith(`/v1/cashouts/${NEW}/transaction`)) return new Response(JSON.stringify({ ...created, status: 'sent', txHash: HASH }));
    if (u.includes('/v1/cashouts/came-back')) return new Response(JSON.stringify({ object: 'list', data: [{ id: ROOT, canResend: true, naira: 7983.38 }] }));
    if (u.includes('/simulate')) return new Response(JSON.stringify({ ...created, mode: 'test', status: 'sent' }));
    throw new Error(`unexpected ${u}`);
  });
  const sent: unknown[] = [];
  const signer = {
    request: vi.fn(async ({ method, params }: { method: string; params?: unknown[] }) => {
      if (method === 'eth_accounts') return [WALLET];
      if (method === 'eth_chainId') return '0xa4ec';
      if (method === 'eth_sendTransaction') {
        sent.push(params?.[0]);
        return HASH;
      }
      throw new Error(`unexpected ${method}`);
    }),
  };
  return { f: f as unknown as typeof fetch, calls, signer, sent };
}

describe('send to your bank again', () => {
  it('lists money that came back', async () => {
    const { f } = setup(resend());
    const list = await new GoodCash({ publishableKey: PK_LIVE, fetch: f }).cameBack(WALLET);
    expect(list).toEqual([{ id: ROOT, canResend: true, naira: 7983.38 }]);
  });

  it('signs one transfer of dollars to the payout address, then reports it', async () => {
    const s = setup(resend());
    const out = await new GoodCash({ publishableKey: PK_LIVE, fetch: s.f }).sendAgain({ id: ROOT, signer: s.signer });
    expect(out.txHash).toBe(HASH);
    expect(s.sent).toHaveLength(1);
    const tx = s.sent[0] as { to: string; data: string };
    expect(tx.to).toBe(USDT);
    expect(decodeTransfer(tx.data)).toEqual({ to: PAY_TO, amount: 5_500_000n });
    expect(s.calls.some((c) => c.includes(`/v1/cashouts/${NEW}/transaction`))).toBe(true);
  });

  it('refuses before the wallet is asked: wrong token, more than the wallet holds, or another cash out', async () => {
    for (const [r, usdt] of [
      [resend({ token: '0x62B8B11039FcfE5aB0C56E502b1C372A3d2a9c7A' }), undefined],
      [resend(), 1_000_000n],
      [resend({ resendOf: 'aaaaaaaa-1f7e-4c55-9a51-2b7e0a1d9f00' }), undefined],
    ] as const) {
      const s = setup(r, { usdt });
      await expect(new GoodCash({ publishableKey: PK_LIVE, fetch: s.f }).sendAgain({ id: ROOT, signer: s.signer })).rejects.toMatchObject({ code: 'unsafe_transaction' });
      expect(s.sent).toHaveLength(0);
    }
  });

  it('test keys never ask the wallet', async () => {
    const s = setup({ ...resend(), mode: 'test' });
    const out = await new GoodCash({ publishableKey: PK_TEST, fetch: s.f }).sendAgain({ id: ROOT, wallet: WALLET });
    expect(out.cashOut.status).toBe('sent');
    expect(s.sent).toHaveLength(0);
  });
});
