/**
 * Naira-in History (Naira -> G$ / CELO rows in a wallet's History): a row per order, kept in step with the order,
 * without wearing out storage, without ever breaking an order, plus the one-time catch-up for earlier orders.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker, { backfillOnrampHistory, matchOnrampDeliveries } from './index.js';
import type { Env } from './index.js';
import { fakeDeposit } from './testDeposit.js';

class MockKV {
  store = new Map<string, string>();
  puts: string[] = [];
  failPutsFor: string | null = null;
  async get(k: string) {
    return this.store.get(k) ?? null;
  }
  async put(k: string, v: string) {
    if (this.failPutsFor && k.startsWith(this.failPutsFor)) throw new Error('KV put failed');
    this.puts.push(k);
    this.store.set(k, v);
  }
  async delete(k: string) {
    this.store.delete(k);
  }
  async list(opts: { prefix?: string; limit?: number; cursor?: string } = {}) {
    const all = [...this.store.keys()].filter((k) => k.startsWith(opts.prefix ?? '')).sort();
    const start = opts.cursor ? Number(opts.cursor) : 0;
    const limit = opts.limit ?? 1000;
    const done = start + limit >= all.length;
    return { keys: all.slice(start, start + limit).map((name) => ({ name })), list_complete: done, ...(done ? {} : { cursor: String(start + limit) }) };
  }
}

const WALLET = '0xDeaDbeefdEAdbeefdEadbEEFdeadbeEFdEaDbeeF';
const ID = '660e8400-e29b-41d4-a716-446655440001';
const ID2 = '660e8400-e29b-41d4-a716-446655440002';

let kv: MockKV;
let env: Env;
let partnerStatus = 'pending';
let partnerCalls = 0;
let scanItems: unknown[] = [];
let scanCalls = 0;
let scanHttp = 200;
let txSender: Record<string, string> = {};
const rpcFails = new Set<string>();
const SOLVER = '0xf70da97812cb96acdf810712aa562db8dfa3dbef';

const call = (method: string, path: string, body?: unknown) =>
  worker.fetch(
    new Request(`https://api.goodcash.xyz${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }),
    env
  );

const ORDER_BODY = {
  naira: 5000,
  wallet: WALLET,
  fullName: 'Ada Obi',
  birthDate: '1995-03-02',
  idType: 'BVN',
  idNumber: '22212345678',
  refundAccount: { institution: 'GTBINGLA', accountIdentifier: '0123456789', accountName: 'Ada Obi' },
};

beforeEach(() => {
  kv = new MockKV();
  partnerStatus = 'pending';
  partnerCalls = 0;
  scanItems = [];
  scanCalls = 0;
  scanHttp = 200;
  txSender = {};
  rpcFails.clear();
  env = {
    PAYCREST_API_KEY: 'k',
    PAYCREST_API_SECRET: 's',
    PAYCREST_BASE_URL: 'https://api.paycrest.io',
    ORDER_STORE: kv as unknown as KVNamespace,
    ALLOWED_ORIGINS: 'https://goodcash.xyz',
    VERIFY_SWAP_ONCHAIN: 'false',
    RATE_LIMIT_MAX: '0',
  } as Env;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      const dq = fakeDeposit(u, init);
      if (dq) return dq;
      if (u.includes('forno.celo.org')) {
        const { method, params } = JSON.parse(String(init?.body)) as { method: string; params: string[] };
        if (method === 'eth_getTransactionByHash') {
          if (rpcFails.has(String(params[0]).toLowerCase())) return new Response('rate limited', { status: 429 });
          return Response.json({ result: { from: txSender[String(params[0]).toLowerCase()] ?? SOLVER } });
        }
        return Response.json({ result: method === 'eth_blockNumber' ? '0x100000' : [] });
      }
      if (u.includes('/api/v2/addresses/') && u.includes('/token-transfers')) {
        scanCalls++;
        return scanHttp === 200 ? Response.json({ items: scanItems, next_page_params: null }) : new Response('slow down', { status: scanHttp });
      }
      if (u.includes('/v2/rates/')) return Response.json({ data: { buy: { rate: '1400' } } });
      if (u.endsWith('/v2/sender/orders') && init?.method === 'POST') {
        return Response.json(
          { status: 'success', data: { id: ID, status: 'initiated', providerAccount: { institution: 'Bank X', accountIdentifier: '9990001111', accountName: 'Pay Partner', amountToTransfer: '5000', currency: 'NGN', validUntil: '2026-11-08T22:00:00Z' } } },
          { status: 201 }
        );
      }
      if (u.includes('/v2/sender/orders/')) {
        partnerCalls++;
        return Response.json({ data: { id: u.split('/').pop(), status: partnerStatus } });
      }
      throw new Error(`unexpected fetch ${u}`);
    })
  );
});

afterEach(() => vi.unstubAllGlobals());

const history = async (wallet = WALLET) =>
  (await (await call('GET', `/history?wallet=${wallet}`)).json()) as { onramps: Array<{ orderId: string; naira: number; asset: string; stage: string; arrived: boolean; out?: number; usd?: number }> };

describe('a History row per naira order', () => {
  it('H1. starts when the order is created, with the amounts the app showed (labels only), and holds no personal details', async () => {
    const res = await call('POST', '/onramp/orders', { ...ORDER_BODY, asset: 'celo', expectedOut: 3.21, expectedUsd: 3.3 });
    expect(res.status).toBe(201);
    const row = (await kv.get(`onramp-wallet:${WALLET.toLowerCase()}:${ID}`))!;
    expect(JSON.parse(row)).toMatchObject({ naira: 5000, asset: 'celo', stage: 'waiting', out: 3.21, usd: 3.3 });
    expect(row).not.toMatch(/Ada|22212345678|0123456789/);
    const h = await history();
    expect(h.onramps).toHaveLength(1);
    expect(h.onramps[0]).toMatchObject({ orderId: ID, naira: 5000, asset: 'celo', stage: 'waiting', arrived: false });
  });

  it('H2. an order is still created when History cannot save its row', async () => {
    kv.failPutsFor = 'onramp-wallet:';
    const res = await call('POST', '/onramp/orders', ORDER_BODY);
    expect(res.status).toBe(201);
    expect(((await res.json()) as { orderId: string }).orderId).toBe(ID);
    expect(await kv.get(`onramp:${ID}`)).not.toBeNull();
  });

  it('H3. History follows the payout partner (asked together, not one by one) and keeps the answer', async () => {
    await call('POST', '/onramp/orders', ORDER_BODY);
    partnerStatus = 'fulfilling';
    const h = await history();
    expect(h.onramps[0].stage).toBe('received');
    const again = await history();
    expect(again.onramps[0].stage).toBe('received');
    expect(partnerCalls).toBe(1); // asked once, then trusted for ten minutes
  });

  it('H4. only that wallet sees its rows', async () => {
    await call('POST', '/onramp/orders', ORDER_BODY);
    expect((await history('0x1111111111111111111111111111111111111111')).onramps).toEqual([]);
  });
});

describe('asking for an order status does not wear out storage', () => {
  it('H5. many status checks with no change write nothing; a real change writes once', async () => {
    await call('POST', '/onramp/orders', ORDER_BODY);
    partnerStatus = 'pending';
    kv.puts.length = 0;
    for (let i = 0; i < 10; i++) expect((await call('GET', `/onramp/orders/${ID}`)).status).toBe(200);
    expect(kv.puts.filter((k) => k.startsWith('onramp-wallet:'))).toHaveLength(0);
    partnerStatus = 'fulfilling';
    for (let i = 0; i < 10; i++) await call('GET', `/onramp/orders/${ID}`);
    expect(kv.puts.filter((k) => k.startsWith('onramp-wallet:'))).toHaveLength(1);
    expect(JSON.parse((await kv.get(`onramp-wallet:${WALLET.toLowerCase()}:${ID}`))!).stage).toBe('received');
  });

  it('H6. "arrived" is recorded once the swap is confirmed, and a late message never undoes a finished order', async () => {
    await call('POST', '/onramp/orders', ORDER_BODY);
    const key = `onramp-wallet:${WALLET.toLowerCase()}:${ID}`;
    await kv.put(key, JSON.stringify({ ...JSON.parse((await kv.get(key))!), arrived: true, stage: 'done' }));
    partnerStatus = 'pending'; // an old answer
    const res = (await (await call('GET', `/onramp/orders/${ID}`)).json()) as { arrived: boolean };
    expect(res.arrived).toBe(true);
    expect((await history()).onramps[0]).toMatchObject({ arrived: true, stage: 'done' });
  });
});

describe('catching up orders made before History existed', () => {
  const old = (id: string, wallet: string, naira: number, asset: string, ageDays: number) =>
    kv.put(`onramp:${id}`, JSON.stringify({ wallet: wallet.toLowerCase(), naira, asset, createdAt: Date.now() - ageDays * 86400_000 }));

  it('H7. gives each earlier order its row (naira, asset, original time), skips ones that already have one, and finishes', async () => {
    await old(ID, WALLET, 5000, 'celo', 3);
    await old(ID2, WALLET, 2000, 'g', 6);
    await kv.put(`onramp-wallet:${WALLET.toLowerCase()}:${ID2}`, JSON.stringify({ naira: 2000, asset: 'g', at: 1, stage: 'done', arrived: true }));
    const out = await backfillOnrampHistory(env);
    expect(out).toEqual({ scanned: 2, added: 1, done: true });
    const added = JSON.parse((await kv.get(`onramp-wallet:${WALLET.toLowerCase()}:${ID}`))!);
    expect(added).toMatchObject({ naira: 5000, asset: 'celo' });
    expect(Math.abs(added.at - (Date.now() / 1000 - 3 * 86400))).toBeLessThan(5);
    expect(added.stage).toBeUndefined(); // History asks the payout partner the first time
    // an existing row is never overwritten
    expect(JSON.parse((await kv.get(`onramp-wallet:${WALLET.toLowerCase()}:${ID2}`))!)).toMatchObject({ arrived: true, stage: 'done', at: 1 });
    // done for good: nothing more is read
    expect(await backfillOnrampHistory(env)).toEqual({ scanned: 0, added: 0, done: true });
  });

  it('H8. the earlier order then shows in History with its real stage from the partner', async () => {
    await old(ID, WALLET, 5000, 'g', 2);
    await backfillOnrampHistory(env);
    partnerStatus = 'settled';
    const h = await history();
    expect(h.onramps[0]).toMatchObject({ orderId: ID, naira: 5000, asset: 'g', stage: 'done', arrived: false });
  });

  it('H9. works through a long list a few at a time, without losing its place', async () => {
    for (let i = 0; i < 45; i++) await old(`660e8400-e29b-41d4-a716-4466554400${String(i).padStart(2, '0')}`, WALLET, 1000 + i, 'g', 1);
    const runs = [await backfillOnrampHistory(env), await backfillOnrampHistory(env), await backfillOnrampHistory(env)];
    expect(runs.map((r) => r.scanned)).toEqual([20, 20, 5]);
    expect(runs.map((r) => r.done)).toEqual([false, false, true]);
    expect(runs.reduce((n, r) => n + r.added, 0)).toBe(45);
  });

  it('H10. skips records it cannot use, and never touches other order keys', async () => {
    await kv.put(`onramp:${ID}`, 'not json');
    await kv.put(`onramp:${ID2}`, JSON.stringify({ wallet: 'nope', naira: 5, asset: 'g', createdAt: 1 }));
    await kv.put(`onramphold:${ID}`, '1');
    await kv.put(`onrampnotify:${ID}`, JSON.stringify({ to: 'a@b.c' }));
    const out = await backfillOnrampHistory(env);
    expect(out.added).toBe(0);
    expect([...kv.store.keys()].some((k) => k.startsWith('onramp-wallet:'))).toBe(false);
  });

  it('H11. runs on the worker schedule', async () => {
    await old(ID, WALLET, 5000, 'g', 1);
    await worker.scheduled({}, env);
    expect(await kv.get(`onramp-wallet:${WALLET.toLowerCase()}:${ID}`)).not.toBeNull();
  });
});


// ---------------------------------------------------------------------------
// The real delivery: amount, receipt and Paid come from the G$ / CELO that actually reached the wallet
// ---------------------------------------------------------------------------
const G = '0x62B8B11039FcfE5aB0C56E502b1C372A3d2a9c7A';
const CELO = '0x471EcE3750Da237f93B8E339c536989b8978a438';
const TX1 = `0x${'98d5dd6bce'.padEnd(64, 'a')}`;
const TX2 = `0x${'4444'.padEnd(64, 'b')}`;

/** One entry of the explorer's transfer list (the shape the real explorer returns). */
const item = (over: { at: string; value?: string; token?: string; symbol?: string; tx?: string; decimals?: string }) => ({
  timestamp: over.at,
  transaction_hash: over.tx ?? TX1,
  token: { address: over.token ?? G, symbol: over.symbol ?? '$G' },
  total: { value: over.value ?? '5606336269326258012160', decimals: over.decimals ?? '18' },
  from: { hash: '0x0729E2a4716d9f7dD17858d5d504426D228697f7' },
});

