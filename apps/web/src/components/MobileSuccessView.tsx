import React from 'react';
import { formatNaira } from '../lib/rate';
import { ShareCashOut } from './ShareCashOut';

interface MobileSuccessViewProps {
  nairaEstimate: number | null;
  onClose: () => void;
  onViewTransaction: () => void;
}

function nowText(): string {
  return new Date().toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** After a cash out is paid: the amount, when, and the way to the full receipt (sent, contributions, fee, reference). */
export const MobileSuccessView: React.FC<MobileSuccessViewProps> = ({
  nairaEstimate,
  onClose,
  onViewTransaction,
}) => {
  const nairaStr = nairaEstimate != null ? formatNaira(nairaEstimate) : '₦ -';
  // When GoodCash saw the payment confirmed (this screen opens at that moment); fixed so it never changes while open
  const [confirmedAt] = React.useState(nowText);
  const [paidAt] = React.useState(() => Date.now());

  return (
    <div className="gc fixed inset-0 z-50 flex flex-col overflow-y-auto md:hidden">
      <div className="gc-col gc-done" style={{ padding: '28px 18px 0', gap: '12px', flex: 1 }}>
        <div className="gc-card gc-done__card">
          <span className="gc-done__tick" aria-hidden="true">
            <svg width="30" height="30" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 22C17.5228 22 22 17.5228 22 12C22 6.47715 17.5228 2 12 2C6.47715 2 2 6.47715 2 12C2 17.5228 6.47715 22 12 22ZM17.4571 9.45711L11 15.9142L6.79289 11.7071L8.20711 10.2929L11 13.0858L16.0429 8.04289L17.4571 9.45711Z" fill="currentColor" />
            </svg>
          </span>
          <div className="gc-done__label">Paid to your bank</div>
          <div className="gc-done__amount">{nairaStr}</div>
          <div className="gc-done__when">Confirmed {confirmedAt}</div>
          <span className="gc-tag gc-tag--paid">Paid</span>
        </div>
        {/* Share it (board Six ideas): proof from a real person that it works */}
        <ShareCashOut naira={nairaEstimate} timestamp={paidAt} />
        <div className="gc-sp" />
        <button onClick={onClose} className="gc-btn gc-btn--white gc-hit">
          Done
        </button>
        <button
          onClick={onViewTransaction}
          className="gc-done__link gc-hit"
          style={{ marginBottom: 'calc(env(safe-area-inset-bottom, 0px) + 8px)' }}
        >
          View receipt
        </button>
      </div>
    </div>
  );
};

export default MobileSuccessView;
