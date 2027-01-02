import React, { useState } from 'react';
import { MilestonesRow } from './Milestones';
import { getHistoryNaira, getHistoryTitle, getSavedHistoryStatus, hiddenHistoryTitle, historyPill, inHistoryFilter, isCashOut, isListedInHistory, sendWorth, type HistoryFilter, type SwapHistoryItem } from './HistoryCard';
import { formatNaira } from '../lib/rate';
import { useLivePrice } from '../lib/livePrice';
import { HIDDEN_AMOUNT, useHiddenBalance } from '../lib/hiddenBalance';
import { MobileBottomNav, type MobileTab } from './MobileBottomNav';
import { HistoryDetailModal } from './HistoryDetailModal';
import { useSentNames } from '../lib/sentNames';

export interface MobileHistoryViewProps {
  history: SwapHistoryItem[];
  onClose: () => void;
  ngnPerUsdt?: number | null;
  onNavigate?: (tab: MobileTab) => void;
  walletAddress?: string | null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDisplayDate(timestamp: number): string {
  const d = new Date(timestamp);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

const isPaid = (item: SwapHistoryItem) => getSavedHistoryStatus(item) === 'paid';

export const MobileHistoryView: React.FC<MobileHistoryViewProps> = ({ history, onClose, ngnPerUsdt = null, onNavigate, walletAddress = null }) => {
  const [filter, setFilter] = useState<HistoryFilter>('all');
  useLivePrice();
  useSentNames(history.map((h) => (h.kind === 'send' ? h.sentTo : null)));
  const [openId, setOpenId] = useState<string | null>(null);
  // The balance eye hides the amounts here too
  const [hidden] = useHiddenBalance();

  const visible = history.filter(isListedInHistory).filter((h) => inHistoryFilter(h, getSavedHistoryStatus(h), filter));
  const cashOuts = history.filter(isCashOut);
  const totalG = cashOuts.reduce((sum, h) => sum + h.amountInG, 0);
  const totalNaira = cashOuts.reduce((sum, h) => sum + (h.nairaAmount ?? (isPaid(h) ? getHistoryNaira(h, ngnPerUsdt) ?? 0 : 0)), 0);

  const pill = (id: HistoryFilter, label: string) => (
    <button
      key={id}
      type="button"
      onClick={() => setFilter(id)}
      className={`gc-pill gc-hit ${filter === id ? 'gc-pill--on' : ''}`}
    >
      {label}
    </button>
  );

  return (
    <div className="gc fixed inset-0 z-40 flex flex-col overflow-y-auto">
      <div className="gc-col" style={{ padding: '14px 14px 110px', gap: '10px' }}>
        <header className="gc-top relative">
          <button type="button" onClick={onClose} aria-label="Close history" className="gc-back relative z-10">
            ✕
          </button>
          <span className="gc-title" style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)' }}>
            History
          </span>
          <div style={{ width: 34 }} />
        </header>

        {walletAddress && <MilestonesRow wallet={walletAddress} />}

        <div className="flex gap-2">
          {pill('all', 'All')}
          {pill('onItsWay', 'Processing')}
          {pill('paid', 'Paid')}
          {pill('sent', 'Sent')}
        </div>

        {visible.length === 0 ? (
          <div className="gc-card gc-card--dashed" style={{ textAlign: 'center' }}>
            <div className="gc-title" style={{ fontSize: 18 }}>
              {history.length === 0 ? 'No cash outs yet' : filter === 'onItsWay' ? 'Nothing is processing' : filter === 'paid' ? 'No paid cash outs yet' : filter === 'sent' ? 'No G$ sent yet' : 'Nothing here'}
            </div>
            <div className="gc-sm" style={{ marginTop: 4 }}>
              {history.length === 0
                ? 'Your cash outs will show up here.'
                : filter === 'onItsWay'
                  ? 'Cash outs that are still being paid out will show up here.'
                  : filter === 'paid'
                    ? 'Cash outs that have been paid will show up here.'
                    : filter === 'sent'
                      ? 'G$ you send to another wallet will show up here.'
                      : 'No cash outs match this filter.'}
            </div>
          </div>
        ) : (
          visible.map((item) => {
            const status = getSavedHistoryStatus(item);
            const paid = status === 'paid';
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
                <div className="gc-row" style={{ alignItems: 'center' }}>
                  <div className="gc-big" style={{ fontSize: 22 }}>
                    {hidden ? hiddenHistoryTitle(item) : getHistoryTitle(item, ngnPerUsdt)}
                  </div>
                  <span className={`gc-pill ${paid ? 'gc-pill--mint' : status === 'onItsWay' ? 'gc-pill--yellow' : ''}`} style={{ whiteSpace: 'nowrap', flex: 'none' }}>
                    {historyPill(item, status)}
                  </span>
                </div>
                {!hidden && sendWorth(item, ngnPerUsdt) && <div className="gc-histworth">{sendWorth(item, ngnPerUsdt)}</div>}
                <div className="gc-sm" style={{ color: '#444', marginTop: 4 }}>
                  {formatDisplayDate(item.timestamp)}
                  
                </div>
                {item.txHash ? (
                  <a
                    href={`https://celo.blockscout.com/tx/${item.txHash}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="gc-sm"
                    style={{ display: 'inline-block', marginTop: 6, textDecoration: 'underline' }}
                  >
                    Receipt ↗
                  </a>
                ) : null}
              </div>
            );
          })
        )}

        <div className="gc-card gc-cost">
          <div className="gc-lab" style={{ marginBottom: 2 }}>Your totals</div>
          <div className="gc-row"><span>Cash outs</span><span>{cashOuts.length}</span></div>
          <div className="gc-row"><span>G$ cashed out</span><span>{hidden ? HIDDEN_AMOUNT : totalG.toLocaleString()} G$</span></div>
          <div className="gc-row">
            <span>Naira received so far</span>
            <span>{hidden ? `₦${HIDDEN_AMOUNT}` : totalNaira > 0 ? formatNaira(totalNaira) : '—'}</span>
          </div>
        </div>

        <div className="gc-card">
          <div className="gc-lab">What the statuses mean</div>
          <div className="gc-st">
            <span className="gc-st__num">1</span>
            <span className="gc-sm"><b>Processing</b>: your G$ was converted and your bank is being paid.</span>
          </div>
          <div className="gc-st">
            <span className="gc-st__num">2</span>
            <span className="gc-sm"><b>Paid</b>: naira sent to your bank account.</span>
          </div>
          <div className="gc-st">
            <span className="gc-st__num">3</span>
            <span className="gc-sm"><b>Sent</b>: G$ you sent to another wallet.</span>
          </div>
        </div>
      </div>
      {openId && (() => {
        const item = history.find((h) => h.id === openId);
        if (!item) return null;
        return (
          <HistoryDetailModal
            item={item}
            naira={getHistoryNaira(item, ngnPerUsdt)}
            savedStage={getSavedHistoryStatus(item)}
            wallet={walletAddress}
            onClose={() => setOpenId(null)}
          />
        );
      })()}
      {onNavigate && <MobileBottomNav active="history" onNavigate={onNavigate} />}
    </div>
  );
};

export default MobileHistoryView;
