/**
 * A running list of every GoodCash cash out, kept per wallet (28 Dec 2026, for "Your 2026 with GoodCash").
 *
 * Reading one wallet's past from the chain takes about 150 requests for a wallet that started in September, because
 * Celo's node answers only 5,000 blocks at a time and only for that wallet. Instead, the schedule reads each router's
 * cash outs once for everybody, from the router's first block, a few hundred windows per run, and adds each one to its
 * wallet's list. After the first pass (about 2 hours of runs) it only reads the new blocks every 10 minutes.
 *
 * A wallet's year is then one KV read plus the last few minutes of chain for that wallet.
 */

export type IndexRow = { transactionHash: string; data: string; timeStamp: string; v2?: boolean; payTo?: string };

export interface IndexTarget {
  router: string;
  topic0: string;
  deployBlock: number;
  v2: boolean;
}

export interface IndexDeps {
  rpc(method: string, params: unknown[]): Promise<unknown>;
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}

interface IndexState {
  /** Per router (lower case): the next block not read yet */
  next: Record<string, number>;
}

type Log = { transactionHash: string; data: string; blockNumber: string; topics: string[] };

export const INDEX_STATE_KEY = 'cidx:state';
export const indexWalletKey = (wallet: string) => `cidx:w:${wallet.toLowerCase()}`;
/** The node answers at most this many blocks per log request */
export const WINDOW = 5000;
/** Stay this many blocks behind the newest one, so every server behind the node's address has them */
const LAG = 10;
/** The index counts as ready while it is at most this far behind (about 4 hours); the rest is read per wallet */
const READY_GAP = 3 * WINDOW;
/** Log requests sent at the same time */
const PARALLEL = 5;

const hex = (n: number) => `0x${n.toString(16)}`;
const addrOf = (topic: string | undefined) => (topic && topic.length >= 42 ? `0x${topic.slice(-40)}`.toLowerCase() : null);

async function readState(deps: IndexDeps): Promise<IndexState> {
  try {
    const raw = await deps.get(INDEX_STATE_KEY);
    const s = raw ? (JSON.parse(raw) as IndexState) : null;
    if (s && typeof s.next === 'object' && s.next) return s;
  } catch {
    // start again: the rows are de-duplicated, so a second pass adds nothing twice
  }
  return { next: {} };
}

/**
 * Celo has made exactly one block a second since it became an L2 (checked on 28 Dec 2026 over every million blocks
 * since the first router went up), so a block's time is the newest block's time minus the blocks between them.
 * That saves one request per cash out.
 */
async function clock(deps: IndexDeps): Promise<{ latest: number; timeOf: (block: number) => string }> {
  const latest = parseInt((await deps.rpc('eth_blockNumber', [])) as string, 16) - LAG;
  const b = (await deps.rpc('eth_getBlockByNumber', [hex(latest), false])) as { timestamp?: string } | null;
  const at = parseInt(b?.timestamp ?? '', 16);
  if (!Number.isFinite(latest) || !Number.isFinite(at)) throw new Error('chain clock unavailable');
  return { latest, timeOf: (block) => hex(at - (latest - block)) };
}

function toRow(l: Log, t: IndexTarget, timeOf: (block: number) => string): IndexRow {
  return {
    transactionHash: l.transactionHash,
    data: l.data,
    timeStamp: timeOf(parseInt(l.blockNumber, 16)),
    ...(t.v2 ? { v2: true, payTo: addrOf(l.topics?.[2]) ?? undefined } : {}),
  };
}

function merge(a: IndexRow[], b: IndexRow[]): IndexRow[] {
  const seen = new Map(a.map((r) => [r.transactionHash.toLowerCase(), r] as const));
  for (const r of b) if (!seen.has(r.transactionHash.toLowerCase())) seen.set(r.transactionHash.toLowerCase(), r);
  return [...seen.values()];
}

async function readWallet(deps: IndexDeps, wallet: string): Promise<IndexRow[]> {
  try {
    const raw = await deps.get(indexWalletKey(wallet));
    const rows = raw ? (JSON.parse(raw) as IndexRow[]) : [];
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

/** One schedule run: read up to `windows` windows of new blocks across the routers and add the cash outs found. */
export async function runCashOutIndex(
  deps: IndexDeps,
  targets: IndexTarget[],
  windows = 240,
): Promise<{ windows: number; found: number; wallets: number; caughtUp: boolean }> {
  const state = await readState(deps);
  const { latest, timeOf } = await clock(deps);
  const byWallet = new Map<string, IndexRow[]>();
  let used = 0;
  let found = 0;

  for (const t of targets) {
    const key = t.router.toLowerCase();
    let from = Math.max(state.next[key] ?? t.deployBlock, t.deployBlock);
    let failed = false;
    while (from <= latest && used < windows && !failed) {
      const batch: Array<[number, number]> = [];
      for (let f = from; f <= latest && batch.length < PARALLEL && used + batch.length < windows; f += WINDOW) {
        batch.push([f, Math.min(f + WINDOW - 1, latest)]);
      }
      const got = await Promise.allSettled(
        batch.map(([f, to]) => deps.rpc('eth_getLogs', [{ fromBlock: hex(f), toBlock: hex(to), address: t.router, topics: [t.topic0] }])),
      );
      // Move forward only over windows that answered, in order, so a failed one is read again next run
      for (let i = 0; i < got.length; i++) {
        const g = got[i];
        if (g.status !== 'fulfilled' || !Array.isArray(g.value)) {
          failed = true;
          break;
        }
        for (const l of g.value as Log[]) {
          const w = addrOf(l.topics?.[1]);
          if (!w) continue;
          byWallet.set(w, [...(byWallet.get(w) ?? []), toRow(l, t, timeOf)]);
          found++;
        }
        from = batch[i][1] + 1;
        used++;
      }
    }
    state.next[key] = from;
  }

  // Wallets first, then where we got to: if a run stops half way, the next one reads those blocks again
  for (const [w, rows] of byWallet) {
    await deps.put(indexWalletKey(w), JSON.stringify(merge(await readWallet(deps, w), rows)));
  }
  await deps.put(INDEX_STATE_KEY, JSON.stringify(state));
  const caughtUp = targets.every((t) => (state.next[t.router.toLowerCase()] ?? 0) > latest);
  return { windows: used, found, wallets: byWallet.size, caughtUp };
}

/**
 * Every cash out of one wallet, or null while the first pass has not reached today (the caller then reads the chain
 * the old way). Adds the blocks the schedule has not read yet, for this wallet only.
 */
export async function indexedCashOuts(deps: IndexDeps, targets: IndexTarget[], wallet: string): Promise<IndexRow[] | null> {
  const state = await readState(deps);
  const { latest, timeOf } = await clock(deps);
  if (targets.some((t) => latest - (state.next[t.router.toLowerCase()] ?? 0) > READY_GAP)) return null;

  let rows = await readWallet(deps, wallet);
  const topic1 = `0x${'0'.repeat(24)}${wallet.toLowerCase().slice(2)}`;
  for (const t of targets) {
    for (let f = state.next[t.router.toLowerCase()]; f <= latest; f += WINDOW) {
      const logs = (await deps.rpc('eth_getLogs', [
        { fromBlock: hex(f), toBlock: hex(Math.min(f + WINDOW - 1, latest)), address: t.router, topics: [t.topic0, topic1] },
      ])) as Log[];
      rows = merge(rows, logs.map((l) => toRow(l, t, timeOf)));
    }
  }
  return rows;
}
