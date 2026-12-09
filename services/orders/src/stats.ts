/**
 * Public numbers for the stats page (GET /stats).
 *
 * Cash-out numbers come from the chain, the same records anyone can read on the block explorer. Top-up numbers
 * (naira added) are running totals kept as top-ups settle (see topupStats.ts). No customer, bank or order detail
 * is shown, and wallets are shortened. The indexer's log list is read at most once
 * every 10 minutes (edge cache). The last good answer is kept in one KV value, written only when the numbers
 * change, so an indexer hiccup serves the previous numbers instead of an error.
 */

import { countActivePartners } from './partnerActive';
import { explorerUrl } from './explorer';
import { summarisePeople, type PeopleSummary } from './people';
import { excludedWallets, readTopUpTotals, summariseTopUps, type TopUpSummary } from './topupStats';
import { listClaimWallets, readClaimTotals, summariseClaims } from './claimRecord';
import { listTopUpWallets, summariseUsage, type UsageSummary } from './usage';

export interface StatsEnv {
  ORDER_STORE: KVNamespace;
  BLOCKSCOUT_URL?: string;
  BLOCKSCOUT_API_KEY?: string;
  ROUTER_ADDRESS?: string;
  ROUTER_V2_ADDRESS?: string;
  ROUTER_V2_DEPLOY_BLOCK?: string;
  CELO_RPC_URL?: string;
  /** Comma list of the team's own wallets (testing). Their cash outs are left out and counted separately. */
  STATS_EXCLUDE_WALLETS?: string;
}

/** The retired original router: its past cash outs (8, the last on 8 Nov 2026) still count in the totals. It is never shown or linked. */
export const V1_ROUTER = '0xa4338586d4b2f0e1641c54b8cf0d53cd06b5c407';
export const V1_DEPLOY_BLOCK = 81917173;
export const V1_TOPIC = '0xfd08ba0cf09cbb75e5d99933b03678a9b307c9a4839063749004850da25931dc';
export const V2_TOPIC = '0xf76a7b57d20e27c73ccada71d551173e9a82e46372f8dedf840cb08ad5ea60d7';
const USDT = '0x48065fbbe25f71c9282ddf5e1cd6d6a887483d5e';

const CACHE_SECONDS = 600;
/** One explorer call may take this long; the whole build this long, before the last good copy is shown instead */
const EXPLORER_TIMEOUT_MS = 15_000;
const BUILD_TIMEOUT_MS = 20_000;
const SNAPSHOT_KEY = 'stats:snapshot';
const PAGE_SIZE = 1000;
const MAX_PAGES = 5;
const DAYS_SHOWN = 90;
const RECENT_SHOWN = 10;
const WEEKS_SHOWN = 12;

interface ExplorerLog {
  transactionHash: string;
  data: string;
  timeStamp: string;
  topics: string[];
}

export interface CashOutRow {
  tx: string;
  wallet: string;
  /** Unix seconds */
  time: number;
  /** G$ cashed out */
  g: number;
  /** Dollars the cash out produced */
  usd: number;
  router: 'v1' | 'v2';
}

export interface Stats {
  updatedAt: string;
  /** Different wallets that used GoodCash and how many verified people are behind them (counts only) */
  people?: PeopleSummary | null;
  /** Wallets across top-ups and cash outs: in total, came back, used both, new per week (counts only) */
  usage?: UsageSummary;
  /** The team's own test cash outs, left out of every number below and shown openly instead */
  excluded: { cashOuts: number; gDollars: number };
  totals: { cashOuts: number; wallets: number; repeatWallets: number; gDollars: number; dollars: number; firstAt: string | null; lastAt: string | null };
  last7Days: { cashOuts: number; wallets: number; gDollars: number; dollars: number };
  routers: Array<{ name: string; address: string; cashOuts: number; gDollars: number }>;
  daily: Array<{ date: string; cashOuts: number; gDollars: number; dollars: number }>;
  /** Last 12 weeks, each starting on a Monday (UTC) */
  weekly: Array<{ date: string; cashOuts: number; gDollars: number; dollars: number }>;
  /** Naira top-ups (running totals kept as top-ups settle) */
  topUps?: TopUpSummary;
  /** Partners with at least one real (live) paid cash out or delivered top-up. Counts only: no names. */
  partners?: { active: number } | null;
  recent: Array<{ wallet: string; time: string; gDollars: number; dollars: number; tx: string }>;
}

