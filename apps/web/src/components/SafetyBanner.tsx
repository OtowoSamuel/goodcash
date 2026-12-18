import React, { useState } from 'react';
import type { Language } from '../lib/i18n';
import { getTranslations } from '../lib/i18n';
import { ROUTER_V2 } from '@goodcash/core';
import { ROUTER_V2_ADDRESS } from '../lib/router';

interface SafetyBannerProps {
  language: Language;
}

/** The contract customers use: the one-tap router, owned by the GoodCash Safe. */
export const ROUTER_ADDRESS: string = ROUTER_V2_ADDRESS ?? ROUTER_V2;
export const SHORT_ROUTER_ADDRESS = `${ROUTER_ADDRESS.slice(0, 6)}…${ROUTER_ADDRESS.slice(-4)}`;
export const BLOCKSCOUT_URL = `https://celo.blockscout.com/address/${ROUTER_ADDRESS}`;

export const SafetyBanner: React.FC<SafetyBannerProps> = ({ language }) => {
  const [isDismissed, setIsDismissed] = useState(false);
  const t = getTranslations(language);

  if (isDismissed) return null;

  return (
    <aside aria-label="Security Notice" style={{ width: '100%' }}>
      <div
        className="gc-note"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
        }}
      >
        <span>
          {t.staySafeText}{' '}
          <a
            href={BLOCKSCOUT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="gc-inter"
            style={{ color: 'var(--gc-pu)', textDecoration: 'underline' }}
          >
            Contract {SHORT_ROUTER_ADDRESS} ↗
          </a>
        </span>
        <button
          type="button"
          onClick={() => setIsDismissed(true)}
          aria-label="Dismiss safety notice"
          className="gc-hit"
          style={{
            background: 'transparent',
            border: 'none',
            font: '800 13px Inter',
            cursor: 'pointer',
            padding: '2px 6px',
            color: '#111',
            flex: 'none',
          }}
        >
          ✕
        </button>
      </div>
    </aside>
  );
};
