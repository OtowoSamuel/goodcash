import React, { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { fetchReferralSummary, inviteLink, type ReferralSummary } from '../lib/referral';
import { fetchPaycrestRate, getCashoutRate } from '../lib/rate';
import { VoteNudge } from './VoteNudge';
import { InviteRewards } from './InviteRewards';
import { loadInvite, useInvite } from '../lib/invite';

const g = (n: number) => `G$ ${Math.round(n).toLocaleString('en-US')}`;
/** Rounded to the nearest ₦100 so it reads as the estimate it is */
const aboutNaira = (n: number) => `₦${(Math.round(n / 100) * 100).toLocaleString('en-US')}`;

/** Share GoodCash: the customer's own link and, while friend rewards run, what they earn and how their friends are doing. Never promises a reward before the server says rewards are open. */
const ShareLink: React.FC<{ wallet: string; onClose: () => void; onVote?: () => void }> = ({ wallet, onClose, onVote }) => {
  const [info, setInfo] = useState<ReferralSummary | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [ngnPerUsdt, setNgnPerUsdt] = useState<number | null>(null);
  const link = inviteLink(wallet);

  useEffect(() => {
    let alive = true;
    fetchReferralSummary(wallet).then((s) => alive && setInfo(s)).catch(() => alive && setFailed(true));
    fetchPaycrestRate().then((r) => alive && setNgnPerUsdt(r)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [wallet]);

  const rewardNaira = info && ngnPerUsdt ? getCashoutRate(info.rewardG, undefined, ngnPerUsdt).netNaira : NaN;
  const reward = info ? `${g(info.rewardG)}${Number.isFinite(rewardNaira) ? ` (${aboutNaira(rewardNaira)})` : ''}` : '';

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // The link is also on screen to copy by hand
    }
  };
  const share = async () => {
    const text = 'Get free G$ every day with GoodDollar and cash it out to your bank with GoodCash. Start with my link:';
    try {
      if (navigator.share) await navigator.share({ text, url: link });
      else await copy();
    } catch {
      // The person closed the share sheet: nothing to do
    }
  };

  return (
    <Modal
      label="Invite friends"
      title="Invite friends"
      onClose={onClose}
      z={70}
      tone="white"
      footer={
        <button type="button" className="gc-btn gc-hit" onClick={() => void share()}>
          Share my link
        </button>
      }
    >
      <div className="gc-note" >
        {info && !info.open ? (
          <>
            <b>Friend rewards have ended.</b> Your link still works.
          </>
        ) : info ? (
          <>
            <b>Bring {info.perFriends} friends, get {reward}.</b> For every {info.perFriends} friends who join with your link, we send you{' '}
            {g(info.rewardG)} automatically. You can cash it out to your bank. Nobody pays anything.
            {info.welcomeG ? ` Each friend who counts gets ${g(info.welcomeG)} too.` : ''}
          </>
        ) : (
          <>
            Send friends your link to GoodCash.
          </>
        )}
      </div>

      {info?.open && (
        <div className="gc-sm" style={{ marginTop: 12 }}>
          <div style={{ fontWeight: 800, marginBottom: 4 }}>A friend counts when they</div>
          <ol style={{ paddingLeft: 18, margin: 0 }}>
            <li>open your link and connect their wallet in GoodCash,</li>
            <li>are verified with GoodDollar (already verified is fine), and</li>
            <li>claim their free G$ in GoodCash (the Claim button on Home).</li>
          </ol>
          <div style={{ marginTop: 6 }}>
            Friends who used GoodCash before they opened your link do not count. Each person counts once.
          </div>
          <div style={{ marginTop: 6 }}>
            Support GoodCash by voting for us, and ask your friends to vote too (Help, then Vote for GoodCash). It's free.
          </div>
        </div>
      )}

      {onVote && <div style={{ marginTop: 12 }}><VoteNudge wallet={wallet} onVote={onVote} /></div>}

      <div className="gc-sm" style={{ marginTop: 12, marginBottom: 4, fontWeight: 800 }}>Your link</div>
      <div className="gc-note gc-copyrow gc-linkrow">
        <span className="gc-linkrow__link" style={{ userSelect: 'all' }} title={link}>{link}</span>
        <button type="button" className="gc-copybtn gc-hit" aria-label="Copy your link" onClick={() => void copy()}>
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>

      {info && (
        <div className="gc-sm" style={{ marginTop: 14 }} aria-live="polite">
          {!info.verified && (
            <div className="gc-note" style={{ marginBottom: 8 }}>
              Verify your own wallet with GoodDollar so your friends can count for you.
            </div>
          )}
          <div style={{ marginBottom: 6 }}>
            Friends who counted: <b>{info.friends}</b>
            {info.maxFriends !== null ? ` of ${info.maxFriends}` : ''}
            {info.maxFriends !== null && info.friends >= info.maxFriends ? ' (the most in this round)' : ''}
          </div>
          {info.waiting > 0 && (
            <div style={{ marginBottom: 6 }}>
              Joined, still to verify and claim: <b>{info.waiting}</b>
            </div>
          )}
          {info.paidG > 0 && (
            <div style={{ marginBottom: 6 }}>
              Sent to your wallet: <b>{g(info.paidG)}</b>
            </div>
          )}
          {info.pendingG > 0 && (
            <div style={{ marginBottom: 6 }}>
              Processing: <b>{g(info.pendingG)}</b>. It usually arrives within a day.
            </div>
          )}
        </div>
      )}
      {failed && <div className="gc-sm" style={{ marginTop: 12 }}>We could not load your numbers right now. Your link still works.</div>}
      {info?.open && (
        <div className="gc-sm" style={{ marginTop: 12, opacity: 0.8 }}>
          {info.maxFriends !== null ? `Up to ${info.maxFriends} friends each. ` : 'No limit on friends. '}Rewards run until {new Date(info.endsAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })} or
          until the reward budget is used up.
        </div>
      )}
    </Modal>
  );
};

/**
 * Invite friends: the rewards screen while that round runs (or has run out), otherwise just the person's own link.
 * It waits for the answer when Home does not have it yet, so the wrong screen never shows first.
 */
export const InviteModal: React.FC<{ wallet: string; onClose: () => void; onVote?: () => void }> = (props) => {
  const { wallet } = props;
  const invite = useInvite(wallet);
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    let alive = true;
    void loadInvite(wallet).then(() => alive && setAsked(true));
    return () => {
      alive = false;
    };
  }, [wallet]);
  if (invite) return <InviteRewards wallet={wallet} invite={invite} onClose={props.onClose} onVote={props.onVote} />;
  if (invite === undefined && !asked) {
    return (
      <Modal label="Invite friends" title="Invite friends" onClose={props.onClose} z={70} tone="white">
        <div className="gc-sm" role="status" style={{ padding: '24px 0', textAlign: 'center' }}>Loading…</div>
      </Modal>
    );
  }
  return <ShareLink {...props} />;
};
