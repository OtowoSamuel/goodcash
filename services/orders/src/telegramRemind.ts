// GoodCash Support bot: private reminders (/remind 0x… and /stop).
//
// Someone who starts the bot in a private chat links a wallet. Once a day (09:00 Lagos) the bot messages them:
//  - once, when that wallet's G$ reaches the cash out minimum: "You can cash out now";
//  - otherwise, when their free G$ for the day is ready and not claimed yet: a short nudge to claim.
// Messages never say a balance or an amount. Telegram only lets a bot message people who started it, and /stop ends
// everything. Each reminder is one storage key whose small record sits in the key's metadata, so one list call reads
// them all.

import { encodeFunctionData, parseAbi } from 'viem';
import { G_TOKEN, GOODDOLLAR_UBI } from './referral';

export const REMIND_PREFIX = 'tg:remind:';
/** A little above the cash out minimum (5,060 G$ on 9 Dec 2026), so "you can cash out" is never early */
export const DEFAULT_REMIND_MIN_G = 5100;
const REMIND_HOUR_LAGOS = 9;
const WEI = 10n ** 18n;

export interface RemindMeta {
  /** The wallet they linked */
  w: string;
  /** Lagos date of the last claim nudge */
  n?: string;
  /** 1 once "you can cash out" was sent */
  m?: 1;
}

export interface ChainState { g: bigint; claimReady: boolean }

export interface RemindDeps {
  /** G$ balance and whether today's free G$ is ready, per wallet. Null when the chain cannot be read */
  chain: (wallets: string[]) => Promise<Map<string, ChainState> | null>;
  send: (chatId: number, text: string) => Promise<'ok' | 'blocked' | 'error'>;
  now?: () => number;
}

const SITE = 'goodcash.xyz';
const CAMPAIGN_END = Date.parse('2026-12-15T22:59:59Z');

export const REMIND_TEXT = {
  how: `Send /remind followed by your wallet address, like this:
/remind 0x1234abcd…

I will message you here when your G$ is enough to cash out, and remind you each morning to claim your free G$. Send /stop any time to stop.`,
  groupHow: 'Reminders come in a private chat, so nobody else sees them. Tap here to start: https://t.me/GoodCashSupportBot?start=remind',
  ok: `Done ✅ I will message you here when you can cash out, and remind you each morning to claim your free G$.

Send /stop any time to stop.`,
  okReady: `Done ✅ Good news: your G$ is already enough to cash out to your bank. Open ${SITE} and tap Cash out.

I will also remind you each morning to claim your free G$. Send /stop any time to stop.`,
  stop: 'Reminders stopped. Send /remind with your wallet any time to start again.',
  badWallet: 'That does not look like a wallet address. It starts with 0x and has 42 characters. Send /remind followed by your address.',
  nudge: `Good morning ☀️ Your free G$ for today is ready. Open ${SITE} and tap Claim.`,
  canCashOut: (now: number) =>
    `🎉 Your G$ is now enough to cash out to your bank. Open ${SITE} and tap Cash out.${now <= CAMPAIGN_END ? '\n\nFirst cash out with GoodCash before 15 December? You get ₦300 extra in G$.' : ''}`,
};

export const isWallet = (v: string) => /^0x[0-9a-fA-F]{40}$/.test(v);

export async function saveReminder(store: KVNamespace, chatId: number, wallet: string): Promise<void> {
  const meta: RemindMeta = { w: wallet.toLowerCase() };
  await store.put(`${REMIND_PREFIX}${chatId}`, '1', { metadata: meta });
}

export async function stopReminder(store: KVNamespace, chatId: number): Promise<void> {
  await store.delete(`${REMIND_PREFIX}${chatId}`);
}

function lagosDate(now: number): { date: string; hour: number } {
  const d = new Date(now + 3600_000);
  return { date: d.toISOString().slice(0, 10), hour: d.getUTCHours() };
}

export interface RemindRun { checked: number; cashOut: number; nudged: number; removed: number }