function words(data: string): bigint[] {
  const hex = data.startsWith('0x') ? data.slice(2) : data;
  const out: bigint[] = [];
  for (let i = 0; i + 64 <= hex.length; i += 64) out.push(BigInt(`0x${hex.slice(i, i + 64)}`));
  return out;
}

/** Whole units of an 18-decimal or 6-decimal amount, as a plain number (fine for display). */
function units(value: bigint, decimals: number): number {
  const base = 10n ** BigInt(decimals);
  return Number(value / base) + Number(value % base) / Number(base);
}

function topicAddress(topic: string | undefined): string {
  return topic && topic.length >= 42 ? `0x${topic.slice(-40)}`.toLowerCase() : '';
}

export function decodeCashOut(log: ExplorerLog, router: 'v1' | 'v2'): CashOutRow | null {
  const w = words(log.data);
  const time = Number(BigInt(log.timeStamp || '0x0'));
  const wallet = topicAddress(log.topics?.[1]);
  if (!wallet || !time) return null;
  if (router === 'v1') {
    // data: amountIn, amountOut, route, ref · topics: user, recipient, tokenOut
    if (w.length < 2) return null;
    const tokenOut = topicAddress(log.topics?.[3]);
    return { tx: log.transactionHash, wallet, time, g: units(w[0], 18), usd: units(w[1], tokenOut === USDT ? 6 : 18), router };
  }
  // data: gIn, usdtOut, usdtPaid, usdtReturned, route, ref · topics: user, payTo
  if (w.length < 3) return null;
  return { tx: log.transactionHash, wallet, time, g: units(w[0], 18), usd: units(w[2], 6), router };
}

// --- Cash-out records kept in storage, topped up from Celo's node ------------------------------------------------

export const SCAN_KEY = 'stats:logscan';
const SCAN_WINDOW = 5000; // the public node answers at most 5,000 blocks per request
const SCAN_MAX_WINDOWS = 12; // about 16 hours of blocks per build; more catches up on the next builds
const SCAN_HEAD_LAG = 3; // the node's servers can be a few blocks apart

export interface ScanState {
  /** Last block already read */
  block: number;
  v1: ExplorerLog[];
  v2: ExplorerLog[];
}

export async function readScan(store: Pick<KVNamespace, 'get'>): Promise<ScanState | null> {
  try {
    const raw = await store.get(SCAN_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as ScanState;
    return Number.isFinite(s.block) && Array.isArray(s.v1) && Array.isArray(s.v2) ? s : null;
  } catch {
    return null;
  }
}

async function rpc(env: StatsEnv, method: string, params: unknown[]): Promise<unknown> {
  const res = await fetch(env.CELO_RPC_URL || 'https://forno.celo.org', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => null)) as { result?: unknown; error?: unknown } | null;
  if (!res.ok || !body || body.error || body.result === undefined) throw new Error(`rpc ${method} failed`);
  return body.result;
}