const delivery = (over: { txHash?: string; out?: number; at: number; asset?: 'g' | 'celo' }) => ({ txHash: over.txHash ?? TX1.toLowerCase(), out: over.out ?? 5606.336, at: over.at, asset: over.asset ?? ('g' as const) });

describe('matching naira orders to the deliveries that fulfilled them', () => {
  const T0 = 1_794_223_810; // order created 11:30:10

  it('D1. your case: an order and a delivery a minute and a half later', () => {
    const m = matchOnrampDeliveries([{ orderId: 'a', asset: 'g', at: T0 }], [delivery({ at: T0 + 93 })]);
    expect(m.get('a')).toMatchObject({ txHash: TX1.toLowerCase(), out: 5606.336 });
  });

  it('D2. several orders: oldest first, each delivery used once, and an order with no delivery stays unmatched', () => {
    const m = matchOnrampDeliveries(
      [
        { orderId: 'second', asset: 'g', at: T0 + 1000 },
        { orderId: 'first', asset: 'g', at: T0 },
        { orderId: 'third', asset: 'g', at: T0 + 5000 },
      ],
      [delivery({ at: T0 + 60, txHash: TX1.toLowerCase() }), delivery({ at: T0 + 1100, txHash: TX2.toLowerCase(), out: 3000 })]
    );
    expect(m.get('first')?.txHash).toBe(TX1.toLowerCase());
    expect(m.get('second')?.txHash).toBe(TX2.toLowerCase());
    expect(m.has('third')).toBe(false);
  });

  it('D3. an order that already knows its transaction is matched exactly, even out of order', () => {
    const m = matchOnrampDeliveries(
      [{ orderId: 'late', asset: 'g', at: T0 + 10, txHash: TX2 }, { orderId: 'early', asset: 'g', at: T0 }],
      [delivery({ at: T0 + 60, txHash: TX1.toLowerCase() }), delivery({ at: T0 + 100, txHash: TX2.toLowerCase() })]
    );
    expect(m.get('late')?.txHash).toBe(TX2.toLowerCase());
    expect(m.get('early')?.txHash).toBe(TX1.toLowerCase());
  });

  it('D4. the right asset, and only deliveries made after the order began', () => {
    expect(matchOnrampDeliveries([{ orderId: 'c', asset: 'celo', at: T0 }], [delivery({ at: T0 + 60, asset: 'g' })]).size).toBe(0);
    expect(matchOnrampDeliveries([{ orderId: 'c', asset: 'celo', at: T0 }], [delivery({ at: T0 + 60, asset: 'celo', out: 10.26 })]).get('c')?.out).toBe(10.26);
    expect(matchOnrampDeliveries([{ orderId: 'g', asset: 'g', at: T0 }], [delivery({ at: T0 - 3600 })]).size).toBe(0);
  });
});

