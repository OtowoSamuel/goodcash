import React from 'react';
import { Icon } from './Icon';
import { sentName, shortWallet, useSentNames } from '../lib/sentNames';
import { HIDDEN_AMOUNT, useHiddenBalance } from '../lib/hiddenBalance';
import {
  getHistoryNaira,
  historyPill,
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
  // The balance eye hides these amounts too
  const [hidden] = useHiddenBalance();
  const items = history.filter(isListedInHistory).slice(0, limit);
  useSentNames(items.map((i) => (i.kind === 'send' ? i.sentTo : null)));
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
            const isSend = item.kind === 'send';
            const name = isSend ? sentName(item.sentTo) : null;
            const title = isSend ? (item.sentTo ? `Sent to ${name ? `@${name}` : shortWallet(item.sentTo)}` : 'Sent G$') : isTopUp ? `Added ${item.asset === 'celo' ? 'CELO' : 'G$'}` : 'Cash out to bank';
            const label = historyPill(item, status);
            // The icon says what it is (plus for added, arrow for a cash out); the circle's colour and the word say where it stands
            const icon = isTopUp ? 'plus' : 'cashOut';
            return (
              <li key={item.id} className="gc-recent__row">
                <span className={`gc-recent__icon gc-recent__icon--${status}`}>
                  <Icon name={icon} size={18} />
                </span>
                <span className="gc-recent__body">
                  <span className="gc-recent__name">{title}</span>
                  <span className="gc-recent__sub">
                    <span className="gc-recent__status">{label}</span>{name && item.sentTo ? ` · ${shortWallet(item.sentTo)}` : ''} · {shortDate(item.timestamp)}
                  </span>
                </span>
                <span className="gc-recent__end">
                  {isSend ? (
                    <span className="gc-recent__amount">{hidden ? HIDDEN_AMOUNT : item.amountInG.toLocaleString()} G$</span>
                  ) : (
                    <span className="gc-recent__amount">{hidden ? `₦${HIDDEN_AMOUNT}` : naira != null ? `₦${Math.round(naira).toLocaleString()}` : '—'}</span>
                  )}
                  {!isTopUp && !isSend && item.amountInG > 0 && <span className="gc-recent__g">{hidden ? HIDDEN_AMOUNT : item.amountInG.toLocaleString()} G$</span>}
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