/** Reads the router's new cash-out records since the saved block (V1 is retired, so it has no new ones). */
export async function scanNewLogs(env: StatsEnv, state: ScanState, v2: string): Promise<ScanState> {
  const latest = parseInt(String(await rpc(env, 'eth_blockNumber', [])), 16) - SCAN_HEAD_LAG;
  const seen = new Set(state.v2.map((l) => l.transactionHash.toLowerCase()));
  const added: ExplorerLog[] = [];
  const times = new Map<string, string>();
  let from = state.block + 1;
  for (let w = 0; w < SCAN_MAX_WINDOWS && from <= latest; w++) {
    const to = Math.min(from + SCAN_WINDOW - 1, latest);
    const logs = (await rpc(env, 'eth_getLogs', [{ fromBlock: `0x${from.toString(16)}`, toBlock: `0x${to.toString(16)}`, address: v2, topics: [V2_TOPIC] }])) as Array<{ transactionHash: string; data: string; topics: string[]; blockNumber: string }>;
    for (const l of logs) {
      if (seen.has(l.transactionHash.toLowerCase())) continue;
      let ts = times.get(l.blockNumber);
      if (!ts) {
        const block = (await rpc(env, 'eth_getBlockByNumber', [l.blockNumber, false])) as { timestamp?: string } | null;
        ts = block?.timestamp ?? '0x0';
        times.set(l.blockNumber, ts);
      }
      seen.add(l.transactionHash.toLowerCase());
      added.push({ transactionHash: l.transactionHash, data: l.data, topics: l.topics, timeStamp: ts });
    }
    from = to + 1;
  }
  return { block: from - 1, v1: state.v1, v2: [...state.v2, ...added] };
}

async function fetchLogs(env: StatsEnv, address: string, topic0: string, fromBlock: number): Promise<ExplorerLog[]> {
  const all: ExplorerLog[] = [];
  let from = fromBlock;
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await fetch(
      explorerUrl(env, `/api?module=logs&action=getLogs&fromBlock=${from}&toBlock=latest&address=${address}&topic0=${topic0}`),
      { signal: AbortSignal.timeout(EXPLORER_TIMEOUT_MS) },
    );
    if (!res.ok) throw new Error(`explorer ${res.status}`);
    const body = (await res.json()) as { result?: Array<ExplorerLog & { blockNumber: string }>; message?: string };
    if (!Array.isArray(body.result)) {
      if (body.message && /no logs/i.test(body.message)) break;
      throw new Error(`explorer: ${body.message ?? 'bad answer'}`);
    }
    all.push(...body.result);
    if (body.result.length < PAGE_SIZE) break;
    from = parseInt(body.result[body.result.length - 1].blockNumber, 16) + 1;
  }
  return all;
}

