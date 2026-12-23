/**
 * "Send to your bank again" for partner cash outs (resend.ts): test mode end to end, and live mode with a mocked chain
 * and payout partner. Board https://claude.ai/artifact/2ZQTiB3LcSKPQvLvTUPdHK
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkResendTransaction, ROUTER_V2, TRANSFER_TOPIC, USDT, type Hex } from '@goodcash/core';
import { fakeLockNamespace } from '../lock.fake';
import worker from '../index';
import type { Env } from '../index';
import { sha256Hex } from './auth';
import type { CashOutRecord, Partner } from './types';

class MockKV {
  store = new Map<string, string>();
  async get(k: string) {
    return this.store.get(k) ?? null;
  }
  async put(k: string, v: string) {
    this.store.set(k, v);
  }
  async delete(k: string) {
    this.store.delete(k);
  }
  async list(opts: { prefix?: string; limit?: number } = {}) {
    const keys = [...this.store.keys()].filter((k) => k.startsWith(opts.prefix ?? '')).sort().slice(0, opts.limit ?? 1000).map((name) => ({ name }));
    return { keys, list_complete: true };
  }
}

const WALLET = '0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef';
const OTHER = '0x1111111111111111111111111111111111111111';
const SITE = 'https://game.example';
const PK_TEST = 'gc_pk_test_' + 'a'.repeat(32);
const PK_LIVE = 'gc_pk_live_' + 'c'.repeat(32);
const ROOT = '04d8c11d-67ec-4375-ba36-3f57fe5f6c8b';
const NEW_ORDER = '7d0c3a52-1f7e-4c55-9a51-2b7e0a1d9f00';
const RECEIVE = '0x9999999999999999999999999999999999999999';
const word = (v: bigint) => v.toString(16).padStart(64, '0');

let kv: MockKV;
let env: Env;
const fetchMock = vi.fn();
const call = (r: Request) => worker.fetch(r, env);
function browser(method: string, path: string, body?: unknown, key = PK_TEST) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, Origin: SITE };
  if (method === 'POST' && path === '/v1/cashouts') headers['Idempotency-Key'] = `idem-${Math.random().toString(36).slice(2, 12)}`;
  return call(new Request(`https://api.goodcash.xyz${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
}

beforeEach(async () => {
  kv = new MockKV();
  env = {
    PAYCREST_API_KEY: 'k',
    PAYCREST_API_SECRET: 's',
    PAYCREST_BASE_URL: 'https://api.paycrest.io',
    ORDER_STORE: kv as unknown as KVNamespace,
    ALLOWED_ORIGINS: 'https://goodcash.xyz',
    RATE_LIMIT_MAX: '0',
    PARTNER_API_ENABLED: 'true',
    ROUTER_V2_ADDRESS: ROUTER_V2,
    SENDER_FEE_PERCENT: '1',
    SENDER_FEE_ADDRESS: '0x735Ef948F746bc141D04042d2A18aA7f967bce2f',
    KEY_LOCK: fakeLockNamespace(),
  } as Env;
  const p: Partner = { id: 'p_1', name: 'Test Game', enabled: true, allowedOrigins: [SITE], appIds: [], feePercent: 0, createdAt: 1 };
  await kv.put('partner:p_1', JSON.stringify(p));
  await kv.put(`key:${await sha256Hex(PK_TEST)}`, JSON.stringify({ partnerId: 'p_1', kind: 'pk', mode: 'test', createdAt: 1 }));
  await kv.put(`key:${await sha256Hex(PK_LIVE)}`, JSON.stringify({ partnerId: 'p_1', kind: 'pk', mode: 'live', createdAt: 1 }));
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

type Came = { data: Array<{ id: string; canResend: boolean; reason?: string; naira: number; bank?: { accountName: string; last4: string } }> };

describe('test mode', () => {
  async function refundedTestCashOut(account = '0000000002') {
    const q = (await (await browser('GET', '/v1/quote?amountG=6000')).json()) as { feePercent: number };
    const c = (await (await browser('POST', '/v1/cashouts', { wallet: WALLET, amountG: '6000', recipient: { bankCode: 'TESTBANKA', accountNumber: account, accountName: 'TEST ACCOUNT' }, feePercentShown: q.feePercent })).json()) as { id: string };
    await browser('POST', `/v1/test/cashouts/${c.id}/simulate`);
    return c.id;
  }

  it('R1. a sent-back cash out is offered again, sent once, and then paid', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const id = await refundedTestCashOut();
    vi.setSystemTime(Date.now() + 31_000);

    const came = (await (await browser('GET', `/v1/cashouts/came-back?wallet=${WALLET}`)).json()) as Came;
    expect(came.data).toHaveLength(1);
    expect(came.data[0]).toMatchObject({ id, canResend: true });

    const res = await browser('POST', `/v1/cashouts/${id}/resend`, { wallet: WALLET });
    expect(res.status).toBe(201);
    const again = (await res.json()) as { id: string; resendOf: string; amountG: string; status: string; transaction: { to: string }; fees: unknown[] };
    expect(again).toMatchObject({ resendOf: id, amountG: '0', status: 'awaiting_signature' });
    expect(again.transaction.to).toBe(USDT);
    expect(again.fees).toEqual([]); // no GoodCash fee on a send again

    // Once only
    const twice = await browser('POST', `/v1/cashouts/${id}/resend`, { wallet: WALLET });
    expect(twice.status).toBe(409);
    expect(((await twice.json()) as { error: { code: string } }).error.code).toBe('already_sent');
    const after = (await (await browser('GET', `/v1/cashouts/came-back?wallet=${WALLET}`)).json()) as Came;
    expect(after.data[0]).toMatchObject({ canResend: false, reason: 'already_sent' });

    await browser('POST', `/v1/test/cashouts/${again.id}/simulate`);
    vi.setSystemTime(Date.now() + 31_000);
    const paid = (await (await browser('GET', `/v1/cashouts/${again.id}`)).json()) as { status: string; resendOf: string };
    expect(paid).toMatchObject({ status: 'paid', resendOf: id });
  });

  it('R2. a paid cash out, another wallet or the send-again itself cannot be sent again', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const paidId = await refundedTestCashOut('0123456789');
    const refundedId = await refundedTestCashOut();
    vi.setSystemTime(Date.now() + 31_000);

    const paid = await browser('POST', `/v1/cashouts/${paidId}/resend`, { wallet: WALLET });
    expect(((await paid.json()) as { error: { code: string } }).error.code).toBe('not_refunded');
    const other = await browser('POST', `/v1/cashouts/${refundedId}/resend`, { wallet: OTHER });
    expect(other.status).toBe(404);
    const came = (await (await browser('GET', `/v1/cashouts/came-back?wallet=${WALLET}`)).json()) as Came;
    expect(came.data.map((c) => c.id)).toEqual([refundedId]);

    const again = (await (await browser('POST', `/v1/cashouts/${refundedId}/resend`, { wallet: WALLET })).json()) as { id: string };
    const chain = await browser('POST', `/v1/cashouts/${again.id}/resend`, { wallet: WALLET });
    expect(chain.status).toBe(400);
  });

  it('R3. came-back needs a wallet', async () => {
    expect((await browser('GET', '/v1/cashouts/came-back')).status).toBe(400);
  });
});

describe('live mode', () => {
  async function seedRefunded() {
    const now = Date.now();
    const rec: CashOutRecord = {
      id: ROOT, partnerId: 'p_1', mode: 'live', wallet: WALLET, amountG: '50589', amountWei: '0', router: ROUTER_V2, payTo: RECEIVE,
      payAmount: '5595147', minOut: '5595147', validUntil: new Date(now).toISOString(), naira: 7983.38, minimumNaira: 7983.38,
      feePercent: 1, goodcashFeePercent: 1, partnerFeePercent: 0, status: 'refunded', createdAt: now - 3600_000, updatedAt: now,
    };
    await kv.put(`pc:${ROOT}`, JSON.stringify(rec));
    await kv.put(`pcl:p_1:live:${WALLET}:0000000000001:${ROOT}`, '1');
  }

  function liveChain(opts: { usdt?: bigint; orderBody?: (b: Record<string, unknown>) => void; transfer?: { from: string; to: string; value: bigint } } = {}) {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.includes('forno.celo.org')) {
        const { method, params } = JSON.parse(String(init?.body)) as { method: string; params: Array<{ to: string; data: string }> };
        if (method === 'eth_call' && params[0].to.toLowerCase() === USDT.toLowerCase()) return Response.json({ result: `0x${word(opts.usdt ?? 5_606_171n)}` });
        if (method === 'eth_getTransactionReceipt') {
          const t = opts.transfer ?? { from: WALLET, to: RECEIVE, value: 5_500_000n };
          return Response.json({ result: { status: '0x1', logs: [{ address: USDT.toLowerCase(), topics: [TRANSFER_TOPIC, `0x${word(BigInt(t.from))}`, `0x${word(BigInt(t.to))}`], data: `0x${word(t.value)}` }] } });
        }
        throw new Error(`unexpected rpc ${method}`);
      }
      if (u.endsWith(`/v2/sender/orders/${ROOT}`)) {
        return Response.json({ data: { id: ROOT, status: 'refunded', amount: '5.52', senderFee: '0.05', source: { refundAddress: WALLET }, destination: { recipient: { institution: 'OPAYNGPC', institutionName: 'OPay', accountIdentifier: '0123454821', accountName: 'ADA OKAFOR' } } } });
      }
      if (u.endsWith('/v2/sender/orders') && init?.method === 'POST') {
        opts.orderBody?.(JSON.parse(String(init.body)));
        return Response.json({ data: { id: NEW_ORDER, status: 'initiated', amount: '5.44', rate: '1460', senderFee: '0.0544', providerAccount: { network: 'celo', receiveAddress: RECEIVE, validUntil: new Date(Date.now() + 30 * 60_000).toISOString(), amountToTransfer: '5.5', currency: 'USDT' } } });
      }
      if (u.endsWith(`/v2/sender/orders/${NEW_ORDER}`)) return Response.json({ data: { id: NEW_ORDER, status: 'pending' } });
      if (u.includes('/v2/rates/')) return Response.json({ data: { sell: { rate: '1460' } } });
      throw new Error(`unexpected fetch ${u}`);
    });
  }

  it('R4. offers the money that came back with the same bank, masked, then sends it with a safe transaction', async () => {
    await seedRefunded();
    let orderBody: Record<string, unknown> = {};
    liveChain({ orderBody: (b) => (orderBody = b) });

    const came = (await (await browser('GET', `/v1/cashouts/came-back?wallet=${WALLET}`, undefined, PK_LIVE)).json()) as Came;
    expect(came.data).toHaveLength(1);
    expect(came.data[0]).toMatchObject({ id: ROOT, canResend: true, naira: 7983.38, bank: { accountName: 'ADA O.', last4: '4821' } });
    expect(JSON.stringify(came)).not.toMatch(/OKAFOR|0123454821/);

    const res = await browser('POST', `/v1/cashouts/${ROOT}/resend`, { wallet: WALLET }, PK_LIVE);
    expect(res.status).toBe(201);
    const again = (await res.json()) as { fees: unknown[]; feePercent: number; id: string; resendOf: string; transaction: { chainId: number; to: Hex; data: Hex; value: '0x0' }; order: { payTo: Hex; payAmount: string; maxAmount: string; validUntil: string }; receive: { naira: number } };
    expect(again).toMatchObject({ id: NEW_ORDER, resendOf: ROOT });
    expect(checkResendTransaction(again.transaction, { payTo: RECEIVE, payAmount: BigInt(again.order.payAmount), maxAmount: 5_606_171n, validUntilMs: new Date(again.order.validUntil).getTime() })).toBeNull();
    expect(BigInt(again.order.payAmount)).toBeLessThanOrEqual(5_606_171n);
    expect(again.receive.naira).toBeGreaterThan(7000);
    // Same bank and the customer's wallet for any refund
    expect(JSON.stringify(orderBody)).toContain('0123454821');
    expect(JSON.stringify(orderBody).toLowerCase()).toContain(WALLET);
    // No GoodCash fee: nothing to the fee address, and none shown
    expect(Number(orderBody.senderFeePercent ?? 0)).toBe(0);
    expect(JSON.stringify(orderBody).toLowerCase()).not.toContain('0x735ef948f746bc141d04042d2a18aa7f967bce2f');
    expect(again.fees).toEqual([]);
    expect(again.feePercent).toBe(0);

    const sent = await browser('POST', `/v1/cashouts/${NEW_ORDER}/transaction`, { txHash: `0x${'ab'.repeat(32)}` }, PK_LIVE);
    expect(sent.status).toBe(200);
    expect(((await sent.json()) as { status: string }).status).toBe('processing');
  });

  it('R5. a transaction that did not pay the payout address is refused', async () => {
    await seedRefunded();
    liveChain({ transfer: { from: WALLET, to: OTHER, value: 5_500_000n } });
    await browser('POST', `/v1/cashouts/${ROOT}/resend`, { wallet: WALLET }, PK_LIVE);
    const sent = await browser('POST', `/v1/cashouts/${NEW_ORDER}/transaction`, { txHash: `0x${'ab'.repeat(32)}` }, PK_LIVE);
    expect(((await sent.json()) as { error: { code: string } }).error.code).toBe('transaction_mismatch');
  });

  it('R6. money moved out of the wallet: nothing to send, and no new order', async () => {
    await seedRefunded();
    let created = false;
    liveChain({ usdt: 0n, orderBody: () => (created = true) });
    const came = (await (await browser('GET', `/v1/cashouts/came-back?wallet=${WALLET}`, undefined, PK_LIVE)).json()) as Came;
    expect(came.data[0]).toMatchObject({ canResend: false, reason: 'moved' });
    const res = await browser('POST', `/v1/cashouts/${ROOT}/resend`, { wallet: WALLET }, PK_LIVE);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('nothing_to_send');
    expect(created).toBe(false);
  });
});