/** Once a day from 09:00 Lagos: one message at most per person. */
export async function runReminders(store: KVNamespace, deps: RemindDeps, minG = DEFAULT_REMIND_MIN_G): Promise<RemindRun> {
  const out: RemindRun = { checked: 0, cashOut: 0, nudged: 0, removed: 0 };
  const now = (deps.now ?? Date.now)();
  const { date, hour } = lagosDate(now);
  if (hour < REMIND_HOUR_LAGOS) return out;
  const runKey = `tg:remindrun:${date}`;
  if (await store.get(runKey)) return out;

  const rows: Array<{ chatId: number; meta: RemindMeta }> = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20; page++) {
    const res = (await store.list({ prefix: REMIND_PREFIX, cursor, limit: 1000 })) as { keys: Array<{ name: string; metadata?: unknown }>; list_complete?: boolean; cursor?: string };
    for (const k of res.keys) {
      const meta = k.metadata as RemindMeta | undefined;
      const chatId = Number(k.name.slice(REMIND_PREFIX.length));
      if (meta && isWallet(meta.w) && Number.isFinite(chatId)) rows.push({ chatId, meta });
    }
    if (res.list_complete !== false || !res.cursor) break;
    cursor = res.cursor;
  }
  // Mark the day first, so a slow run is never repeated by the next schedule
  await store.put(runKey, '1', { expirationTtl: 3 * 86400 });
  if (rows.length === 0) return out;

  const state = await deps.chain([...new Set(rows.map((r) => r.meta.w))]);
  if (!state) return out;
  const min = BigInt(Math.round(minG)) * WEI;
  for (const { chatId, meta } of rows) {
    out.checked++;
    const s = state.get(meta.w);
    if (!s) continue;
    let text: string | null = null;
    const next: RemindMeta = { ...meta };
    if (s.g >= min && !meta.m) {
      text = REMIND_TEXT.canCashOut(now);
      next.m = 1;
    } else if (s.claimReady && meta.n !== date) {
      text = REMIND_TEXT.nudge;
      next.n = date;
    }
    if (!text) continue;
    const sent = await deps.send(chatId, text);
    if (sent === 'blocked') {
      await stopReminder(store, chatId);
      out.removed++;
      continue;
    }
    if (sent === 'ok') {
      if (next.m && !meta.m) out.cashOut++;
      else out.nudged++;
      await store.put(`${REMIND_PREFIX}${chatId}`, '1', { metadata: next });
    }
  }
  return out;
}

const ABI = parseAbi(['function balanceOf(address) view returns (uint256)', 'function checkEntitlement(address) view returns (uint256)']);

/** Reads G$ balances and today's free G$ from Celo, 50 wallets per request. */
export function liveChain(rpcUrl: string, fetchFn: typeof fetch = fetch): RemindDeps['chain'] {
  return async (wallets) => {
    const out = new Map<string, ChainState>();
    try {
      for (let i = 0; i < wallets.length; i += 50) {
        const chunk = wallets.slice(i, i + 50);
        const calls = chunk.flatMap((w, j) => [
          { jsonrpc: '2.0', id: j * 2, method: 'eth_call', params: [{ to: G_TOKEN, data: encodeFunctionData({ abi: ABI, functionName: 'balanceOf', args: [w as `0x${string}`] }) }, 'latest'] },
          { jsonrpc: '2.0', id: j * 2 + 1, method: 'eth_call', params: [{ to: GOODDOLLAR_UBI, data: encodeFunctionData({ abi: ABI, functionName: 'checkEntitlement', args: [w as `0x${string}`] }) }, 'latest'] },
        ]);
        const res = await fetchFn(rpcUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(calls) });
        const body = (await res.json()) as Array<{ id: number; result?: string }>;
        if (!Array.isArray(body)) return null;
        for (const r of body) {
          const w = chunk[Math.floor(r.id / 2)];
          const v = typeof r.result === 'string' && /^0x[0-9a-fA-F]*$/.test(r.result) ? BigInt(r.result === '0x' ? 0 : r.result) : 0n;
          const cur = out.get(w) ?? { g: 0n, claimReady: false };
          if (r.id % 2 === 0) cur.g = v;
          else cur.claimReady = v > 0n;
          out.set(w, cur);
        }
      }
      return out;
    } catch {
      return null;
    }
  };
}
