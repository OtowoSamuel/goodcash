import { describe, expect, it } from 'vitest';
import { encodeAbiParameters, toEventSelector } from 'viem';
import worker from './index.js';
import type { Env } from './index.js';
import { CLAIM_TOTALS_KEY, GOODDOLLAR_UBI, lastGoodCashClaim, readClaimTotals, recordClaim, RECORD_WINDOW_MS, summariseClaims, type ClaimRecordDeps } from './claimRecord';
import { liveChain, type Store } from './referral';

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
  async list() {
    return { keys: [], list_complete: true };
  }
}

const W = '0xabcdef0000000000000000000000000000000001';
const OTHER = '0xabcdef0000000000000000000000000000000002';
const TX = `0x${'a'.repeat(64)}`;
const TX2 = `0x${'b'.repeat(64)}`;
const NOW = Date.parse('2026-11-30T14:00:00Z');
const topicOf = (w: string) => `0x${'0'.repeat(24)}${w.slice(2).toLowerCase()}`;
const CLAIMED = toEventSelector('event UBIClaimed(address indexed account, uint256 amount)');
const claimLog = (w = W, amount = 119_250_000_000_000_000_000n, address = GOODDOLLAR_UBI) => ({ address, topics: [CLAIMED, topicOf(w)], data: encodeAbiParameters([{ type: 'uint256' }], [amount]) });

/** A pretend chain: receipts by transaction, and every block mined at `blockAt` */
function chain(receipts: Record<string, unknown>, blockAt = NOW - 30_000): ClaimRecordDeps & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    now: () => NOW,
    rpc: async (method, params) => {
      calls.push(method);
      if (method === 'eth_getTransactionReceipt') return receipts[(params[0] as string).toLowerCase()] ?? null;
      if (method === 'eth_getBlockByNumber') return { timestamp: `0x${Math.floor(blockAt / 1000).toString(16)}` };
      throw new Error(`unexpected ${method}`);
    },
  };
}
const ok = (logs: unknown[] = [claimLog()]) => ({ status: '0x1', blockNumber: '0x10', logs });
const envOf = (kv: MockKV, exclude?: string) => ({ ORDER_STORE: kv as unknown as Store, STATS_EXCLUDE_WALLETS: exclude });

