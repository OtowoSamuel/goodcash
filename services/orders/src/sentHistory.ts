/**
 * "Sent to another wallet" rows in History, the same on every device (founder, 16 Dec 2026).
 *
 * A send is a plain G$ transfer, so nothing on our side saw it: the app used to keep it on the phone that sent it.
 * Now the app reports the transaction hash, and we keep it only after reading the transaction on Celo ourselves:
 * it must have succeeded, be sent by that wallet, and move G$ from that wallet to another one. The amount and the
 * recipient come from the chain, never from the request, so nobody can add a made-up row to someone's History.
 */

export const G_DOLLAR = '0x62b8b11039fcfe5ab0c56e502b1c372a3d2a9c7a';
const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
/** Kept as long as other History records. */
const KEEP_SECONDS = 400 * 24 * 3600;
/** Newest sends returned with a wallet's History. */
export const MAX_SENDS = 50;

export interface SentRow {
  txHash: string;
  to: string;
  /** G$, as a decimal string. */
  amountG: string;
  /** Unix seconds (the block's time). */
  at: number;
}

interface Log { address: string; topics: string[]; data: string }
interface Receipt { status?: string; from?: string; blockNumber?: string; logs?: Log[] }

export interface SentDeps {
  rpc: (method: string, params: unknown[]) => Promise<unknown>;
  store: {
    get: (key: string) => Promise<string | null>;
    put: (key: string, value: string, opts?: { expirationTtl?: number }) => Promise<void>;
    list: (opts: { prefix: string; limit?: number; cursor?: string }) => Promise<{ keys: Array<{ name: string }>; list_complete?: boolean; cursor?: string }>;
  };
}

const isAddr = (s: unknown): s is string => typeof s === 'string' && /^0x[0-9a-fA-F]{40}$/.test(s);
const isHash = (s: unknown): s is string => typeof s === 'string' && /^0x[0-9a-fA-F]{64}$/.test(s);
const topicAddr = (t: string | undefined) => (t && t.length >= 42 ? `0x${t.slice(-40)}`.toLowerCase() : '');

/** Divide atomic units (18 decimals) into a G$ decimal string without losing precision. */
function toG(atomic: bigint): string {
  const whole = atomic / 10n ** 18n;
  const frac = (atomic % 10n ** 18n).toString().padStart(18, '0').replace(/0+$/, '').slice(0, 6);
  return frac ? `${whole}.${frac}` : whole.toString();
}

export type RecordResult =
  | { ok: true; row: SentRow }
  | { ok: false; status: number; error: string };

/** Check the transaction on Celo and keep it as a send of this wallet. Safe to call again for the same hash. */
export async function recordSend(walletIn: unknown, txHashIn: unknown, deps: SentDeps): Promise<RecordResult> {
  if (!isAddr(walletIn)) return { ok: false, status: 400, error: 'Invalid wallet address' };
  if (!isHash(txHashIn)) return { ok: false, status: 400, error: 'Invalid transaction' };
  const wallet = walletIn.toLowerCase();
  const txHash = txHashIn.toLowerCase();
  const key = `sent:${wallet}:${txHash}`;

  const already = await deps.store.get(key);
  if (already) {
    try { return { ok: true, row: JSON.parse(already) as SentRow }; } catch { /* rewrite it below */ }
  }

  let receipt: Receipt | null;
  try {
    receipt = (await deps.rpc('eth_getTransactionReceipt', [txHash])) as Receipt | null;
  } catch {
    return { ok: false, status: 503, error: 'Could not read the transaction right now' };
  }
  // Not mined yet: the app tries again later
  if (!receipt) return { ok: false, status: 404, error: 'Transaction not found yet' };
  if (receipt.status !== '0x1') return { ok: false, status: 422, error: 'Transaction failed' };
  if ((receipt.from ?? '').toLowerCase() !== wallet) return { ok: false, status: 422, error: 'Not sent by this wallet' };

  const transfers = (receipt.logs ?? []).filter(
    (l) => l.address.toLowerCase() === G_DOLLAR && l.topics?.[0]?.toLowerCase() === TRANSFER_TOPIC && topicAddr(l.topics[1]) === wallet && topicAddr(l.topics[2]) !== wallet,
  );
  // A send is exactly one G$ transfer out of the wallet (a cash out has its own History row)
  if (transfers.length !== 1) return { ok: false, status: 422, error: 'Not a G$ send' };
  const t = transfers[0];
  let amount: bigint;
  try { amount = BigInt(t.data); } catch { return { ok: false, status: 422, error: 'Not a G$ send' }; }
  if (amount <= 0n) return { ok: false, status: 422, error: 'Not a G$ send' };

  let at = Math.floor(Date.now() / 1000);
  try {
    const block = (await deps.rpc('eth_getBlockByNumber', [receipt.blockNumber, false])) as { timestamp?: string } | null;
    if (block?.timestamp) at = parseInt(block.timestamp, 16);
  } catch { /* keep now: only the time shown in History */ }

  const row: SentRow = { txHash, to: topicAddr(t.topics[2]), amountG: toG(amount), at };
  await deps.store.put(key, JSON.stringify(row), { expirationTtl: KEEP_SECONDS });
  return { ok: true, row };
}

/** The wallet's kept sends, newest first. */
export async function listSends(walletIn: string, deps: SentDeps): Promise<SentRow[]> {
  if (!isAddr(walletIn)) return [];
  const prefix = `sent:${walletIn.toLowerCase()}:`;
  const names: string[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 3; page++) {
    const res = await deps.store.list({ prefix, limit: 100, ...(cursor ? { cursor } : {}) });
    names.push(...res.keys.map((k) => k.name));
    if (res.list_complete !== false || !res.cursor) break;
    cursor = res.cursor;
  }
  const rows: SentRow[] = [];
  for (const name of names) {
    const raw = await deps.store.get(name);
    if (!raw) continue;
    try { rows.push(JSON.parse(raw) as SentRow); } catch { /* skip */ }
  }
  return rows.sort((a, b) => b.at - a.at).slice(0, MAX_SENDS);
}
