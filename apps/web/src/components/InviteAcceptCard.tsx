import React, { useEffect, useState } from 'react';
import { acceptInvite, inviteHandled, savedReferral, WELCOME_G, type AcceptResult } from '../lib/referral';
import { getWalletProvider, hasInjectedWallet } from '../lib/router';
import { getWalletLink, openWalletApp } from '../lib/walletLink';
import { reportIssue } from '../lib/diag';
import { reportInviteSignIn, reportInviteStep } from '../lib/inviteSteps';

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/**
 * Someone opened a friend's invite link. They accept it with a free signature from their own wallet, which proves it
 * was their choice (nobody else can sign up their wallet under a link). Shown until it is accepted or does not apply.
 */
export const InviteAcceptCard: React.FC<{
  wallet: string;
  accept?: (wallet: string) => Promise<AcceptResult>;
}> = ({ wallet, accept }) => {
  const ref = savedReferral(wallet);
  const [hidden, setHidden] = useState(() => !ref || inviteHandled(wallet));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const waiting = !hidden && !!ref;
  useEffect(() => {
    if (waiting) reportInviteSignIn(wallet);
  }, [waiting, wallet]);
  if (hidden || !ref) return null;
  const walletLink = !hasInjectedWallet() ? getWalletLink() : null;

  const go = async () => {
    setBusy(true);
    setNote(null);
    try {
      const provider = getWalletProvider();
      const out = accept ? await accept(wallet) : provider ? await acceptInvite(wallet, provider) : 'failed';
      if (out === 'joined_bonus') {
        setNote('Invite accepted. Claim your free G$ on 3 days to get your bonus.');
      } else if (out === 'joined' || out === 'already') {
        setNote(
          WELCOME_G > 0
            ? `Invite accepted. Verify and claim free G$ to get ${WELCOME_G.toLocaleString('en-US')} G$. Your friend gets a reward too.`
            : 'Invite accepted. Verify and claim free G$, and your friend gets a reward.',
        );
      } else if (out === 'not_new') {
        setNote('This invite is for people new to GoodCash. You can still use everything in GoodCash as normal.');
      } else if (out === 'blocked') {
        setNote('This invite link no longer works. Ask your friend for a new one. You can still use everything in GoodCash as normal.');
      } else if (out === 'ended') {
        setNote('The invite rewards have ended. You can still use everything in GoodCash as normal.');
      } else {
        reportIssue('invite_accept_failed', new Error('server said no'));
        setNote('We could not accept the invite right now. Please try again.');
      }
      if (out !== 'failed') setTimeout(() => setHidden(true), 6000);
    } catch (e) {
      const code = (e as { code?: number | string })?.code;
      const cancelled = code === 4001 || /reject|denied|cancel/i.test(String((e as Error)?.message));
      if (cancelled || code === 'WALLET_TIMEOUT') reportInviteStep(wallet, 'join', cancelled ? 'cancelled' : 'no_answer');
      if (!cancelled) reportIssue('invite_accept_failed', e);
      setNote(
        cancelled
          ? 'You cancelled in your wallet. Tap Accept to try again.'
          : code === 'WALLET_TIMEOUT'
            ? 'Your wallet did not answer. Open your wallet app, then tap Accept again.'
            : 'We could not accept the invite right now. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="gc-card gc-card--ye gc-claim" data-testid="invite-accept">
      <div className="gc-claim__text">
        <div className="gc-lab">A friend invited you</div>
        <div className="gc-sm" style={{ marginTop: 2 }} aria-live="polite">
          {note ?? (
            <>
              Accept the invite from <b>{short(ref)}</b>, then verify with GoodDollar and claim your free G$ in GoodCash.{WELCOME_G > 0 ? ` You get G$ ${WELCOME_G.toLocaleString('en-US')} once you do.` : ''} Your wallet signs a free message. No money is sent.
            </>
          )}
        </div>
      </div>
      {!note?.startsWith('Invite accepted') && !note?.startsWith('This invite') && !note?.startsWith('The invite') && !note?.startsWith('This invite link') && (
        busy && walletLink ? (
          // On a phone the wallet app does not open by itself: a tap here opens it to sign
          <button type="button" className="gc-btn gc-btn--white gc-hit gc-claim__btn" onClick={openWalletApp} aria-busy="true">
            Open {walletLink.name} to sign
          </button>
        ) : (
          <button type="button" className="gc-btn gc-btn--white gc-hit gc-claim__btn" onClick={() => void go()} disabled={busy} aria-busy={busy}>
            {busy ? 'Check wallet…' : 'Accept'}
          </button>
        )
      )}
    </div>
  );
};
