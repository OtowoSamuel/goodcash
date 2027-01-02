import { isPaidOutStatus } from '../lib/useOffRamp';
import { nairaFromUsdt } from '../lib/units';
import React, { useState } from 'react';
import type { Language } from '../lib/i18n';
import { getTranslations } from '../lib/i18n';
import { ORDERS_API_BASE, formatNaira, getCashoutRate } from '../lib/rate';
import { useLivePrice } from '../lib/livePrice';
import { HIDDEN_AMOUNT, useHiddenBalance } from '../lib/hiddenBalance';
import { HistoryDetailModal } from './HistoryDetailModal';
import { sentName, useSentNames } from '../lib/sentNames';

export type OnrampStage = 'waiting' | 'received' | 'done' | 'expired' | 'refund' | 'review';

export interface SwapHistoryItem {
  id: string;
  txHash: string;
  timestamp: number;
  amountInG: number;
  amountOutUsdt: number;
  route: string;
  orderId?: string;
  nairaAmount?: number;
  /** Defaults to a cash out. `onramp` is Naira → G$ / CELO. `send` is G$ sent to another wallet. */
  kind?: 'cashout' | 'onramp' | 'send';
  /** The wallet a send went to. */
  sentTo?: string;
  /** What an onramp bought. */
  asset?: 'g' | 'celo';
  /** Naira paid in an onramp. */
  nairaIn?: number;
  /** G$ or CELO received in an onramp (what the app quoted). */
  assetOut?: number;
  onrampStage?: OnrampStage;
  /** The bought asset actually landed in the wallet. */
  arrived?: boolean;
  steps?: {
    swapped: 'completed' | 'pending' | 'failed' | 'unknown';
    sentToPartner: 'completed' | 'pending' | 'waiting' | 'failed' | 'unknown';
    paidInNaira: 'completed' | 'processing' | 'pending' | 'failed' | 'unknown';
  };
  bankReference?: string;
  /** The bank payout was refunded: the dollars came back to the wallet and can be sent again (ResendModal) */
  payoutRefunded?: boolean;
}

export type HistoryStatus = 'paid' | 'onItsWay' | 'unknown';

/** Status from what we have saved locally (no live lookup). Shared by desktop and mobile History. */
export function getSavedHistoryStatus(item: SwapHistoryItem): HistoryStatus {
  if (item.kind === 'onramp') return item.arrived ? 'paid' : 'onItsWay';
  if (item.kind === 'send') return 'paid';
  if (item.steps?.paidInNaira === 'completed') return 'paid';
  if (item.steps?.paidInNaira === 'processing' || item.steps?.sentToPartner === 'completed' || item.steps?.swapped === 'completed') return 'onItsWay';
  return 'unknown';
}

/** Naira for a history row: the recorded amount, else USDT received at the current rate. */
export function getHistoryNaira(item: SwapHistoryItem, ngnPerUsdt?: number | null): number | null {
  if (item.kind === 'onramp') return item.nairaIn ?? null;
  if (item.kind === 'send') return null;
  if (item.nairaAmount != null) return item.nairaAmount;
  if (ngnPerUsdt && ngnPerUsdt > 0 && item.amountOutUsdt > 0) return nairaFromUsdt(item.amountOutUsdt, ngnPerUsdt);
  return null;
}

const ASSET_LABEL: Record<'g' | 'celo', string> = { g: 'G$', celo: 'CELO' };

/** The main line of a row while the balance is hidden: what it was, no amounts. */
export function hiddenHistoryTitle(item: SwapHistoryItem): string {
  if (item.kind === 'send') return `Sent · ${HIDDEN_AMOUNT} G$`;
  return item.kind === 'onramp' ? `Added ${item.asset === 'celo' ? 'CELO' : 'G$'} · ₦${HIDDEN_AMOUNT}` : `Cash out · ${HIDDEN_AMOUNT} G$`;
}