const day = (sec: number) => new Date(sec * 1000).toISOString().slice(0, 10);
const round = (n: number, places = 2) => Math.round(n * 10 ** places) / 10 ** places;
const shorten = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export function summarise(allRows: CashOutRow[], now: Date, v2Address: string | null, exclude: Set<string> = new Set()): Stats {
  const rows = allRows.filter((r) => !exclude.has(r.wallet));
  const own = allRows.filter((r) => exclude.has(r.wallet));
  const sorted = [...rows].sort((a, b) => a.time - b.time);
  const sum = (list: CashOutRow[]) => ({
    cashOuts: list.length,
    wallets: new Set(list.map((r) => r.wallet)).size,
    gDollars: round(list.reduce((s, r) => s + r.g, 0), 0),
    dollars: round(list.reduce((s, r) => s + r.usd, 0)),
  });
  const weekAgo = now.getTime() / 1000 - 7 * 86400;

  const byDay = new Map<string, { cashOuts: number; gDollars: number; dollars: number }>();
  for (const r of sorted) {
    const d = byDay.get(day(r.time)) ?? { cashOuts: 0, gDollars: 0, dollars: 0 };
    d.cashOuts++;
    d.gDollars += r.g;
    d.dollars += r.usd;
    byDay.set(day(r.time), d);
  }
  const daily: Stats['daily'] = [];
  for (let i = DAYS_SHOWN - 1; i >= 0; i--) {
    const date = day(now.getTime() / 1000 - i * 86400);
    const d = byDay.get(date);
    daily.push({ date, cashOuts: d?.cashOuts ?? 0, gDollars: round(d?.gDollars ?? 0, 0), dollars: round(d?.dollars ?? 0) });
  }

  const perWallet = new Map<string, number>();
  for (const r of sorted) perWallet.set(r.wallet, (perWallet.get(r.wallet) ?? 0) + 1);
  const repeatWallets = [...perWallet.values()].filter((n) => n >= 2).length;

  // Weeks start on Monday (UTC)
  const weekStart = (sec: number) => {
    const d = new Date(Math.floor(sec / 86400) * 86400 * 1000);
    return day(d.getTime() / 1000 - ((d.getUTCDay() + 6) % 7) * 86400);
  };
  const byWeek = new Map<string, { cashOuts: number; gDollars: number; dollars: number }>();
  for (const r of sorted) {
    const w = byWeek.get(weekStart(r.time)) ?? { cashOuts: 0, gDollars: 0, dollars: 0 };
    w.cashOuts++;
    w.gDollars += r.g;
    w.dollars += r.usd;
    byWeek.set(weekStart(r.time), w);
  }
  const thisWeek = weekStart(now.getTime() / 1000);
  const weekly: Stats['weekly'] = [];
  for (let i = WEEKS_SHOWN - 1; i >= 0; i--) {
    const date = day(new Date(`${thisWeek}T00:00:00Z`).getTime() / 1000 - i * 7 * 86400);
    const w = byWeek.get(date);
    weekly.push({ date, cashOuts: w?.cashOuts ?? 0, gDollars: round(w?.gDollars ?? 0, 0), dollars: round(w?.dollars ?? 0) });
  }

  const v2 = sorted.filter((r) => r.router === 'v2');
  return {
    updatedAt: now.toISOString(),
    excluded: { cashOuts: own.length, gDollars: round(own.reduce((t, r) => t + r.g, 0), 0) },
    totals: {
      ...sum(sorted),
      repeatWallets,
      firstAt: sorted.length ? new Date(sorted[0].time * 1000).toISOString() : null,
      lastAt: sorted.length ? new Date(sorted[sorted.length - 1].time * 1000).toISOString() : null,
    },
    last7Days: sum(sorted.filter((r) => r.time >= weekAgo)),
    routers: [
      ...(v2Address ? [{ name: 'One-tap contract', address: v2Address, cashOuts: v2.length, gDollars: round(sum(v2).gDollars, 0) }] : []),
    ],
    daily,
    weekly,
    recent: sorted
      .slice(-RECENT_SHOWN)
      .reverse()
      .map((r) => ({ wallet: shorten(r.wallet), time: new Date(r.time * 1000).toISOString(), gDollars: round(r.g, 0), dollars: round(r.usd), tx: r.tx })),
  };
}