describe('History fills in the real delivery', () => {
  const makeOrder = async () => {
    await call('POST', '/onramp/orders', ORDER_BODY);
    partnerStatus = 'settled'; // the payout partner delivered the dollars
    return JSON.parse((await kv.get(`onramp-wallet:${WALLET.toLowerCase()}:${ID}`))!).at as number;
  };
  const iso = (sec: number) => new Date(sec * 1000).toISOString();
  const rowOf = async () => (await history()).onramps[0] as Record<string, unknown>;

  it('H12. a settled order whose G$ arrived shows the real amount, the receipt and Paid', async () => {
    const at = await makeOrder();
    scanItems = [item({ at: iso(at + 93) })];
    const row = await rowOf();
    expect(row).toMatchObject({ orderId: ID, naira: 5000, stage: 'done', arrived: true, actual: true, txHash: TX1.toLowerCase() });
    expect(row.out).toBeCloseTo(5606.336, 3);
  });

  it('H13. the answer is kept: the explorer is not asked again', async () => {
    const at = await makeOrder();
    scanItems = [item({ at: iso(at + 93) })];
    await history();
    await history();
    await history();
    expect(scanCalls).toBe(1);
  });

  it('H14. no delivery yet: the order stays "on its way" and is checked at most every 15 minutes', async () => {
    const at = await makeOrder();
    expect(await rowOf()).toMatchObject({ stage: 'done', arrived: false });
    await history();
    await history();
    expect(scanCalls).toBe(1);
    // 16 minutes later it looks again, and now finds it
    const key = `onramp-wallet:${WALLET.toLowerCase()}:${ID}`;
    const row = JSON.parse((await kv.get(key))!);
    await kv.put(key, JSON.stringify({ ...row, arrivalCheckedAt: Date.now() - 16 * 60_000 }));
    scanItems = [item({ at: iso(at + 120) })];
    expect(await rowOf()).toMatchObject({ arrived: true, actual: true });
    expect(scanCalls).toBe(2);
  });

  it('H15. if the explorer is slow or limits us, nothing breaks and it is not hammered', async () => {
    await makeOrder();
    scanHttp = 429;
    expect(await rowOf()).toMatchObject({ stage: 'done', arrived: false });
    await history();
    await history();
    expect(scanCalls).toBe(1);
  });

  it('H16. an order still waiting for its naira is never matched to anything', async () => {
    await call('POST', '/onramp/orders', ORDER_BODY);
    partnerStatus = 'pending';
    scanItems = [item({ at: iso(Date.now() / 1000 + 60) })];
    expect(await rowOf()).toMatchObject({ stage: 'waiting', arrived: false });
    expect(scanCalls).toBe(0);
  });

  it('H17. an order the app already marked arrived gets the real amount instead of the quoted minimum', async () => {
    await call('POST', '/onramp/orders', { ...ORDER_BODY, expectedOut: 5357 });
    const key = `onramp-wallet:${WALLET.toLowerCase()}:${ID}`;
    const row = JSON.parse((await kv.get(key))!);
    await kv.put(key, JSON.stringify({ ...row, stage: 'done', arrived: true, checkedAt: Date.now(), txHash: TX1 }));
    scanItems = [item({ at: iso(row.at + 90) })];
    const after = await rowOf();
    expect(after).toMatchObject({ arrived: true, actual: true });
    expect(after.out).toBeCloseTo(5606.336, 3);
  });

  it("H18. only deliveries from the cross-chain relayer count: the customer's own swaps, UBI claims and plain transfers never do", async () => {
    const at = await makeOrder();
    // a G$ transfer that the customer's own wallet started (a swap, a claim) arrives in the same minute
    txSender[TX2.toLowerCase()] = WALLET.toLowerCase();
    scanItems = [item({ at: iso(at + 30), tx: TX2, value: '15812351197643903852329' })];
    expect(await rowOf()).toMatchObject({ stage: 'done', arrived: false });
  });

  it('H19. a delivery for another asset, or from before the order, is ignored; the right one is found among them', async () => {
    const at = await makeOrder();
    scanItems = [
      item({ at: iso(at + 200), token: CELO, symbol: 'CELO', value: '2523296117198132939', tx: TX2 }), // CELO, not G$
      item({ at: iso(at - 3600), tx: `0x${'7'.repeat(64)}` }), // an hour before the order
      item({ at: iso(at + 93) }),
    ];
    const row = await rowOf();
    expect(row).toMatchObject({ arrived: true, txHash: TX1.toLowerCase() });
  });

  it('H20. other tokens in the wallet (USDT and so on) are ignored', async () => {
    const at = await makeOrder();
    scanItems = [item({ at: iso(at + 60), token: '0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e', symbol: 'USDT', value: '4577', decimals: '6' })];
    expect(await rowOf()).toMatchObject({ arrived: false });
  });
});