/** The main line of a row: "1,000 G$ → ₦1,500" or "₦5,000 → 4,000 G$". */
export function getHistoryTitle(item: SwapHistoryItem, ngnPerUsdt?: number | null): string {
  if (item.kind === 'send') {
    const name = sentName(item.sentTo);
    return `${item.amountInG.toLocaleString('en-US')} G$ → ${item.sentTo ? (name ? `@${name}` : `${item.sentTo.slice(0, 6)}…${item.sentTo.slice(-4)}`) : 'another wallet'}`;
  }
  if (item.kind === 'onramp') {
    const naira = item.nairaIn != null ? formatNaira(item.nairaIn) : '—';
    const label = ASSET_LABEL[item.asset ?? 'g'];
    const out = item.assetOut;
    if (out != null && Number.isFinite(out) && out > 0) {
      const amount = item.asset === 'celo'
        ? (Math.floor(out * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : Math.floor(out).toLocaleString('en-US');
      return `${naira} → ${amount} ${label}`;
    }
    return `${naira} → ${label}`;
  }
  const naira = getHistoryNaira(item, ngnPerUsdt);
  return `${item.amountInG.toLocaleString()} G$ → ${naira != null ? formatNaira(naira) : '—'}`;
}

/** What a send is worth at today's price, for the small line under its G$. Null while there is no price. */
export function sendWorth(item: SwapHistoryItem, ngnPerUsdt?: number | null): string | null {
  if (item.kind !== 'send') return null;
  const r = getCashoutRate(item.amountInG, undefined, ngnPerUsdt);
  const naira = r.ngnPerUsdt ? r.grossUsd * r.ngnPerUsdt : 0;
  return naira >= 1 ? `Worth ${formatNaira(naira)} today` : null;
}

export type HistoryFilter = 'all' | 'onItsWay' | 'paid' | 'sent';

/** One rule for the filters on phone and laptop, so a row is always under the word on its tag. */
export function inHistoryFilter(item: SwapHistoryItem, status: HistoryStatus, filter: HistoryFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'sent' || item.kind === 'send') return filter === 'sent' && item.kind === 'send';
  return filter === 'paid' ? status === 'paid' : status !== 'paid';
}

/** Cash outs only, for "Your totals": a send or a top up is not a cash out. */
export const isCashOut = (item: SwapHistoryItem): boolean => item.kind !== 'onramp' && item.kind !== 'send';

/** The pill text for a row: "Sent" for a send, else the status word. */
export function historyPill(item: SwapHistoryItem, status: HistoryStatus, labels?: { paid?: string; onItsWay?: string; unknown?: string }): string {
  return item.kind === 'send' ? 'Sent' : getHistoryStatusLabel(status, labels);
}

/** The pill text for a row. On-ramps use the same words as cash outs. */
export function getHistoryStatusLabel(
  status: HistoryStatus,
  labels?: { paid?: string; onItsWay?: string; unknown?: string }
): string {
  if (status === 'paid') return labels?.paid || 'Paid';
  if (status === 'onItsWay') return labels?.onItsWay || 'Processing';
  return labels?.unknown || 'Checking status';
}

/**
 * Naira orders that were never paid (the payment window closed) are not a transaction, so they are not listed:
 * History only shows real ones, each either Paid or Processing, exactly like a cash out.
 */
export function isListedInHistory(item: SwapHistoryItem): boolean {
  return !(item.kind === 'onramp' && item.onrampStage === 'expired' && item.arrived !== true);
}

interface HistoryCardProps {
  history: SwapHistoryItem[];
  onCashOutClick: () => void;
  language: Language;
  ngnPerUsdt?: number | null;
  walletAddress?: string | null;
}


function formatDisplayDate(timestamp: number): string {
  const date = new Date(timestamp);
  const day = date.getDate();
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = months[date.getMonth()];
  const year = date.getFullYear();
  return `${day} ${month} ${year}`;
}

/** A row's status from the partner's live order status when we have it, else from what was saved on this device. */
export function getLiveHistoryStatus(item: SwapHistoryItem, liveStatus?: string | null): HistoryStatus {
  if (item.kind === 'onramp' || item.kind === 'send') return getSavedHistoryStatus(item);
  if (isPaidOutStatus(liveStatus ?? undefined) || item.steps?.paidInNaira === 'completed') return 'paid';
  if (liveStatus && ['initiated', 'deposited', 'pending', 'fulfilling'].includes(liveStatus)) return 'onItsWay';
  if (item.steps?.paidInNaira === 'processing' || item.steps?.sentToPartner === 'completed') return 'onItsWay';
  // No live answer yet: say what this device last knew, the same as the phone's History screen
  return getSavedHistoryStatus(item);
}

/** Live partner status for the cash outs among these rows that are not already marked paid (keyed by order id). */
export function useLiveOrderStatuses(items: SwapHistoryItem[]): Record<string, string> {
  const [statuses, setStatuses] = React.useState<Record<string, string>>({});
  const ids = items
    .filter((h) => h.kind !== 'onramp' && h.steps?.paidInNaira !== 'completed')
    .map((h) => h.orderId)
    .filter((id): id is string => Boolean(id));
  const key = ids.join(',');
  React.useEffect(() => {
    if (!key) return;
    let cancelled = false;
    key.split(',').forEach(async (id) => {
      try {
        const res = await fetch(`${ORDERS_API_BASE}/orders/${id}`);
        if (res.ok && !cancelled) {
          const data = (await res.json()) as { status?: string };
          if (data.status) setStatuses((prev) => ({ ...prev, [id]: data.status as string }));
        }
      } catch {
        // Keep the saved status when the lookup fails
      }
    });
    return () => {
      cancelled = true;
    };
  }, [key]);
  return statuses;
}

export const HistoryCard: React.FC<HistoryCardProps> = ({ history, onCashOutClick: _onCashOutClick, language, ngnPerUsdt = null, walletAddress = null }) => {
  const t = getTranslations(language);
  const [currentFilter, setCurrentFilter] = useState<HistoryFilter>('all');
  useLivePrice();
  useSentNames(history.map((h) => (h.kind === 'send' ? h.sentTo : null)));
  const [openId, setOpenId] = React.useState<string | null>(null);
  // The balance eye hides the amounts here too
  const [hidden] = useHiddenBalance();
  const [orderStatuses, setOrderStatuses] = React.useState<
    Record<string, { status: string; paymentReference?: string | null }>
  >({});

  // Fetch live order status
  React.useEffect(() => {
    const orderIds = history
      .filter((h) => h.kind !== 'onramp')
      .map((h) => h.orderId)
      .filter((id): id is string => Boolean(id));
    if (orderIds.length === 0) return;

    let cancelled = false;
    orderIds.forEach(async (id) => {
      try {
        const res = await fetch(`${ORDERS_API_BASE}/orders/${id}`);
        if (res.ok && !cancelled) {
          const data = (await res.json()) as { status: string; paymentReference?: string | null };
          setOrderStatuses((prev) => ({ ...prev, [id]: data }));
        }
      } catch {
        // Keep status unknown on lookup failure
      }
    });

    return () => {
      cancelled = true;
    };
  }, [history]);

  // Derive overall status for each item
  const getItemStatus = (item: SwapHistoryItem): HistoryStatus =>
    getLiveHistoryStatus(item, item.orderId ? orderStatuses[item.orderId]?.status : undefined);

  // Filter history
  const filteredHistory = history.filter(isListedInHistory).filter((item) => inHistoryFilter(item, getItemStatus(item), currentFilter));

  // An empty tab is not "no cash outs yet" when the customer has some, just none on that tab
  const hasListed = history.some(isListedInHistory);
  const emptyText =
    hasListed && currentFilter === 'onItsWay'
      ? 'Nothing is processing right now.'
      : hasListed && currentFilter === 'paid'
        ? 'No paid cash outs yet.'
        : hasListed && currentFilter === 'sent'
          ? 'You have not sent any G$ yet.'
          : t.noCashOutsYet || 'No cash outs yet. Your first one will show up here.';

  return (
    <>
      {/* Header & Filter Pills Row — sits directly on page background */}
      <div className="flex justify-between items-center gap-2">
        <span className="text-xl font-bold text-[#1c1434]">{t.navHistory}</span>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => setCurrentFilter('all')}
            className={`gc-pill gc-hit ${currentFilter === 'all' ? 'gc-pill--on' : 'gc-pill--white'} focus-visible:outline focus-visible:outline-3 focus-visible:outline-black focus-visible:outline-offset-2`}
          >
            {t.filterAll || 'All'}
          </button>
          <button
            type="button"
            onClick={() => setCurrentFilter('onItsWay')}
            className={`gc-pill gc-hit ${currentFilter === 'onItsWay' ? 'gc-pill--on' : 'gc-pill--white'} focus-visible:outline focus-visible:outline-3 focus-visible:outline-black focus-visible:outline-offset-2`}
          >
            {t.filterOnItsWay || 'Processing'}
          </button>
          <button
            type="button"
            onClick={() => setCurrentFilter('paid')}
            className={`gc-pill gc-hit ${currentFilter === 'paid' ? 'gc-pill--on' : 'gc-pill--white'} focus-visible:outline focus-visible:outline-3 focus-visible:outline-black focus-visible:outline-offset-2`}
          >
            {t.filterPaid || 'Paid'}
          </button>
          <button
            type="button"
            onClick={() => setCurrentFilter('sent')}
            className={`gc-pill gc-hit ${currentFilter === 'sent' ? 'gc-pill--on' : 'gc-pill--white'} focus-visible:outline focus-visible:outline-3 focus-visible:outline-black focus-visible:outline-offset-2`}
          >
            Sent
          </button>
        </div>
      </div>

      {/* History List */}
      {filteredHistory.length === 0 ? (
        <div className="border border-dashed border-[#e1ddfe] rounded-2xl p-6 text-left">
          <div className="text-xs font-semibold text-[#1c1434]">
            {emptyText}
          </div>
        </div>
      ) : (
        <div className="space-y-3 gc-histlist">
          {filteredHistory.map((item) => {
            const status = getItemStatus(item);
            const onramp = item.kind === 'onramp' || item.kind === 'send';

            return (
              <div
                key={item.id}
                className="gc-card"
                role="button"
                tabIndex={0}
                aria-label={hidden ? `Open details for ${hiddenHistoryTitle(item)}` : onramp ? `Open details for ${getHistoryTitle(item, ngnPerUsdt)}` : `Open details for ${item.amountInG.toLocaleString()} G$ cash out`}
                style={{ cursor: 'pointer' }}
                onClick={() => setOpenId(item.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setOpenId(item.id);
                  }
                }}
              >
                {/* Top Row: Conversion text left, Status pill right */}
                <div className="flex justify-between items-center gap-2">
                  <div className="gc-big gc-big--history text-[#1c1434]">
                    {hidden ? hiddenHistoryTitle(item) : getHistoryTitle(item, ngnPerUsdt)}
                  </div>
                  <span
                    className={`gc-pill gc-hit ${status === 'paid' ? 'gc-pill--mint' : status === 'onItsWay' ? 'gc-pill--yellow' : 'gc-pill'} focus-visible:outline focus-visible:outline-3 focus-visible:outline-black focus-visible:outline-offset-2`}
                  >
                    {historyPill(item, status, { paid: t.statusPaid, onItsWay: t.statusOnItsWay, unknown: t.statusUnknown })}
                  </span>
                </div>
                {!hidden && sendWorth(item, ngnPerUsdt) && <div className="gc-histworth">{sendWorth(item, ngnPerUsdt)}</div>}
                <div className="text-xs font-semibold text-[#666] mt-2">{formatDisplayDate(item.timestamp)}</div>

                {/* Bottom: Receipt link under conversion text — black text */}
                {item.txHash ? (
                  <a
                    href={`https://celo.blockscout.com/tx/${item.txHash}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="text-xs font-mono text-[#1c1434] mt-8 gc-hit focus-visible:outline focus-visible:outline-3 focus-visible:outline-black focus-visible:outline-offset-2"
                  >
                    {t.receipt || 'Receipt'} ↗
                  </a>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {openId && (() => {
        const item = history.find((h) => h.id === openId);
        if (!item) return null;
        return (
          <HistoryDetailModal
            item={item}
            naira={getHistoryNaira(item, ngnPerUsdt)}
            savedStage={getItemStatus(item)}
            wallet={walletAddress}
            onClose={() => setOpenId(null)}
          />
        );
      })()}
    </>
  );
};
