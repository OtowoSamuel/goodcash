import React, { useEffect, useState } from 'react';
import { Avatar } from './Profile';
import { Icon } from './Icon';
import { findProfile, type FoundProfile } from '../lib/profile';
import { fetchVerified } from '../lib/verified';
import { fetchPaycrestRate, getCashoutRate } from '../lib/rate';
import { LIVE_QUOTES, refreshLivePrice } from '../lib/liveQuote';
import { useLivePrice } from '../lib/livePrice';

/**
 * goodcash.xyz/@name[/amount][?note=…]: someone asks for money (board "Send to @name", 21 Dec 2026).
 * It always names the person asking, never "GoodCash asks you". The note is plain text, already cleaned of links.
 * "Pay with G$" opens the app with Send filled in; the payer checks everything there before signing.
 */
export const PayPage: React.FC<{
  ask: { name: string; amount: number | null; note: string };
  find?: typeof findProfile;
  isVerified?: (wallet: string) => Promise<boolean>;
  readRate?: () => Promise<number>;
}> = ({ ask, find = findProfile, isVerified = fetchVerified, readRate = fetchPaycrestRate }) => {
  const [who, setWho] = useState<FoundProfile | 'none' | 'error' | null>(null);
  const [verified, setVerified] = useState(false);
  const [rate, setRate] = useState<number | null>(null);

  useEffect(() => {
    document.title = `Pay @${ask.name} on GoodCash`;
    let live = true;
    void find({ name: ask.name }).then((r) => {
      if (!live) return;
      setWho(r === null ? 'error' : r);
      if (r && r !== 'none') void isVerified(r.wallet).then((v) => live && setVerified(v), () => undefined);
    });
    if (ask.amount) void refreshLivePrice(ask.amount);
    if (ask.amount) void readRate().then((n) => live && Number.isFinite(n) && n > 0 && setRate(n), () => undefined);
    return () => {
      live = false;
    };
  }, [ask.name, ask.amount, find, isVerified, readRate]);

  const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  const priceReady = useLivePrice() !== null || !LIVE_QUOTES;
  const naira = ask.amount && rate && priceReady ? Math.floor(getCashoutRate(ask.amount, 123.48, rate).grossUsd * rate) : null;
  const payHref = `/?pay=${encodeURIComponent(ask.name)}${ask.amount ? `&amount=${ask.amount}` : ''}`;

  return (
    <div className="gc gc-paypage">
      <header className="gc-paypage__top">
        <a href="/" className="gc-paypage__brand">GoodCash</a>
      </header>
      <main className="gc-paypage__card" aria-live="polite">
        {who === null && <div className="gc-paypage__loading" aria-label="Loading"><span /><span /><span /></div>}

        {who === 'none' && (
          <>
            <span className="gc-paypage__icon" aria-hidden="true"><Icon name="user" size={30} /></span>
            <h1 className="gc-paypage__title">No one has the name @{ask.name}</h1>
            <p className="gc-paypage__text">Check the link with the person who sent it.</p>
            <a className="gc-btn gc-hit gc-paypage__btn" href="/">Open GoodCash</a>
          </>
        )}

        {who === 'error' && (
          <>
            <h1 className="gc-paypage__title">Couldn't load this page</h1>
            <p className="gc-paypage__text">Check your connection and try again.</p>
            <button type="button" className="gc-btn gc-hit gc-paypage__btn" onClick={() => window.location.reload()}>Try again</button>
          </>
        )}

        {who && who !== 'none' && who !== 'error' && (
          <>
            <Avatar index={who.avatar} size={88} />
            <h1 className="gc-paypage__name">@{who.name}</h1>
            {verified && <span className="gc-send__ok gc-paypage__ok"><Icon name="check" size={14} /> Verified with GoodDollar</span>}
            <p className="gc-paypage__asks">{ask.amount ? 'asks you for' : 'asks you for G$'}</p>
            {ask.amount && (
              <>
                <div className="gc-paypage__amount">{fmt(ask.amount)} G$</div>
                {naira !== null && <div className="gc-paypage__worth">Worth ₦{naira.toLocaleString('en-US')}</div>}
              </>
            )}
            {ask.note && <p className="gc-paypage__note">“{ask.note}”</p>}
            <a className="gc-btn gc-hit gc-paypage__btn" href={payHref}>Pay with G$</a>
            <p className="gc-paypage__small">You'll connect your wallet and check everything before anything is sent.</p>
          </>
        )}
      </main>
    </div>
  );
};
