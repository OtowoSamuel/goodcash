import React, { useEffect, useState } from 'react';

/** Where the wallet came from: connected here, given by a page the browser vouches for, or only written in the link */
export type WalletSource = 'connected' | 'proven' | 'link';

type Found = { name: string; avatar: number } | null;

/** 0x1a2b3c…9f0e: the first 6 and last 4, as wallet apps show it */
export function shortWallet(w: string): string {
  return /^0x[0-9a-fA-F]{40}$/.test(w) ? `${w.slice(0, 6)}…${w.slice(-4)}` : w;
}

/**
 * Who gets the G$: the GoodCash picture and @name of the wallet, so a person recognises their own at a glance
 * (security audit 22 Dec 2026: a fake page could open the widget with its own wallet in the link).
 */
export function WalletCard({ wallet, apiBase, what, source, partnerName, confirmed, onConfirm }: {
  wallet: string;
  apiBase: string;
  what: string;
  source: WalletSource;
  /** The partner app's name, for a wallet it passed and confirmed ("Your GoodDrops wallet") */
  partnerName?: string;
  confirmed: boolean;
  onConfirm: (yes: boolean) => void;
}) {
  const [found, setFound] = useState<Found | undefined>(undefined);
  const needsTap = source === 'link';
  // Most partner users have no GoodCash profile: a wallet the partner page confirmed (or the person connected here)
  // is named after where it came from, with no warning. Only an unconfirmed wallet gets the warning.
  const plainName = source === 'proven' && partnerName ? `Your ${partnerName} wallet` : source === 'connected' ? 'Your wallet' : 'Wallet';
  useEffect(() => {
    let live = true;
    setFound(undefined);
    fetch(`${apiBase}/profile/find?wallet=${encodeURIComponent(wallet.toLowerCase())}`)
      .then(async (r) => (r.ok ? ((await r.json()) as { name?: unknown; avatar?: unknown }) : null))
      .then((d) => {
        if (!live) return;
        const name = typeof d?.name === 'string' && /^[a-z0-9]{3,20}$/.test(d.name) ? d.name : null;
        const avatar = typeof d?.avatar === 'number' && d.avatar >= 0 && d.avatar <= 10 ? d.avatar : 0;
        setFound(name ? { name, avatar } : null);
      })
      .catch(() => live && setFound(null));
    return () => {
      live = false;
    };
  }, [wallet, apiBase]);

  return (
    <div className="gcw-card" data-goodcash-arrives="">
      <span className="gcw-lab">Your {what} arrives in</span>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        {found ? (
          <img src={`https://goodcash.xyz/avatars/${found.avatar}.png`} alt="" width={44} height={44} style={{ borderRadius: '50%', flex: 'none' }} />
        ) : (
          <span aria-hidden style={{ width: 44, height: 44, borderRadius: '50%', flex: 'none', background: 'var(--gcw-highlight)' }} />
        )}
        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <b>{found ? `@${found.name}` : found === null ? plainName : '…'}</b>
          <span className="gcw-sub" style={{ fontFamily: 'ui-monospace, Menlo, monospace', margin: 0 }} title={wallet}>
            {shortWallet(wallet)}
          </span>
        </div>
      </div>
      {found === null && needsTap && <p className="gcw-note" style={{ background: '#fff1bf', color: '#6b4e00', margin: 0 }}>This wallet is new to GoodCash. Check it is yours.</p>}
      {needsTap && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, fontWeight: 700, cursor: 'pointer' }}>
          <input type="checkbox" checked={confirmed} onChange={(e) => onConfirm(e.target.checked)} style={{ width: 22, height: 22, flex: 'none' }} />
          This is my wallet
        </label>
      )}
    </div>
  );
}