describe('recording a claim made in GoodCash', () => {
  it('records a real claim for that wallet, with the G$ received, and adds it to the totals', async () => {
    const kv = new MockKV();
    const out = await recordClaim(envOf(kv), { wallet: W.toUpperCase().replace('0X', '0x'), tx: TX }, chain({ [TX]: ok() }));
    expect(out).toEqual({ ok: true, status: 'recorded', g: 119.25 });
    expect(await lastGoodCashClaim(kv as unknown as Store, W)).toBe(Math.floor((NOW - 30_000) / 1000) * 1000);
    const t = await readClaimTotals(kv as unknown as Store);
    expect(t).toMatchObject({ claims: 1, wallets: 1, g: 119.25 });
  });

  it('records each transaction once, however many times the app reports it', async () => {
    const kv = new MockKV();
    const deps = chain({ [TX]: ok() });
    await recordClaim(envOf(kv), { wallet: W, tx: TX }, deps);
    expect(await recordClaim(envOf(kv), { wallet: W, tx: TX }, deps)).toEqual({ ok: true, status: 'already', g: 119.25 });
    expect((await readClaimTotals(kv as unknown as Store)).claims).toBe(1);
  });

  it('finds the claim itself when the wallet never gave the app the transaction, and counts it once', async () => {
    const kv = new MockKV();
    const base = chain({ [TX]: ok() });
    let logs: unknown[] = [];
    const deps: ClaimRecordDeps = { now: base.now, rpc: async (m, p) => (m === 'eth_blockNumber' ? '0x5000' : m === 'eth_getLogs' ? logs : base.rpc(m, p)) };
    expect(await recordClaim(envOf(kv), { wallet: W }, deps)).toEqual({ ok: false, reason: 'pending' });
    logs = [{ transactionHash: TX }];
    expect(await recordClaim(envOf(kv), { wallet: W }, deps)).toEqual({ ok: true, status: 'recorded', g: 119.25 });
    expect(await recordClaim(envOf(kv), { wallet: W, tx: TX }, deps)).toMatchObject({ status: 'already' });
    expect(await recordClaim(envOf(kv), { wallet: OTHER }, deps)).toEqual({ ok: false, reason: 'not_claim' });
    expect((await readClaimTotals(kv as unknown as Store)).claims).toBe(1);
  });

  it('counts a second day as a second claim but not a second wallet', async () => {
    const kv = new MockKV();
    await recordClaim(envOf(kv), { wallet: W, tx: TX }, chain({ [TX]: ok() }));
    await recordClaim(envOf(kv), { wallet: W, tx: TX2 }, chain({ [TX2]: ok() }));
    expect(await readClaimTotals(kv as unknown as Store)).toMatchObject({ claims: 2, wallets: 1, g: 238.5 });
    expect(JSON.parse(kv.store.get(`claimw:${W}`)!)).toMatchObject({ n: 2 });
  });

  it("refuses someone else's claim, a failed transaction and a transaction that is not a claim", async () => {
    const kv = new MockKV();
    expect(await recordClaim(envOf(kv), { wallet: W, tx: TX }, chain({ [TX]: ok([claimLog(OTHER)]) }))).toEqual({ ok: false, reason: 'not_claim' });
    expect(await recordClaim(envOf(kv), { wallet: W, tx: TX }, chain({ [TX]: { ...ok(), status: '0x0' } }))).toEqual({ ok: false, reason: 'not_claim' });
    expect(await recordClaim(envOf(kv), { wallet: W, tx: TX }, chain({ [TX]: ok([claimLog(W, 1n, '0x9999999999999999999999999999999999999999')]) }))).toEqual({ ok: false, reason: 'not_claim' });
    expect(await recordClaim(envOf(kv), { wallet: W, tx: TX }, chain({ [TX]: ok([]) }))).toEqual({ ok: false, reason: 'not_claim' });
    expect(kv.store.size).toBe(0);
  });

  it('refuses a claim made long ago, so claims in other apps cannot be passed off later', async () => {
    const kv = new MockKV();
    const out = await recordClaim(envOf(kv), { wallet: W, tx: TX }, chain({ [TX]: ok() }, NOW - RECORD_WINDOW_MS - 1000));
    expect(out).toEqual({ ok: false, reason: 'too_old' });
    expect(kv.store.size).toBe(0);
  });

  it('says pending while the claim is not on the chain yet, and refuses bad input', async () => {
    const kv = new MockKV();
    expect(await recordClaim(envOf(kv), { wallet: W, tx: TX }, chain({}))).toEqual({ ok: false, reason: 'pending' });
    expect(await recordClaim(envOf(kv), { wallet: 'nope', tx: TX }, chain({}))).toEqual({ ok: false, reason: 'bad_input' });
    expect(await recordClaim(envOf(kv), { wallet: W, tx: '0x12' }, chain({}))).toEqual({ ok: false, reason: 'bad_input' });
  });

  it("keeps the team's own wallets out of the public totals but still records them", async () => {
    const kv = new MockKV();
    await recordClaim(envOf(kv, W), { wallet: W, tx: TX }, chain({ [TX]: ok() }));
    expect(kv.store.get(CLAIM_TOTALS_KEY)).toBeUndefined();
    expect(await lastGoodCashClaim(kv as unknown as Store, W)).toBeGreaterThan(0);
  });

  it('summarises the last 12 weeks with this week last', async () => {
    const s = summariseClaims({ claims: 3, wallets: 2, g: 300, firstAt: '2026-11-30T10:00:00.000Z', weeks: { '2026-11-30': { claims: 3, g: 300 } } }, new Date(NOW));
    expect(s.weekly).toHaveLength(12);
    expect(s.thisWeek).toEqual({ claims: 3, gDollars: 300 });
    expect(s).toMatchObject({ claims: 3, wallets: 2, gDollars: 300 });
  });
});

describe('referrals use GoodCash claims only', () => {
  it('reads the last GoodCash claim, not claims made in other apps', async () => {
    const kv = new MockKV();
    const c = liveChain({ ORDER_STORE: kv as unknown as KVNamespace });
    expect(await c.lastClaimedAt(W)).toBe(0);
    await recordClaim(envOf(kv), { wallet: W, tx: TX }, chain({ [TX]: ok() }));
    expect(await c.lastClaimedAt(W)).toBeGreaterThan(0);
  });
});

describe('POST /claim/record', () => {
  it('refuses bad input with 400', async () => {
    const env = { ORDER_STORE: new MockKV() } as unknown as Env;
    const res = await worker.fetch(new Request('https://api.test/claim/record', { method: 'POST', body: JSON.stringify({ wallet: 'nope', tx: TX }) }), env);
    expect(res.status).toBe(400);
    const bad = await worker.fetch(new Request('https://api.test/claim/record', { method: 'POST', body: 'not json' }), env);
    expect(bad.status).toBe(400);
  });
});

describe('listClaimWallets', () => {
  it('lists every wallet that claimed, across pages, and skips odd keys', async () => {
    const { listClaimWallets } = await import('./claimRecord');
    const W1 = '0x' + '1'.repeat(40);
    const W2 = '0x' + '2'.repeat(40);
    const pages = [
      { keys: [{ name: `claimw:${W1}` }, { name: 'claimw:nonsense' }], list_complete: false, cursor: 'next' },
      { keys: [{ name: `claimw:${W2.toUpperCase().replace('0X', '0x')}` }], list_complete: true },
    ];
    const seen: Array<string | undefined> = [];
    const store = { list: async (o: { cursor?: string }) => { seen.push(o.cursor); return pages[seen.length - 1]; } };
    expect(await listClaimWallets(store as never)).toEqual([W1, W2]);
    expect(seen).toEqual([undefined, 'next']);
  });
});
