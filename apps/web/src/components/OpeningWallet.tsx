import React from 'react';

/**
 * "Opening your wallet…" (approved board docs/design/opening-wallet.html, 14 Dec 2026). Shown while a saved wallet
 * reconnects, in Home's own layout so nothing jumps when the real Home appears. Never shows Connect wallet or 0 G$.
 * The wallet address is known already, so it shows at once.
 */

const Bar: React.FC<{ w: number | string; h: number; r?: number; className?: string }> = ({ w, h, r = 10, className = '' }) => (
  <span className={`gc-open__sk ${className}`} style={{ width: w, height: h, borderRadius: r }} aria-hidden="true" />
);

const Status = () => (
  <span className="gc-open__status" role="status">
    <span className="gc-open__spin" aria-hidden="true" />
    Opening your wallet…
  </span>
);

const short = (a: string | null) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : null);

export const OpeningWallet: React.FC<{ variant: 'phone' | 'desk'; address: string | null }> = ({ variant, address }) => {
  if (variant === 'phone') {
    return (
      <div className="gc-open gc-open--phone" data-testid="opening-wallet">
        <div className="gc-open__hero">
          <div className="gc-open__top">
            {address ? <span className="gc-open__wallet">{short(address)}</span> : <Bar w={150} h={34} r={999} className="gc-open__sk--hero" />}
            <Bar w={26} h={26} r={999} className="gc-open__sk--hero" />
          </div>
          <span className="gc-open__lab">Your balance</span>
          <Bar w={170} h={38} className="gc-open__sk--hero" />
          <Bar w={130} h={14} className="gc-open__sk--hero" />
          <Status />
        </div>
        <div className="gc-open__acts" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="gc-open__act">
              <Bar w={56} h={56} r={999} />
              <Bar w={54} h={10} />
            </span>
          ))}
        </div>
        <div className="gc-open__card" aria-hidden="true">
          <Bar w="60%" h={16} />
          <Bar w="85%" h={12} />
        </div>
      </div>
    );
  }
  return (
    <div className="gc-open gc-open--desk" data-testid="opening-wallet">
      <div className="gc-open__col">
        <div className="gc-open__bal">
          <span className="gc-open__lab">Your balance</span>
          <Bar w={220} h={44} className="gc-open__sk--hero" />
          <Bar w={160} h={24} r={999} className="gc-open__sk--hero" />
          <Status />
          <Bar w={120} h={44} r={999} className="gc-open__sk--hero gc-open__btn" />
        </div>
        <div className="gc-open__learn">
          <b>Learn about GoodCash</b>
          <span>How it works, fees and safety</span>
        </div>
      </div>
      <div className="gc-open__col" aria-hidden="true">
        <div className="gc-open__side">
          <Bar w={40} h={40} r={999} />
          <Bar w="60%" h={18} />
          <Bar w="80%" h={14} />
          <Bar w={100} h={40} r={999} />
        </div>
        <div className="gc-open__card">
          {[0, 1].map((i) => (
            <div key={i} className="gc-open__row">
              <Bar w={34} h={34} r={999} />
              <span className="gc-open__rowtext"><Bar w="60%" h={13} /><Bar w="40%" h={11} /></span>
              <Bar w={60} h={13} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
