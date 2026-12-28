import { isPaidOutStatus } from './useOffRamp';
import { rememberSentName, sentName } from './sentNames';
import type { SwapHistoryItem } from '../components/HistoryCard';
import { MIN_NET_USDT_REQUIRED } from './rate';

/** One swap as reported by our service for a wallet. */
export interface ServerSwap {
  txHash: string;
  amountG: number;
  usdtReceived: number;
  at: number; // unix seconds
  orderId?: string;
  status?: string;
  naira?: number;
  /** Sent to the bank again after a refund: the newest payout made from it */
  resent?: { orderId: string; status?: string };
}

/**
 * Swaps the owner asked us to remove from History for good (a payment that was sent to a wrong address
 * during testing and can never be paid out). They are hidden everywhere and never offered for finishing.
 */
export const HIDDEN_SWAPS = new Set(['0x750c4c01399d1e5ab5614bdbbfb8a119496dcba5f47a7e86f2a5793038e614e5']);
export const isHiddenSwap = (txHash: string) => HIDDEN_SWAPS.has(txHash.toLowerCase());

const isPaid = (status?: string) => isPaidOutStatus(status);

/** One naira-in order as reported by our service (naira paid for G$ or CELO). */
export interface ServerOnramp {
  orderId: string;
  naira: number;
  asset: 'g' | 'celo';
  at: number; // unix seconds
  stage?: string;
  arrived?: boolean;
  out?: number;
  usd?: number;
  txHash?: string;
  /** `out`, `usd` and `txHash` are the real delivery (read from the transfer), not the quote */
  actual?: boolean;
}

/**
 * Fold a wallet's swaps (from our service) into the history saved on this device, so the same wallet shows
 * the same History everywhere. One row per swap; a paid row never goes back to unpaid.
 */
/** A G$ send to another wallet, as our service read it from Celo. */
export interface ServerSend {
  txHash: string;
  to: string;
  amountG: number;
  /** Unix seconds */
  at: number;
  /** The @name of the wallet it went to, when it has one (the server adds it) */
  toName?: string;
}

