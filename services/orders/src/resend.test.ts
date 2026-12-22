/** Send a refunded cash out to the bank again (board docs/design/usdt-retry.html), through the real Worker. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker, { refundedAtomic } from './index.js';
import type { Env } from './index.js';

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
  async list(opts: { prefix?: string } = {}) {
    return { keys: [...this.store.keys()].filter((k) => k.startsWith(opts.prefix ?? '')).map((name) => ({ name })), list_complete: true };
  }
}

const WALLET = '0x6669f2fadac4f46f1fc0fca98456fd067c6c5b85';
const OTHER = '0x' + '9'.repeat(40);
const ROOT = '9cab190a-13e7-4c2a-9f8d-18b55dad7337';
const NEW1 = '11111111-2222-4333-8444-555555555555';
const NEW2 = '22222222-3333-4444-8555-666666666666';
const RECEIVE = '0x' + '7'.repeat(40);
const BANK = { institution: 'GTBINGLA', institutionName: 'GTBank', accountIdentifier: '0123454821', accountName: 'ADA OKAFOR' };

let kv: MockKV;
let env: Env;
let orders: Record<string, Record<string, unknown>>;
let created: Array<Record<string, any>>;
let balance: bigint;
let nextId: string[];

const call = (method: string, path: string, body?: unknown) =>
  worker.fetch(new Request(`https://api.goodcash.xyz${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }), env);

beforeEach(() => {
  kv = new MockKV();
  balance = 770_000n; // $0.77 came back
  nextId = [NEW1, NEW2];
  created = [];
  orders = {
    [ROOT]: { id: ROOT, status: 'refunded', amount: '0.76', senderFee: '0.0076', source: { refundAddress: WALLET }, destination: { recipient: BANK } },
  };
  env = {
    PAYCREST_API_KEY: 'k',
    PAYCREST_API_SECRET: 's',
    PAYCREST_BASE_URL: 'https://api.paycrest.io',
    ORDER_STORE: kv as unknown as KVNamespace,
    ALLOWED_ORIGINS: 'https://goodcash.xyz',
    VERIFY_SWAP_ONCHAIN: 'false',
    RATE_LIMIT_MAX: '0',
    SENDER_FEE_PERCENT: '1',
    SENDER_FEE_ADDRESS: '0x' + '5'.repeat(40),
  } as Env;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.includes('forno') || u.includes('celo')) return Response.json({ jsonrpc: '2.0', id: 1, result: '0x' + balance.toString(16).padStart(64, '0') });
      if (u.endsWith('/v2/sender/orders') && init?.method === 'POST') {
        const b = JSON.parse(String(init.body));
        created.push(b);
        const id = nextId.shift()!;
        const amt = Number(b.amount);
        const toSend = (amt * 1.01 + 0.01).toFixed(6);
        const o = {
          id,
          status: 'initiated',
          amount: b.amount,
          rate: '1430',
          senderFee: (amt * 0.01).toFixed(6),
          transactionFee: '0.01',
          source: { refundAddress: b.source.refundAddress },
          destination: { recipient: b.destination.recipient },
          providerAccount: { network: 'celo', receiveAddress: RECEIVE, validUntil: new Date(Date.now() + 30 * 60_000).toISOString(), amountToTransfer: toSend, currency: 'USDT' },
        };
        orders[id] = o;
        return Response.json({ status: 'success', data: o }, { status: 201 });
      }
      const m = u.match(/\/v2\/sender\/orders\/([0-9a-f-]{36})$/);
      if (m) return orders[m[1]] ? Response.json({ status: 'success', data: orders[m[1]] }) : new Response('{}', { status: 404 });
      throw new Error(`unexpected fetch ${u}`);
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('sending a refunded cash out to the bank again', () => {
  it('S1. shows what came back and the same bank, masked, without asking the customer to type anything', async () => {
    const info = (await (await call('GET', `/orders/${ROOT}/resend?wallet=${WALLET}`)).json()) as Record<string, any>;
    expect(info).toMatchObject({ canResend: true, cameBack: '0.767600', available: '0.767600', bank: { institutionName: 'GTBank', last4: '4821', accountName: 'ADA O.' } });
    expect(JSON.stringify(info)).not.toContain('OKAFOR');
    expect(JSON.stringify(info)).not.toContain('0123454821');
  });

  it('S2. makes a new order to the same bank, sized so payout plus fees fit the dollars that came back, with the 1% fee', async () => {
    const res = await call('POST', `/orders/${ROOT}/resend`, { wallet: WALLET, feePercent: 1 });
    expect(res.status).toBe(201);
    const o = (await res.json()) as Record<string, any>;
    expect(o).toMatchObject({ orderId: NEW1, receiveAddress: RECEIVE, resendOf: ROOT, bank: { last4: '4821' } });
    expect(BigInt(o.payAmountAtomic)).toBeLessThanOrEqual(767_600n);
    expect(created[0].destination.recipient).toMatchObject({ institution: 'GTBINGLA', accountIdentifier: '0123454821', accountName: 'ADA OKAFOR' });
    expect(created[0].source.refundAddress).toBe(WALLET);
    expect(created[0].senderFeePercent).toBe('1');
    expect(kv.store.get(`resend:${ROOT}`)).toBe(NEW1);
  });

  it('S3. a different bank can be chosen', async () => {
    const other = { institution: 'ACCESSNG', accountIdentifier: '0987654321', accountName: 'ADA OKAFOR' };
    await call('POST', `/orders/${ROOT}/resend`, { wallet: WALLET, recipient: other, feePercent: 1 });
    expect(created[0].destination.recipient).toMatchObject(other);
  });

  it('S4. only the wallet the money came back to, and only a refunded order', async () => {
    expect((await call('POST', `/orders/${ROOT}/resend`, { wallet: OTHER })).status).toBe(403);
    orders[ROOT].status = 'settled';
    expect((await call('POST', `/orders/${ROOT}/resend`, { wallet: WALLET })).status).toBe(409);
    expect((await (await call('GET', `/orders/${ROOT}/resend?wallet=${WALLET}`)).json()) as object).toMatchObject({ canResend: false, reason: 'not_refunded' });
    expect(created).toHaveLength(0);
  });

  it('S5. never more than came back, even if the wallet holds more dollars', async () => {
    balance = 50_000_000n; // $50 in the wallet from elsewhere
    const o = (await (await call('POST', `/orders/${ROOT}/resend`, { wallet: WALLET, feePercent: 1 })).json()) as Record<string, any>;
    expect(BigInt(o.payAmountAtomic)).toBeLessThanOrEqual(767_600n);
  });

  it('S6. dollars moved out of the wallet, or too little left: says so and makes no order', async () => {
    balance = 0n;
    expect((await (await call('GET', `/orders/${ROOT}/resend?wallet=${WALLET}`)).json()) as object).toMatchObject({ canResend: false, reason: 'moved' });
    expect((await call('POST', `/orders/${ROOT}/resend`, { wallet: WALLET })).status).toBe(409);
    balance = 300_000n;
    expect((await (await call('GET', `/orders/${ROOT}/resend?wallet=${WALLET}`)).json()) as object).toMatchObject({ canResend: false, reason: 'too_small' });
    const res = await call('POST', `/orders/${ROOT}/resend`, { wallet: WALLET });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { reason: string }).reason).toBe('too_small');
    expect(created).toHaveLength(0);
  });

  it('S7. once it is on its way, it cannot be sent again; if that fails too, it can', async () => {
    await call('POST', `/orders/${ROOT}/resend`, { wallet: WALLET, feePercent: 1 });
    orders[NEW1].status = 'pending';
    expect((await call('POST', `/orders/${ROOT}/resend`, { wallet: WALLET })).status).toBe(409);
    expect((await (await call('GET', `/orders/${ROOT}/resend?wallet=${WALLET}`)).json()) as object).toMatchObject({ canResend: false, reason: 'already_sent', resentOrderId: NEW1 });
    orders[NEW1] = { ...orders[NEW1], status: 'refunded', amountReturned: '0.75' };
    balance = 750_000n;
    const again = await call('POST', `/orders/${ROOT}/resend`, { wallet: WALLET, feePercent: 1 });
    expect(again.status).toBe(201);
    expect(kv.store.get(`resend:${ROOT}`)).toBe(NEW2);
    expect(BigInt(((await again.json()) as { payAmountAtomic: string }).payAmountAtomic)).toBeLessThanOrEqual(750_000n);
  });

  it('S8. an order made but never paid can be replaced (for example to change the bank)', async () => {
    await call('POST', `/orders/${ROOT}/resend`, { wallet: WALLET, feePercent: 1 });
    expect((await call('POST', `/orders/${ROOT}/resend`, { wallet: WALLET, feePercent: 1 })).status).toBe(201);
    expect(kv.store.get(`resend:${ROOT}`)).toBe(NEW2);
  });

  it('S9. what came back: the partner\'s returned amount when given, else amount plus our fee', () => {
    expect(refundedAtomic({ amount: '0.76', senderFee: '0.0076' })).toBe(767_600n);
    expect(refundedAtomic({ amount: '0.76', senderFee: '0.0076', amountReturned: '0.75' })).toBe(750_000n);
  });
});
