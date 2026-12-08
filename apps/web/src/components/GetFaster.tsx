import React, { useEffect, useState } from 'react';
import { Icon } from './Icon';
import { Modal } from './Modal';
import { countCampaignTap, fetchCampaigns, type Campaign } from '../lib/campaigns';
import { useHiddenBalance } from '../lib/hiddenBalance';

/**
 * Get G$ faster (approved board "Get G$ faster: partner campaigns", 8 Dec 2026). While someone's balance is below the
 * cash out minimum, a purple card on Home opens a screen with GoodCash's own daily claim and each partner's live
 * campaign. It goes away once they have enough, and doing a campaign is never needed to cash out.
 */

export function useCampaigns(enabled: boolean): Campaign[] {
  const [list, setList] = useState<Campaign[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void fetchCampaigns().then((c) => live && setList(c));
    return () => {
      live = false;
    };
  }, [enabled]);
  return list;
}

/** Home card (board "Get G$ faster card", option B, 8 Dec 2026): one calm white row like the app's other cards, so it
 *  never competes with Cash out. The whole row opens the screen; the small lavender pill only labels the action. */
export const GetFasterCard: React.FC<{ onOpen: () => void }> = ({ onOpen }) => (
  <button type="button" className="gc-fasterrow gc-hit" onClick={onOpen}>
    <span className="gc-fasterrow__ic"><Icon name="flash" size={18} /></span>
    <span className="gc-fasterrow__t">
      <b>Get G$ faster</b>
      <span>Earn more G$ with our partners</span>
    </span>
    <span className="gc-fasterrow__pill" aria-hidden="true">See ways</span>
  </button>
);

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

interface ModalProps {
  balanceG: number;
  minimumG: number;
  /** Where the balance stands against the cash out minimum; 'unknown' until the real balance and price are read */
  standing?: 'below' | 'ready' | 'unknown';
  campaigns: Campaign[];
  wallet: string;
  /** Opens the daily free G$ claim; the row shows only when given */
  onClaim?: () => void;
  onClose: () => void;
}

export const GetFasterModal: React.FC<ModalProps> = ({ balanceG, minimumG, standing = 'below', campaigns, wallet, onClaim, onClose }) => {
  const [hidden] = useHiddenBalance();
  const toGo = Math.max(0, Math.ceil(minimumG - balanceG));
  const pct = Math.max(0, Math.min(100, Math.round((balanceG / minimumG) * 100)));
  const fmt = (n: number) => Math.floor(n).toLocaleString('en-US');
  return (
    <Modal label="Get G$ faster" title="Get G$ faster" onClose={onClose} z={65}>
      <div className="gc-ways">
        {standing === 'ready' ? (
          <section className="gc-card gc-ways__progress" aria-label="Where you stand">
            <b>You have enough to cash out</b>
            <span className="gc-sm">Partner campaigns are a way to earn more G$.</span>
          </section>
        ) : standing === 'below' && minimumG > 0 ? (
        <section className="gc-card gc-ways__progress" aria-label="How far to go">
          <b>{hidden ? `Cash out opens at ${fmt(minimumG)} G$` : `${fmt(toGo)} G$ more and you can cash out`}</b>
          {!hidden && (
            <>
              <div className="gc-ways__bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></div>
              <span className="gc-sm">You have {fmt(balanceG)} G$ of the {fmt(minimumG)} G$ needed</span>
            </>
          )}
        </section>
        ) : null}

        {onClaim && (
          <>
            <p className="gc-ways__sec">From GoodCash</p>
            <section className="gc-ways__claim" aria-label="Daily free G$">
              <span className="gc-ways__claimbody">
                <span className="gc-ways__ic"><Icon name="gift" size={18} /></span>
                <b>Claim free G$ every day</b>
              </span>
              <button type="button" className="gc-ways__claimb gc-hit" onClick={onClaim}>Claim</button>
            </section>
          </>
        )}

        <p className="gc-ways__sec">From our partners</p>
        {campaigns.map((c) => (
          <section key={c.id} className="gc-card gc-pc" aria-label={`${c.partner} campaign`}>
            <div className="gc-pc__h">
              {c.logo ? <img className="gc-pc__logo" src={c.logo} alt="" width={36} height={36} /> : <span className="gc-pc__logo gc-pc__logo--txt" aria-hidden="true">{initials(c.partner)}</span>}
              <span className="gc-pc__who">
                <span className="gc-pc__n">{c.partner}</span>
                <span className="gc-pc__s">{c.handle}</span>
              </span>
              <span className="gc-pc__tag">Partner</span>
            </div>
            <p className="gc-pc__title">{c.title}</p>
            <p className="gc-pc__d">{c.what}</p>
            <div className="gc-pc__f">
              <span className="gc-pc__meta">
                <span className="gc-pc__get">{c.reward}</span>
                <span className="gc-pc__note">{c.note}</span>
              </span>
              <a
                className="gc-pc__open gc-hit"
                href={c.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => countCampaignTap(c.id, wallet)}
                aria-label={`Open ${c.partner} in a new tab`}
              >
                Open
                <Icon name="external" size={15} />
              </a>
            </div>
          </section>
        ))}

        <p className="gc-ways__fine">Partners run and pay for their own campaigns. You can always cash out without them.</p>
      </div>
    </Modal>
  );
};

/** Back with enough: the purple card is gone and Cash out is ready (board phone 3) */
export const ReadyCard: React.FC<{ onCashOut: () => void }> = ({ onCashOut }) => (
  <section className="gc-ready" aria-label="Ready to cash out">
    <span className="gc-ready__t">
      <Icon name="check" size={20} />
      You have enough. Cash out now.
    </span>
    <button type="button" className="gc-ready__b gc-hit" onClick={onCashOut}>Cash out to your bank</button>
  </section>
);