export function mergeServerHistory(
  local: SwapHistoryItem[],
  server: ServerSwap[],
  onramps: ServerOnramp[] = [],
  sends: ServerSend[] = []
): SwapHistoryItem[] {
  local = local.filter((h) => !isHiddenSwap(h.txHash));
  server = server.filter((sw) => !isHiddenSwap(sw.txHash));
  const byHash = new Map(local.map((h) => [h.txHash.toLowerCase(), h] as const));
  const next = [...local];

  for (const sw of server) {
    const key = sw.txHash.toLowerCase();
    const existing = byHash.get(key);
    // A refunded payout that was sent again and paid counts as paid
    const paid = isPaid(sw.status) || (sw.status === 'refunded' && isPaid(sw.resent?.status));
    const payoutRefunded = sw.status === 'refunded' && !paid;

    if (!existing) {
      // A swap too small to ever pay out, with no order, is not a cash out the customer can act on
      if (!sw.orderId && sw.usdtReceived < MIN_NET_USDT_REQUIRED) continue;
      const row: SwapHistoryItem = {
        id: `tx-${key.slice(2, 14)}`,
        txHash: sw.txHash,
        timestamp: sw.at * 1000,
        amountInG: sw.amountG,
        amountOutUsdt: sw.usdtReceived,
        route: 'GoodCash router',
        ...(sw.orderId ? { orderId: sw.orderId } : {}),
        ...(sw.naira ? { nairaAmount: sw.naira } : {}),
        ...(payoutRefunded ? { payoutRefunded: true } : {}),
        steps: paid
          ? { swapped: 'completed', sentToPartner: 'completed', paidInNaira: 'completed' }
          : sw.orderId
          ? { swapped: 'completed', sentToPartner: 'pending', paidInNaira: 'pending' }
          : { swapped: 'completed', sentToPartner: 'unknown', paidInNaira: 'unknown' },
      };
      next.push(row);
      byHash.set(key, row);
      continue;
    }

    const i = next.findIndex((h) => h === existing);
    const alreadyPaid = existing.steps?.paidInNaira === 'completed';
    next[i] = {
      ...existing,
      amountInG: existing.amountInG || sw.amountG,
      orderId: sw.orderId ?? existing.orderId,
      nairaAmount: existing.nairaAmount ?? sw.naira,
      // No status this time (the service limits live checks): keep what we knew
      payoutRefunded: sw.status ? payoutRefunded : existing.payoutRefunded,
      steps:
        paid && !alreadyPaid
          ? { swapped: 'completed', sentToPartner: 'completed', paidInNaira: 'completed' }
          : existing.steps,
    };
  }

  for (const on of onramps) {
    const id = `in-${on.orderId}`;
    const existing = next.find((h) => h.id === id);
    const stage = on.arrived ? 'done' : normalizeOnrampStage(on.stage);
    const label = on.asset === 'celo' ? 'CELO' : 'G$';

    if (!existing) {
      next.push({
        id,
        txHash: on.txHash ?? '',
        timestamp: on.at * 1000,
        amountInG: 0,
        amountOutUsdt: on.usd ?? 0,
        route: `Naira → ${label}`,
        orderId: on.orderId,
        kind: 'onramp',
        asset: on.asset,
        nairaIn: on.naira,
        ...(on.out ? { assetOut: on.out } : {}),
        onrampStage: stage,
        arrived: on.arrived === true,
      });
      continue;
    }

    const i = next.findIndex((h) => h === existing);
    next[i] = {
      ...existing,
      ...(on.txHash && (!existing.txHash || on.actual) ? { txHash: on.txHash } : {}),
      // The real delivery beats the amount the app quoted when the order began
      ...(on.actual && on.usd ? { amountOutUsdt: on.usd } : {}),
      ...(on.usd && !existing.amountOutUsdt ? { amountOutUsdt: on.usd } : {}),
      nairaIn: existing.nairaIn ?? on.naira,
      assetOut: on.actual && on.out ? on.out : existing.assetOut ?? on.out,
      onrampStage: mergeOnrampStage(existing.onrampStage, stage),
      arrived: existing.arrived === true || on.arrived === true,
    };
  }

  // Sends made on another device (a send made here is already in the list, with the same hash)
  for (const sd of sends) {
    // The server says who has this wallet: History shows "@name" with no lookup of its own
    if (typeof sd.toName === 'string' && sd.toName && sentName(sd.to) !== sd.toName) rememberSentName(sd.to, sd.toName);
    const key = sd.txHash.toLowerCase();
    if (next.some((h) => h.txHash.toLowerCase() === key)) continue;
    next.push({
      id: `send-${key.slice(2, 14)}`,
      txHash: sd.txHash,
      timestamp: sd.at * 1000,
      amountInG: sd.amountG,
      amountOutUsdt: 0,
      route: 'Sent to another wallet',
      kind: 'send',
      sentTo: sd.to,
    });
  }

  return next.sort((a, b) => b.timestamp - a.timestamp);
}

const ONRAMP_STAGE_RANK: Record<string, number> = {
  waiting: 0,
  review: 1,
  received: 2,
  done: 3,
  expired: 3,
  refund: 3,
};

export function normalizeOnrampStage(stage?: string): 'waiting' | 'received' | 'done' | 'expired' | 'refund' | 'review' {
  return (['waiting', 'received', 'done', 'expired', 'refund', 'review'] as const).includes(stage as never)
    ? (stage as 'waiting' | 'received' | 'done' | 'expired' | 'refund' | 'review')
    : 'waiting';
}

/** A finished order never moves back to waiting; an old app copy cannot undo what the service knows. */
function mergeOnrampStage(
  old: SwapHistoryItem['onrampStage'],
  next: NonNullable<SwapHistoryItem['onrampStage']>
): NonNullable<SwapHistoryItem['onrampStage']> {
  if (!old) return next;
  const oldRank = ONRAMP_STAGE_RANK[old] ?? 0;
  const nextRank = ONRAMP_STAGE_RANK[next] ?? 0;
  if ((next === 'received' || next === 'review') && (old === 'done' || old === 'expired' || old === 'refund')) return old;
  return nextRank >= oldRank ? next : old;
}
