import { describe, expect, it } from 'vitest';
import { INDEX_STATE_KEY, WINDOW, indexWalletKey, indexedCashOuts, runCashOutIndex, type IndexTarget } from './cashOutIndex';

const ROUTER = '0x546698368a246539df5e641edc2b79c5782ea359';
const TOPIC0 = '0xf76a';
const A = '0x' + 'a'.repeat(40);
const B = '0x' + 'b'.repeat(40);
const PAY = '0x' + 'c'.repeat(40);
const topicOf = (w: string) => `0x${'0'.repeat(24)}${w.slice(2)}`;
const target: IndexTarget = { router: ROUTER, topic0: TOPIC0, deployBlock: 1000, v2: true };

/** A chain whose head is `head` (the index stays 10 behind), one block a second, block N made at N + 5000 seconds */
function chain(head: number, logs: Array<{ block: number; wallet: string; tx: string }>, opts: { failFrom?: number } = {}) {
  const kv = new Map<string, string>();
  let logCalls = 0;
  const deps = {
    kv,
    calls: () => logCalls,
    get: async (k: string) => kv.get(k) ?? null,
    put: async (k: string, v: string) => void kv.set(k, v),
    rpc: async (method: string, params: unknown[]) => {
      if (method === 'eth_blockNumber') return `0x${head.toString(16)}`;
      if (method === 'eth_getBlockByNumber') return { timestamp: `0x${(parseInt(params[0] as string, 16) + 5000).toString(16)}` };
      logCalls++;
      const q = params[0] as { fromBlock: string; toBlock: string; topics: string[] };
      const from = parseInt(q.fromBlock, 16);
      const to = parseInt(q.toBlock, 16);
      if (to - from + 1 > WINDOW) throw new Error('range too big');
      if (opts.failFrom !== undefined && from >= opts.failFrom) throw new Error('node busy');
      return logs
        .filter((l) => l.block >= from && l.block <= to && (!q.topics[1] || q.topics[1] === topicOf(l.wallet)))
        .map((l) => ({ transactionHash: l.tx, data: '0x00', blockNumber: `0x${l.block.toString(16)}`, topics: [TOPIC0, topicOf(l.wallet), topicOf(PAY)] }));
    },
  };
  return deps;
}

describe('cash out index', () => {
  it('reads every router window once, keeps each cash out under its wallet, and works out the time', async () => {
    const d = chain(30_000, [
      { block: 1500, wallet: A, tx: '0x1' },
      { block: 12_000, wallet: B, tx: '0x2' },
      { block: 25_000, wallet: A, tx: '0x3' },
    ]);
    const out = await runCashOutIndex(d, [target], 100);
    expect(out.caughtUp).toBe(true);
    expect(out.found).toBe(3);
    const a = JSON.parse(d.kv.get(indexWalletKey(A))!);
    expect(a.map((r: { transactionHash: string }) => r.transactionHash)).toEqual(['0x1', '0x3']);
    expect(parseInt(a[0].timeStamp, 16)).toBe(1500 + 5000);
    expect(a[0].payTo).toBe(PAY);
    expect(JSON.parse(d.kv.get(INDEX_STATE_KEY)!).next[ROUTER]).toBe(29_991);
  });

  it('stops at the window budget and carries on next run without counting anything twice', async () => {
    const d = chain(30_000, [
      { block: 1500, wallet: A, tx: '0x1' },
      { block: 25_000, wallet: A, tx: '0x3' },
    ]);
    const first = await runCashOutIndex(d, [target], 2);
    expect(first.caughtUp).toBe(false);
    expect(JSON.parse(d.kv.get(indexWalletKey(A))!)).toHaveLength(1);
    // While far behind, a wallet's year is not served from the list
    expect(await indexedCashOuts(d, [target], A)).toBeNull();
    await runCashOutIndex(d, [target], 100);
    await runCashOutIndex(d, [target], 100);
    expect(JSON.parse(d.kv.get(indexWalletKey(A))!)).toHaveLength(2);
  });

  it('does not move past a window the node failed to answer', async () => {
    const d = chain(30_000, [{ block: 20_000, wallet: A, tx: '0x9' }], { failFrom: 16_000 });
    await runCashOutIndex(d, [target], 100);
    expect(JSON.parse(d.kv.get(INDEX_STATE_KEY)!).next[ROUTER]).toBe(16_000);
    expect(d.kv.get(indexWalletKey(A))).toBeUndefined();
  });

  it("serves a wallet's year from the list plus the blocks not read yet, for that wallet only", async () => {
    const d = chain(30_000, [{ block: 1500, wallet: A, tx: '0x1' }]);
    await runCashOutIndex(d, [target], 100);
    // Later: a new cash out after the last run, and a new head
    const later = chain(31_000, [
      { block: 1500, wallet: A, tx: '0x1' },
      { block: 30_500, wallet: A, tx: '0x4' },
      { block: 30_600, wallet: B, tx: '0x5' },
    ]);
    for (const [k, v] of d.kv) later.kv.set(k, v);
    const rows = await indexedCashOuts(later, [target], A);
    expect(rows!.map((r) => r.transactionHash).sort()).toEqual(['0x1', '0x4']);
    expect(later.calls()).toBe(1);
  });
});
