import React from 'react';
import { SandDunes } from './SandDunes';
import { Icon, type IconName } from './Icon';
import { getTranslations } from '../lib/i18n';
import { GOODCASH_FEE_PERCENT } from '../lib/units';

interface WelcomeScreenProps {
  variant: 'phone' | 'desk';
  /** Opens the usual connect window (it offers the right wallet options for this browser) */
  onWalletApp: () => void;
  /** Opens straight at email and passkey sign-in */
  onEmail: () => void;
  /** Shown when connecting could not start (for example a build without wallet sign-in) */
  connectMessage?: string | null;
  /** Shows Home as before, without connecting */
  onLookAround: () => void;
}

const t = getTranslations('en');

/** The same costs the rest of the app states: the 10% GoodDollar reserve contribution, plus GoodCash's fee only when one is set */
const COSTS_TEXT =
  GOODCASH_FEE_PERCENT > 0
    ? `10% goes to the GoodDollar reserve and ${GOODCASH_FEE_PERCENT}% is the GoodCash fee. You see every number before you confirm.`
    : t.whatItCostsExplanation;

const TILES: { title: string; text: string; icon: IconName }[] = [
  { title: 'How it works', text: 'Connect your wallet, choose an amount, and your bank is paid in naira.', icon: 'question' },
  { title: t.whatItCosts ?? 'What it costs', text: COSTS_TEXT, icon: 'coins' },
  { title: t.staySafe, text: t.staySafeText, icon: 'shield' },
];

/** First visit, no wallet yet: the purple sand, what GoodCash does, and the ways in. */
export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({ variant, onWalletApp, onEmail, onLookAround, connectMessage }) => {
  const note = connectMessage ? <p className="gc-welcome__note" role="alert">{connectMessage}</p> : null;
  if (variant === 'phone') {
    return (
      <section className="gc-welcome" aria-labelledby="gc-welcome-title-phone">
        <SandDunes />
        <div className="gc-welcome__body">
          <span className="gc-welcome__logo">GoodCash</span>
          <h1 id="gc-welcome-title-phone" className="gc-welcome__title">Your G$,<br />now naira.</h1>
          <p className="gc-welcome__text">Cash out to any Nigerian bank in a few taps, and claim your free G$ every day. Your money stays in your wallet.</p>
          <div className="gc-sp" />
          <div className="gc-welcome__actions">
            {note}
            <button type="button" className="gc-welcome__primary gc-hit" onClick={onWalletApp}>Use my wallet app</button>
            <button type="button" className="gc-welcome__secondary gc-hit" onClick={onEmail}>Sign in with email or passkey</button>
            <button type="button" className="gc-welcome__look gc-hit" onClick={onLookAround}>Look around first</button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="gc-dwelcome" aria-labelledby="gc-welcome-title-desk">
      <div className="gc-dwelcome__top">
        <div className="gc-dwelcome__copy">
          <h1 id="gc-welcome-title-desk" className="gc-dwelcome__title">Your G$,<br />now naira.</h1>
          <p className="gc-dwelcome__text">Cash out to any Nigerian bank in a few taps, and claim your free G$ every day. Your money stays in your wallet.</p>
          <div className="gc-dwelcome__actions">
            <button type="button" className="gc-btn gc-hit gc-dwelcome__btn" onClick={onWalletApp}>Use my wallet app</button>
            <button type="button" className="gc-btn gc-btn--white gc-hit gc-dwelcome__btn" onClick={onEmail}>Sign in with email or passkey</button>
          </div>
          {note}
          <button type="button" className="gc-linkbtn gc-hit gc-dwelcome__look" onClick={onLookAround}>Look around first</button>
        </div>
        <div className="gc-dwelcome__card">
          <SandDunes />
          <span className="gc-dwelcome__brand" aria-hidden="true">GoodCash</span>
        </div>
      </div>
      <div className="gc-dwelcome__tiles">
        {TILES.map((tile) => (
          <div key={tile.title} className="gc-dwelcome__tile">
            <Icon name={tile.icon} size={28} />
            <span className="gc-dwelcome__tile-title">{tile.title}</span>
            <span className="gc-dwelcome__tile-text">{tile.text}</span>
          </div>
        ))}
      </div>
    </section>
  );
};

export default WelcomeScreen;