describe('older finished orders never take a newer order\'s delivery (21 Dec 2026)', () => {
  const pad = (s: string) => `0x${s.padEnd(64, '0')}`;
  const iso = (sec: number) => new Date(sec * 1000).toISOString();

  it('D5. an order whose real delivery is known only takes its own transaction', () => {
    const T0 = 1_794_223_810;
    const m = matchOnrampDeliveries(
      [
        { orderId: 'old', asset: 'celo', at: T0 - 86_400, txHash: pad('01d'), actual: true },
        { orderId: 'new', asset: 'celo', at: T0 },
      ],
      [delivery({ at: T0 + 300, txHash: pad('ne3'), asset: 'celo', out: 28.18 })]
    );
    expect(m.has('old')).toBe(false);
    expect(m.get('new')?.out).toBe(28.18);
  });

  it('H21. a no-signature CELO top-up shows what really arrived and its receipt, even with older top-ups and many G$ transfers', async () => {
    const now = Math.floor(Date.now() / 1000);
    const w = WALLET.toLowerCase();
    // Three older top-ups, already read from the chain; their own deliveries are older than the explorer list we get
    for (let i = 1; i <= 3; i++) {
      await kv.put(`onramp-wallet:${w}:old-${i}`, JSON.stringify({ naira: 2000, asset: 'celo', at: now - 86_400 * (i + 1), stage: 'done', arrived: true, actual: true, out: 26, txHash: pad(`01d${i}`) }));
    }
    // The new one: marked arrived by Relay's status, still showing the quote (26.61) and no receipt
    await kv.put(`onramp-wallet:${w}:new-1`, JSON.stringify({ naira: 2000, asset: 'celo', at: now - 600, stage: 'done', arrived: true, out: 26.61 }));
    // Newest first, as the explorer returns them: ten G$ transfers, then the CELO delivery
    scanItems = [
      ...Array.from({ length: 10 }, (_, i) => item({ at: iso(now - 60 - i), tx: pad(`9${i}`) })),
      item({ at: iso(now - 300), token: CELO, symbol: 'CELO', value: '28180362382713415000', tx: pad('ab8caf') }),
    ];
    const rows = (await history()).onramps as Array<Record<string, unknown>>;
    const row = rows.find((r) => r.orderId === 'new-1')!;
    expect(row).toMatchObject({ arrived: true, actual: true, txHash: pad('ab8caf') });
    expect(row.out).toBeCloseTo(28.18, 2);
    // The older rows keep their own receipts
    for (let i = 1; i <= 3; i++) expect(rows.find((r) => r.orderId === `old-${i}`)).toMatchObject({ actual: true, txHash: pad(`01d${i}`) });
  });
});

