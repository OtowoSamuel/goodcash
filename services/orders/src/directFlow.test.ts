/** Add G$ with no signature (depositAddress.ts), through the real Worker: order, Relay, status, emails, schedule. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from './index.js';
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
  async list(opts: { prefix?: string; limit?: number } = {}) {
    const all = [...this.store.keys()].filter((k) => k.startsWith(opts.prefix ?? '')).sort();
    return { keys: all.slice(0, opts.limit ?? 1000).map((name) => ({ name })), list_complete: true };
  }
}

const WALLET = '0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef';
const DEP = '0x856533b33e4526ca3df3b4df4205955056d9d3f0';
const ID = '660e8400-e29b-41d4-a716-446655440001';
const SECRET = 'test-secret';
const RID = '0x' + '12'.repeat(32);
const CELO_TX = '0x' + 'ab'.repeat(32);
const G = '0x62b8b11039fcfe5ab0c56e502b1c372a3d2a9c7a';

let kv: MockKV;
let env: Env;
let partnerStatus = 'pending';
let relayRecipient = WALLET;
let relayQuoteStatus = 200;
let relayRequests: unknown[] = [];
let paycrestBodies: Array<{ destination?: { recipient?: { address?: string } } }> = [];
let emails: string[] = [];

const call = (method: string, path: string, body?: unknown) =>
  worker.fetch(new Request(`https://api.goodcash.xyz${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }), env);

const orderBody = () => ({
  naira: 5000,
  wallet: WALLET,
  fullName: 'Ada Obi',
  birthDate: '1995-03-02',
  idType: 'BVN',
  idNumber: '22212345678',
  refundAccount: { institution: 'GTBINGLA', accountIdentifier: '0123456789', accountName: 'Ada Obi' },
});

async function signedWebhook(id: string, status: string): Promise<Response> {
  const payload = JSON.stringify({ event: `payment_order.${status}`, data: { id, status } });
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  return worker.fetch(new Request('https://api.goodcash.xyz/webhooks/paycrest', { method: 'POST', headers: { 'X-Paycrest-Signature': sig }, body: payload }), env);
}

const status = async () => (await (await call('GET', `/onramp/orders/${ID}`)).json()) as { stage: string; arrived: boolean; auto?: boolean; convert?: string; txHash?: string };

beforeEach(() => {
  kv = new MockKV();
  partnerStatus = 'pending';
  relayRecipient = WALLET;
  relayQuoteStatus = 200;
  relayRequests = [];
  paycrestBodies = [];
  emails = [];
  env = {
    PAYCREST_API_KEY: 'k',
    PAYCREST_API_SECRET: SECRET,
    PAYCREST_BASE_URL: 'https://api.paycrest.io',
    ORDER_STORE: kv as unknown as KVNamespace,
    ALLOWED_ORIGINS: 'https://goodcash.xyz',
    VERIFY_SWAP_ONCHAIN: 'false',
    RATE_LIMIT_MAX: '0',
    RELAY_API_KEY: 'relay-key',
    RESEND_API_KEY: 'resend-key',
  } as Env;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.includes('/api?module=logs')) return Response.json({ message: 'No logs found', result: [] });
      if (u.includes('/v2/rates/')) return Response.json({ data: { buy: { rate: '1400' } } });
      if (u === 'https://api.relay.link/quote/v2') {
        const b = JSON.parse(String(init?.body)) as { useDepositAddress?: boolean; amount: string };
        if (!b.useDepositAddress) throw new Error('only deposit-address quotes are expected');
        if (relayQuoteStatus !== 200) return Response.json({ errorCode: 'UNAUTHORIZED' }, { status: relayQuoteStatus });
        return Response.json({
          requestId: RID,
          steps: [{ id: 'deposit', depositAddress: { address: DEP, type: 'strict' } }],
          details: {
            recipient: relayRecipient,
            currencyIn: { currency: { chainId: 8453, address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' }, amount: b.amount },
            currencyOut: { currency: { chainId: 42220, address: G }, amount: '30000000000000000000000' },
          },
        });
      }
      if (u.startsWith('https://api.relay.link/requests/v3?')) {
        expect(new URL(u).searchParams.get('depositAddress')).toBe(DEP);
        return Response.json({ requests: relayRequests });
      }
      if (u.startsWith('https://api.resend.com')) {
        emails.push(String(JSON.parse(String(init?.body)).subject));
        return Response.json({ id: 'e1' });
      }
      if (u.endsWith('/v2/sender/orders') && init?.method === 'POST') {
        paycrestBodies.push(JSON.parse(String(init.body)));
        return Response.json(
          { status: 'success', data: { id: ID, status: 'initiated', providerAccount: { institution: 'Bank X', accountIdentifier: '9990001111', accountName: 'Pay Partner', amountToTransfer: '5000', currency: 'NGN', validUntil: '2026-12-18T22:00:00Z' } } },
          { status: 201 },
        );
      }
      if (u.includes('/v2/sender/orders/')) return Response.json({ data: { id: u.split('/').pop(), status: partnerStatus } });
      throw new Error(`unexpected fetch ${u}`);
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

describe('Add G$ with no signature', () => {
  it('D1. the payout partner sends the dollars to the one-time Relay address, not the wallet', async () => {
    const res = await call('POST', '/onramp/orders', orderBody());
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ orderId: ID, auto: true });
    expect(paycrestBodies[0].destination?.recipient?.address).toBe(DEP);
    expect(JSON.parse(kv.store.get(`onramp:${ID}`)!)).toMatchObject({ deposit: DEP, depositRequest: RID });
  });

  it('D2. no checked deposit address, no order: nothing is created at the payout partner', async () => {
    relayQuoteStatus = 401;
    expect((await call('POST', '/onramp/orders', orderBody())).status).toBe(503);
    relayQuoteStatus = 200;
    relayRecipient = '0x' + '9'.repeat(40); // Relay answered for someone else's wallet
    expect((await call('POST', '/onramp/orders', orderBody())).status).toBe(503);
    expect(paycrestBodies).toHaveLength(0);
  });

  it('D3. paid, then Relay delivers: status says so and the "arrived" email goes out once, never "come back and tap"', async () => {
    await call('POST', '/onramp/orders', orderBody());
    await call('POST', `/onramp/orders/${ID}/notify`, { email: 'ada@example.com', naira: '₦5,000' });
    partnerStatus = 'settled';
    await signedWebhook(ID, 'settled');
    expect(emails).toHaveLength(0); // no "ready" email: there is nothing to tap
    relayRequests = [{ status: 'pending', depositAddress: { address: DEP } }];
    expect(await status()).toMatchObject({ stage: 'done', arrived: false, auto: true, convert: 'working' });
    relayRequests = [{ status: 'success', depositAddress: { address: DEP }, data: { outTxs: [{ hash: CELO_TX, chainId: 42220 }] } }];
    expect(await status()).toMatchObject({ stage: 'done', arrived: true, convert: 'done', txHash: CELO_TX });
    await status();
    expect(emails).toEqual(['Your G$ is in your wallet']);
    expect(kv.store.has(`onrampdirect:${ID}`)).toBe(false);
  });

  it('D4. with the app closed, the schedule finishes it and emails', async () => {
    await call('POST', '/onramp/orders', orderBody());
    await call('POST', `/onramp/orders/${ID}/notify`, { email: 'ada@example.com', naira: '₦5,000' });
    await worker.scheduled({}, env);
    expect(kv.store.has(`onrampdirect:${ID}`)).toBe(true); // nothing at Relay yet
    relayRequests = [{ status: 'success', depositAddress: { address: DEP }, data: { outTxs: [{ hash: CELO_TX, chainId: 42220 }] } }];
    await worker.scheduled({}, env);
    expect(emails).toEqual(['Your G$ is in your wallet']);
    expect(kv.store.has(`onrampdirect:${ID}`)).toBe(false);
  });

  it('D5. Relay sends the dollars back: status says refund', async () => {
    await call('POST', '/onramp/orders', orderBody());
    partnerStatus = 'settled';
    relayRequests = [{ status: 'refund', depositAddress: { address: DEP } }];
    expect(await status()).toMatchObject({ stage: 'done', arrived: false, convert: 'refund' });
  });

  it('D6. the old signature route is refused for these orders', async () => {
    await call('POST', '/onramp/orders', orderBody());
    const res = await call('POST', '/relay/quote', { wallet: WALLET, amount: '3000000', asset: 'g', orderId: ID });
    expect(res.status).toBe(409);
  });

  it('D7. switched off, orders go back to the wallet as before', async () => {
    env.ONRAMP_DIRECT = 'off';
    const res = await call('POST', '/onramp/orders', orderBody());
    expect(await res.json()).not.toHaveProperty('auto');
    expect(paycrestBodies[0].destination?.recipient?.address).toBe(WALLET);
  });
});