export async function buildStats(env: StatsEnv, now = new Date()): Promise<Stats> {
  const v1 = (env.ROUTER_ADDRESS || V1_ROUTER).toLowerCase();
  const v2 = env.ROUTER_V2_ADDRESS && /^0x[0-9a-fA-F]{40}$/.test(env.ROUTER_V2_ADDRESS) ? env.ROUTER_V2_ADDRESS.toLowerCase() : null;
  const v2Block = Number(env.ROUTER_V2_DEPLOY_BLOCK) > 0 ? Number(env.ROUTER_V2_DEPLOY_BLOCK) : V1_DEPLOY_BLOCK;

  // Cash-out records are kept in storage and topped up from Celo's own node, block by block. The block explorer is
  // only asked when nothing is stored yet (it hung for a day from Cloudflare on 5 and 6 Dec 2026).
  const saved = v2 ? await readScan(env.ORDER_STORE) : null;
  let logs1: ExplorerLog[];
  let logs2: ExplorerLog[];
  if (saved && v2) {
    const next = await scanNewLogs(env, saved, v2);
    if (next.block > saved.block) await env.ORDER_STORE.put(SCAN_KEY, JSON.stringify(next)).catch(() => undefined);
    logs1 = next.v1;
    logs2 = next.v2;
  } else {
    [logs1, logs2] = await Promise.all([
      fetchLogs(env, v1, V1_TOPIC, V1_DEPLOY_BLOCK),
      v2 ? fetchLogs(env, v2, V2_TOPIC, v2Block) : Promise.resolve([] as ExplorerLog[]),
    ]);
  }
  const rows = [
    ...logs1.map((l) => decodeCashOut(l, 'v1')),
    ...logs2.map((l) => decodeCashOut(l, 'v2')),
  ].filter((r): r is CashOutRow => r !== null);
  const exclude = excludedWallets(env.STATS_EXCLUDE_WALLETS);
  const stats = summarise(rows, now, v2, exclude);
  // Everyone who has used GoodCash: wallets with a cash out, and wallets with a counted top-up
  const topUpWallets = await listTopUpWallets(env.ORDER_STORE).catch(() => []);
  const usage = summariseUsage(rows, topUpWallets, now, exclude);
  const moneyUsers = [...rows.map((r) => r.wallet), ...topUpWallets.map((t) => t.wallet)].filter((w) => !exclude.has(w.toLowerCase()));
  // People also counts everyone who claimed their free G$ in GoodCash (from 30 Nov 2026), not only those who moved money
  const claimWallets = await listClaimWallets(env.ORDER_STORE).catch(() => [] as string[]);
  const users = [...moneyUsers, ...claimWallets.filter((w) => !exclude.has(w))];
  return { ...stats, usage, people: await summarisePeople(env, users, moneyUsers) };
}

/** GET /stats */
export async function handleStats(env: StatsEnv): Promise<Response> {
  const edge = typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined;
  // The 10-minute window is part of the key, so a copy can never be served past its window even if the cache
  // keeps it longer than asked (on 5 and 6 Dec 2026 one copy was served for over 20 hours)
  const cacheKey = new Request(`https://cache.goodcash.invalid/public-stats/${Math.floor(Date.now() / (CACHE_SECONDS * 1000))}`);
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${CACHE_SECONDS}`, 'Access-Control-Allow-Origin': '*' };

  const hit = await edge?.match(cacheKey);
  if (hit) return new Response(hit.body, { status: 200, headers });

  let stats: Stats | null = null;
  try {
    // Never leave the page waiting: past the limit, the last good copy is shown (and this build is dropped)
    stats = await Promise.race([
      buildStats(env),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('stats build took too long')), BUILD_TIMEOUT_MS)),
    ]);
    const saved = await env.ORDER_STORE.get(SNAPSHOT_KEY).catch(() => null);
    const previous = saved ? (JSON.parse(saved) as Stats) : null;
    if (!previous || previous.totals.cashOuts !== stats.totals.cashOuts || previous.totals.gDollars !== stats.totals.gDollars) {
      await env.ORDER_STORE.put(SNAPSHOT_KEY, JSON.stringify(stats)).catch(() => undefined);
    }
  } catch (e) {
    console.error('[stats] explorer read failed:', e);
    const saved = await env.ORDER_STORE.get(SNAPSHOT_KEY).catch(() => null);
    if (saved) stats = JSON.parse(saved) as Stats;
  }
  if (!stats) return new Response(JSON.stringify({ error: 'Numbers are not available right now. Please try again shortly.' }), { status: 503, headers: { 'Content-Type': 'application/json' } });

  const topUps = summariseTopUps(await readTopUpTotals(env.ORDER_STORE).catch(() => ({ topUps: 0, wallets: 0, naira: 0, firstAt: null, weeks: {} })));
  const partners = await countActivePartners(env.ORDER_STORE).then((active) => ({ active })).catch(() => null);
  const claims = summariseClaims(await readClaimTotals(env.ORDER_STORE).catch(() => ({ claims: 0, wallets: 0, g: 0, firstAt: null, weeks: {} })));
  const response = new Response(JSON.stringify({ ...stats, topUps, partners, claims }), { status: 200, headers });
  await edge?.put(cacheKey, response.clone());
  return response;
}
