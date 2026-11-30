import React from 'react';
import { SandDunes } from './SandDunes';
import { Icon, type IconName } from './Icon';

interface WelcomeScreenProps {
  variant: 'phone' | 'desk';
  /** Opens the usual connect window (it offers the right wallet options for this browser, and email or passkey) */
  onConnect: () => void;
  /** Shows Home as before, without connecting */
  onLookAround: () => void;
}

const TILES: { title: string; text: string; icon: IconName }[] = [
  { title: 'How it works', text: 'Connect your wallet, choose an amount, and your bank is paid in naira.', icon: 'question' },
  { title: 'What it costs', text: 'A 1% GoodCash fee. Every cost is shown before you confirm.', icon: 'coins' },
  { title: 'Stay safe', text: 'GoodCash never asks for your secret phrase or password.', icon: 'shield' },
];

/** First visit, no wallet yet: the purple sand, what GoodCash does, and the ways in. */
export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({ variant, onConnect, onLookAround }) => {
  if (variant === 'phone') {
    return (
      <section className="gc-welcome" aria-labelledby="gc-welcome-title-phone">
        <SandDunes />
        <div className="gc-welcome__body">
          <span className="gc-welcome__logo">GoodCash</span>
          <h1 id="gc-welcome-title-phone" className="gc-welcome__title">Your G$,<br />now naira.</h1>
          <p className="gc-welcome__text">Cash out to any Nigerian bank in a few taps. Your money stays in your wallet.</p>
          <div className="gc-sp" />
          <div className="gc-welcome__actions">
            <button type="button" className="gc-welcome__primary gc-hit" onClick={onConnect}>Use my wallet app</button>
            <button type="button" className="gc-welcome__secondary gc-hit" onClick={onConnect}>Sign in with email or passkey</button>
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
            <button type="button" className="gc-btn gc-hit gc-dwelcome__btn" onClick={onConnect}>Use my wallet app</button>
            <button type="button" className="gc-btn gc-btn--white gc-hit gc-dwelcome__btn" onClick={onConnect}>Sign in with email or passkey</button>
          </div>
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