describe('one delivery missing never shifts the others (22 Dec 2026)', () => {
  const pad = (x: string) => `0x${x.padEnd(64, '0')}`;
  const iso = (sec: number) => new Date(sec * 1000).toISOString();

  it('D6. a delivery more than 12 hours after an order is not that order\'s', () => {
    const T0 = 1_794_223_810;
    const m = matchOnrampDeliveries(
      [{ orderId: 'a', asset: 'celo', at: T0 }, { orderId: 'b', asset: 'celo', at: T0 + 20 * 3600 }],
      [delivery({ at: T0 + 20 * 3600 + 60, asset: 'celo', txHash: pad('bb'), out: 26.4 })]
    );
    expect(m.has('a')).toBe(false);
    expect(m.get('b')?.out).toBe(26.4);
  });

  it('H22. if the chain cannot confirm one delivery, nothing is matched and it is tried again later', async () => {
    const now = Math.floor(Date.now() / 1000);
    const w = WALLET.toLowerCase();
    await kv.put(`onramp-wallet:${w}:o1`, JSON.stringify({ naira: 2000, asset: 'celo', at: now - 7200, stage: 'done', arrived: true, out: 25 }));
    await kv.put(`onramp-wallet:${w}:o2`, JSON.stringify({ naira: 2000, asset: 'celo', at: now - 3600, stage: 'done', arrived: true, out: 25 }));
    scanItems = [
      item({ at: iso(now - 3500), token: CELO, symbol: 'CELO', value: '26400000000000000000', tx: pad('d2') }),
      item({ at: iso(now - 7100), token: CELO, symbol: 'CELO', value: '26300000000000000000', tx: pad('d1') }),
    ];
    rpcFails.add(pad('d1')); // the older delivery's check fails this time
    let rows = (await history()).onramps as Array<Record<string, unknown>>;
    expect(rows.find((r) => r.orderId === 'o2')).not.toMatchObject({ actual: true });
    expect(rows.find((r) => r.orderId === 'o1')).not.toMatchObject({ actual: true });
    // 16 minutes later the check works, and each order gets its own delivery
    rpcFails.clear();
    for (const id of ['o1', 'o2']) {
      const k = `onramp-wallet:${w}:${id}`;
      await kv.put(k, JSON.stringify({ ...JSON.parse((await kv.get(k))!), arrivalCheckedAt: Date.now() - 16 * 60_000 }));
    }
    rows = (await history()).onramps as Array<Record<string, unknown>>;
    expect(rows.find((r) => r.orderId === 'o1')).toMatchObject({ actual: true, txHash: pad('d1') });
    expect(rows.find((r) => r.orderId === 'o2')).toMatchObject({ actual: true, txHash: pad('d2') });
  });
});
