import { Icon } from './Icon';
import React, { useState } from 'react';
import type { Language } from '../lib/i18n';
import { getTranslations } from '../lib/i18n';
import { ROUTER_ADDRESS, BLOCKSCOUT_URL } from './SafetyBanner';
import { CopyButton } from './CopyButton';
import { Avatar } from './Profile';
import type { Profile } from '../lib/profile';

export interface NavbarProps {
  currentTab: 'home' | 'cashout' | 'history' | 'offramp';
  onSelectTab: (tab: 'home' | 'cashout' | 'history' | 'offramp') => void;
  walletAddress: string | null;
  onConnectWallet: () => void;
  onDisconnectWallet: () => void;
  /** Send G$ to another wallet (email wallets only); left out hides the menu item */
  onSend?: () => void;
  /** The person's avatar and @name; shown in place of the address when known */
  profile?: Profile | null;
  /** Opens "Your profile"; left out hides the menu item */
  onEditProfile?: () => void;
  language: Language;
  isDemoMode?: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentTab,
  onSelectTab,
  walletAddress,
  onConnectWallet,
  onDisconnectWallet,
  onSend,
  profile = null,
  onEditProfile,
  language,
  isDemoMode = false,
}) => {
  const [walletMenuOpen, setWalletMenuOpen] = useState(false);
  const t = getTranslations(language);

  const shortenAddress = (addr: string) => `${addr.slice(0, 6)}…${addr.slice(-4)}`;

  const tabs: Array<{ key: 'home' | 'cashout' | 'history'; label: string }> = [
    { key: 'home', label: t.navHome },
    { key: 'cashout', label: t.navCashOut },
    { key: 'history', label: t.navHistory },
  ];

  const handleWalletClick = () => {
    if (walletAddress) {
      setWalletMenuOpen((open) => !open);
    } else {
      onConnectWallet();
    }
  };

  return (
    <>
      {/* ── Desktop Top Bar (900px and up) ── */}
      <header className="gc-desktop-only gc-bar-top" style={{ position: 'relative', zIndex: 30 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            onClick={() => onSelectTab('home')}
            className="gc-logo"
            style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 0 }}
          >
            GoodCash
          </button>
          {isDemoMode && (
            <span className="gc-pill gc-pill--yellow" aria-label="Demo mode active">
              Demo
            </span>
          )}
        </div>

        {/* Desktop centre pill nav with exactly 3 items */}
        <nav className="gc-nav-desktop" aria-label="Main Navigation Desktop">
          {tabs.map((tab) => {
            const isActive = currentTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => onSelectTab(tab.key)}
                className={`gc-nav-desktop__item gc-hit ${isActive ? 'gc-nav-desktop__item--on' : ''}`}
                aria-current={isActive ? 'page' : undefined}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Right actions: wallet chip */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              onClick={handleWalletClick}
              className="gc-chip gc-hit"
              style={{ cursor: 'pointer' }}
            >
              {walletAddress ? (
                <>
                  {profile ? (
                    <span className="gc-chip__avatar gc-chip__avatar--img"><Avatar index={profile.avatar} size={26} /></span>
                  ) : (
                    <span className="gc-chip__avatar"><Icon name="user" size={16} /></span>
                  )}
                  {profile ? `@${profile.name}` : shortenAddress(walletAddress)}
                  <Icon name="chevronDown" size={16} />
                </>
              ) : t.connectWallet}
            </button>

            {walletMenuOpen && walletAddress && (
              <div
                className="gc-card"
                style={{
                  position: 'absolute',
                  right: 0,
                  top: 'calc(100% + 8px)',
                  width: '240px',
                  zIndex: 50,
                  padding: '10px 12px',
                  textAlign: 'left',
                }}
              >
                <div className="gc-lab" style={{ color: '#666', marginBottom: '4px' }}>
                  {t.connectedWallet}
                </div>
                <div className="gc-copyrow" style={{ marginBottom: '10px' }}>
                  <span id="nav-wallet-addr" className="gc-copyrow__addr" style={{ fontSize: '11px' }}>{walletAddress}</span>
                  <CopyButton text={walletAddress} selectTarget={() => document.getElementById('nav-wallet-addr')} />
                </div>
                <a
                  href={`https://celo.blockscout.com/address/${walletAddress}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="gc-sm"
                  style={{ display: 'block', color: 'var(--gc-pu)', marginBottom: '8px' }}
                >
                  View on Blockscout ↗
                </a>
                {onEditProfile && (
                  <button
                    type="button"
                    onClick={() => {
                      onEditProfile();
                      setWalletMenuOpen(false);
                    }}
                    className="gc-btn gc-btn--white gc-hit"
                    style={{ height: '36px', fontSize: '13px', marginBottom: '8px' }}
                  >
                    Edit profile
                  </button>
                )}
                {onSend && (
                  <button
                    type="button"
                    onClick={() => {
                      onSend();
                      setWalletMenuOpen(false);
                    }}
                    className="gc-btn gc-btn--white gc-hit"
                    style={{ height: '36px', fontSize: '13px', marginBottom: '8px' }}
                  >
                    Send to another wallet
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onDisconnectWallet();
                    setWalletMenuOpen(false);
                  }}
                  className="gc-btn gc-btn--white gc-hit"
                  style={{ height: '36px', fontSize: '13px' }}
                >
                  {t.disconnect}
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* ── Mobile Top Row (below 900px) ── */}
      <header className="gc-mobile-only gc-top" style={{ position: 'relative', zIndex: 30 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            onClick={() => onSelectTab('home')}
            className="gc-logo"
            style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 0 }}
          >
            GoodCash
          </button>
          {isDemoMode && (
            <span className="gc-pill gc-pill--yellow" aria-label="Demo mode active">
              Demo
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              onClick={handleWalletClick}
              className="gc-chip gc-hit"
              style={{ cursor: 'pointer' }}
            >
              {walletAddress ? (
                <>
                  {profile ? (
                    <span className="gc-chip__avatar gc-chip__avatar--img"><Avatar index={profile.avatar} size={26} /></span>
                  ) : (
                    <span className="gc-chip__avatar"><Icon name="user" size={16} /></span>
                  )}
                  {profile ? `@${profile.name}` : shortenAddress(walletAddress)}
                  <Icon name="chevronDown" size={16} />
                </>
              ) : t.connectWallet}
            </button>

            {walletMenuOpen && walletAddress && (
              <div
                className="gc-card"
                style={{
                  position: 'absolute',
                  right: 0,
                  top: 'calc(100% + 8px)',
                  width: '220px',
                  zIndex: 50,
                  padding: '10px 12px',
                  textAlign: 'left',
                }}
              >
                <div className="gc-lab" style={{ color: '#666', marginBottom: '4px' }}>
                  {t.connectedWallet}
                </div>
                <div className="gc-copyrow" style={{ marginBottom: '8px' }}>
                  <span id="nav-wallet-addr-2" className="gc-copyrow__addr" style={{ fontSize: '11px' }}>{walletAddress}</span>
                  <CopyButton text={walletAddress} selectTarget={() => document.getElementById('nav-wallet-addr-2')} />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onDisconnectWallet();
                    setWalletMenuOpen(false);
                  }}
                  className="gc-btn gc-btn--white gc-hit"
                  style={{ height: '34px', fontSize: '12px' }}
                >
                  {t.disconnect}
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* ── Mobile Bottom Pill Nav (below 900px) ── */}
      <nav
        className="gc-mobile-only gc-nav"
        aria-label="Main Navigation Mobile"
        style={{
          position: 'sticky',
          bottom: '10px',
          zIndex: 40,
          marginTop: 'auto',
        }}
      >
        {tabs.map((tab) => {
          const isActive = currentTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => onSelectTab(tab.key)}
              className={`gc-nav__item gc-hit ${isActive ? 'gc-nav__item--on' : ''}`}
              aria-current={isActive ? 'page' : undefined}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>
    </>
  );
};
export { ROUTER_ADDRESS, BLOCKSCOUT_URL };
