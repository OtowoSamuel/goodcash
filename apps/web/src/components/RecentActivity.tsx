import React from 'react';
import { Icon } from './Icon';
import {
  getHistoryNaira,
  getHistoryStatusLabel,
  getLiveHistoryStatus,
  isListedInHistory,
  useLiveOrderStatuses,
  type SwapHistoryItem,
} from './HistoryCard';

interface RecentActivityProps {
  history: SwapHistoryItem[];
  ngnPerUsdt?: number | null;
  onSeeAll: () => void;
  /** How many rows to show (desktop 5, phone 3) */
  limit?: number;
  title?: string;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function shortDate(ts: number): string {
  const d = new Date(ts);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Desktop Home: the last few cash outs and top-ups, with the same Paid / Processing words as History. */
export const RecentActivity: React.FC<RecentActivityProps> = ({ history, ngnPerUsdt = null, onSeeAll, limit = 5, title = 'Recent activity' }) => {
  const items = history.filter(isListedInHistory).slice(0, limit);
  // The same live check History does, so a paid cash out never still says Processing here
  const live = useLiveOrderStatuses(items);
  const headingId = `gc-recent-title-${limit}`;
  return (
    <section className="gc-recent" aria-labelledby={headingId}>
      <div className="gc-recent__head">
        <h2 id={headingId} className="gc-recent__title">{title}</h2>
        {items.length > 0 && (
          <button type="button" className="gc-linkbtn gc-hit" onClick={onSeeAll}>
            See all
          </button>
        )}
      </div>
      {items.length === 0 ? (
        <p className="gc-recent__empty">Your cash outs and top-ups will show here.</p>
      ) : (
        <ul className="gc-recent__list">
          {items.map((item) => {
            const status = getLiveHistoryStatus(item, item.orderId ? live[item.orderId] : undefined);
            const naira = getHistoryNaira(item, ngnPerUsdt);
            const isTopUp = item.kind === 'onramp';
            const title = isTopUp ? `Added ${item.asset === 'celo' ? 'CELO' : 'G$'}` : 'Cash out to bank';
            const sub = isTopUp ? shortDate(item.timestamp) : `${item.amountInG.toLocaleString()} G$ · ${shortDate(item.timestamp)}`;
            return (
              <li key={item.id} className="gc-recent__row">
                <span className="gc-recent__icon">
                  <Icon name={isTopUp ? 'plus' : 'cashOut'} size={20} />
                </span>
                <span className="gc-recent__body">
                  <span className="gc-recent__name">{title}</span>
                  <span className="gc-recent__sub">{sub}</span>
                </span>
                <span className="gc-recent__end">
                  <span className="gc-recent__amount">{naira != null ? `₦${Math.round(naira).toLocaleString()}` : '—'}</span>
                  <span className={`gc-tag gc-tag--${status}`}>{getHistoryStatusLabel(status)}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};

export default RecentActivity;
