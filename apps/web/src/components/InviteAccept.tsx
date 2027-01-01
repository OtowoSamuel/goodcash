import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Icon, type IconName } from './Icon';
import { avatarUrl, fetchPublicProfile } from '../lib/profile';
import { acceptInvite, inviteHandled, savedReferral, type AcceptResult } from '../lib/referral';
import { getWalletProvider, signedInWithEmail } from '../lib/router';
import { getWalletLink, openWalletApp } from '../lib/walletLink';
import { startGoodDollarVerification, type VerifyIntent } from '../lib/goodid';
import { reportInviteSignIn, reportInviteStep } from '../lib/inviteSteps';
import { useInvite } from '../lib/invite';
import { readBallot } from '../lib/vote';
import { reportIssue } from '../lib/diag';

/**
 * Accepting a friend's invite (board "Accept screen", 1 Jan 2027): its own screen right after sign-in, and again before
 * Verify or Claim. Someone signed in with email taps once: their wallet signs by itself, so they never hear about a
 * wallet. Someone with a wallet app sees where to approve, with Try again there from the start.
 */

export interface Friend { name: string | null; avatar: number }

const SEEN_KEY = 'goodcash_ref_seen';
const EMAIL_WAIT_MS = 30_000;

const DUNE_A = 'M0 80 C80 30 150 20 195 50 S310 130 390 80 C470 30 540 20 585 50 S700 130 780 80 L780 200 L0 200 Z';
const DUNE_B = 'M0 60 C65 40 130 30 195 45 S325 80 390 60 C455 40 520 30 585 45 S715 80 780 60 L780 200 L0 200 Z';

/** The invite waiting for this wallet. `from` is who sent it; `open` is false once rewards have ended. Null when there is nothing to accept. */
export function useFriendInvite(wallet: string | null, find: typeof fetchPublicProfile = fetchPublicProfile): { from: Friend; open: boolean; need: number; done: () => void } | null {
  const round = useInvite(wallet);
  const ref = wallet ? savedReferral(wallet) : null;
  const [doneFor, setDoneFor] = useState<string | null>(null);
  const waiting = !!wallet && !!ref && doneFor !== wallet && !inviteHandled(wallet);
  const [from, setFrom] = useState<{ ref: string; who: Friend } | null>(null);
  useEffect(() => {
    if (waiting && wallet) reportInviteSignIn(wallet);
  }, [waiting, wallet]);
  useEffect(() => {
    if (!waiting || !ref) return;
    let alive = true;
    // The name is nice to have: with no answer in 4 seconds the screen says "A friend invited you"
    void Promise.race([find(ref), new Promise<null>((r) => setTimeout(() => r(null), 4000))]).then((p) => alive && setFrom({ ref, who: p ?? { name: null, avatar: 5 } }));
    return () => { alive = false; };
  }, [waiting, ref, find]);
  const done = useCallback(() => setDoneFor(wallet), [wallet]);
  if (!waiting || !round || from?.ref !== ref) return null;
  return { from: from.who, open: round.state === 'open', need: round.need, done };
}

/** Once rewards have ended the screen has nothing to accept, so it shows one time only */
export const endedSeen = (): boolean => { try { return localStorage.getItem(SEEN_KEY) === '1'; } catch { return true; } };
const markEndedSeen = () => { try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* it may show again */ } };

const invitedBy = (from: Friend) => `${from.name ? `@${from.name}` : 'A friend'} invited you`;

/** On Home while the invite waits, for someone who closed the screen */
export const InviteAcceptRow: React.FC<{ from: Friend; onOpen: () => void }> = ({ from, onOpen }) => (
  <div className="gc-card gc-card--ye gc-claim" data-testid="invite-accept">
    <div className="gc-claim__text">
      <div className="gc-lab">{invitedBy(from)}</div>
      <div className="gc-sm" style={{ marginTop: 2 }}>Accept it to get your bonus</div>
    </div>
    <button type="button" className="gc-btn gc-btn--white gc-hit gc-claim__btn" onClick={onOpen}>Accept</button>
  </div>
);

const Row: React.FC<{ icon: IconName; className?: string; children: React.ReactNode }> = ({ icon, className, children }) => (
  <li className={className}><i aria-hidden="true"><Icon name={icon} size={18} /></i>{children}</li>
);

type Phase = 'ask' | 'accepting' | 'in' | 'not_new' | 'blocked' | 'ended';
const SORRY: Record<'not_new' | 'blocked' | 'ended', [React.ReactNode, string]> = {
  not_new: [<>This invite is for<br />new people.</>, 'You can still use everything in GoodCash as normal.'],
  blocked: [<>This link no<br />longer works.</>, 'Ask your friend for a new one. You can still use everything in GoodCash as normal.'],
  ended: [<>Invite rewards<br />have ended.</>, 'You can still claim free G$ every day and cash it out to your bank.'],
};

export interface InviteAcceptProps {
  wallet: string;
  from: Friend;
  /** The customer's own picture, for "You're in" */
  myAvatar: number;
  /** False once rewards have ended: nothing to accept and no bonus is promised */
  open: boolean;
  need: number;
  verified: boolean;
  /** What they were doing, so GoodDollar brings them back to it */
  intent: VerifyIntent;
  voteOpen: boolean;
  onVote: () => void;
  onAccepted: () => void;
  /** Closed with the X, or nothing left to do here */
  onClose: () => void;
  /** Verified already: claim now. Null when today's G$ cannot be claimed */
  onClaim: (() => void) | null;
  accept?: (wallet: string) => Promise<AcceptResult>;
  verify?: (wallet: string, intent: VerifyIntent) => Promise<void>;
  ballotOf?: typeof readBallot;
  email?: boolean;
}

const acceptLive = async (wallet: string): Promise<AcceptResult> => {
  const provider = getWalletProvider();
  return provider ? acceptInvite(wallet, provider) : 'failed';
};

export const InviteAcceptScreen: React.FC<InviteAcceptProps> = ({ wallet, from, myAvatar, open, need, verified, intent, voteOpen, onVote, onAccepted, onClose, onClaim, accept = acceptLive, verify = startGoodDollarVerification, ballotOf = readBallot, email = signedInWithEmail() }) => {
  const [phase, setPhase] = useState<Phase>('ask');
  const [verifying, setVerifying] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [vote, setVote] = useState<'ask' | 'done' | 'off'>('ask');
  // Try again starts a new try while the old one may still be open in the wallet. Any yes counts; only the newest can fail
  const tries = useRef(0);
  const settled = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { if (!open) markEndedSeen(); }, [open]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !voteOpen) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, voteOpen]);
  useEffect(() => {
    if (voteOpen || phase !== 'in') return;
    let on = true;
    ballotOf(wallet).then((b) => on && setVote(b.mine > 0 ? 'done' : b.active ? 'ask' : 'off')).catch(() => undefined);
    return () => { on = false; };
  }, [wallet, voteOpen, phase, ballotOf]);

  const goAccept = async () => {
    const mine = ++tries.current;
    const fail = (text: string) => { if (alive.current && !settled.current && mine === tries.current) { setProblem(text); setPhase('ask'); } };
    setProblem(null);
    setPhase('accepting');
    // An email wallet answers in a moment, so a long silence means the internet: offer another go
    const slow = email ? setTimeout(() => fail("That didn't work. Check your internet and try again."), EMAIL_WAIT_MS) : undefined;
    try {
      const out = await accept(wallet);
      if (out === 'failed') {
        reportIssue('invite_accept_failed', new Error('server said no'));
        return fail("That didn't work. Check your internet and try again.");
      }
      if (settled.current) return;
      settled.current = true;
      onAccepted();
      if (alive.current) setPhase(out === 'not_new' || out === 'blocked' || out === 'ended' ? out : 'in');
    } catch (e) {
      const code = (e as { code?: number | string })?.code;
      if (code === -32002) return; // the first request is still open in the wallet: keep waiting for it
      const cancelled = code === 4001 || /reject|denied|cancel/i.test(String((e as Error)?.message));
      if (!settled.current && mine === tries.current && (cancelled || code === 'WALLET_TIMEOUT')) reportInviteStep(wallet, 'join', cancelled ? 'cancelled' : 'no_answer');
      if (!cancelled) reportIssue('invite_accept_failed', e);
      fail(cancelled ? 'You cancelled. Tap Try again to accept.' : code === 'WALLET_TIMEOUT' && !email ? "Your wallet didn't answer. Open it, then try again." : "That didn't work. Check your internet and try again.");
    } finally {
      clearTimeout(slow);
    }
  };

  const goVerify = async () => {
    const mine = ++tries.current;
    setProblem(null);
    setVerifying(true);
    try {
      await verify(wallet, intent); // leaves for GoodDollar when it works
    } catch (e) {
      if (!alive.current || mine !== tries.current || (e as { code?: number })?.code === -32002) return;
      const message = String((e as Error)?.message);
      setVerifying(false);
      setProblem(message === 'WRONG_ACCOUNT' ? 'Your wallet has a different account open. Switch to the one GoodCash shows.' : (e as { code?: number })?.code === 4001 || /reject|denied|cancel/i.test(message) ? 'You cancelled. Tap the button to try again.' : "That didn't work. Check your internet and try again.");
    }
  };

  const link = getWalletLink();
  const inWallet = !email && (phase === 'accepting' || verifying);
  const sorry = phase === 'not_new' || phase === 'blocked' || phase === 'ended' ? SORRY[phase] : null;
  const isIn = phase === 'in';
  const free = <small>It's free. No money leaves your wallet.</small>;
  const face = (n: number) => <img src={avatarUrl(n)} alt="" />;

  const title = inWallet ? <>Approve it in<br />your wallet.</>
    : sorry ? sorry[0]
    : isIn ? <>You're in.<br />{!verified ? 'Now verify.' : onClaim ? 'Now claim.' : 'Claim tomorrow.'}</>
    : open ? <>Claim G$ for {need} days.<br />Get a bonus.</>
    : <>Claim free G$<br />every day.</>;
  const over = inWallet ? 'Almost there' : isIn ? `You and ${from.name ? `@${from.name}` : 'your friend'}` : invitedBy(from);
  const verifyButton = <button type="button" className="gc-btn gc-hit" disabled={verifying} aria-busy={verifying} onClick={() => void goVerify()}>{verifying ? 'Opening GoodDollar…' : 'Verify with GoodDollar'}</button>;
  const note = (text: string) => (problem ? <small className="gc-acc__bad" role="alert">{problem}</small> : <small>{text}</small>);
  const next = !verified
    ? <>{verifyButton}{note("It's a quick face check. Then you come back here.")}</>
    : onClaim
      ? <><button type="button" className="gc-btn gc-hit" onClick={onClaim}>Claim free G$</button><small>It's free, every day.</small></>
      : <><button type="button" className="gc-btn gc-hit" onClick={onClose}>Done</button><small>You can claim again every day.</small></>;

  return (
    <div className="gc gc-modal-backdrop gc-acc__back" style={{ zIndex: 60 }} role="dialog" aria-modal="true" aria-label="Your invite">
      <div className="gc-acc">
        <div className="gc-inv__hero gc-acc__top">
          <button type="button" className="gc-acc__x gc-hit" aria-label="Close" onClick={onClose}><Icon name="close" size={20} /></button>
          <div className={`gc-acc__face${phase === 'accepting' || verifying ? ' is-wait' : ''}${isIn && !inWallet ? ' is-two' : ''}`} aria-hidden="true">
            {face(from.avatar)}
            {isIn && !inWallet && <>{face(myAvatar)}<em><Icon name="check" size={20} /></em></>}
            {(phase === 'accepting' || inWallet) && <svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="48" /><circle cx="50" cy="50" r="48" /></svg>}
          </div>
          <p>{over}</p>
          <h2 aria-live="polite">{title}</h2>
          <svg className="gc-inv__dunes" viewBox="0 0 780 200" preserveAspectRatio="none" aria-hidden="true"><path d={DUNE_A} fill="#7145d2" /><path d={DUNE_B} fill="#8463e8" /></svg>
        </div>
        <div className="gc-acc__body">
          {sorry ? <p className="gc-acc__sorry">{sorry[1]}</p> : (
            <ol className="gc-inv__path">
              {inWallet ? (
                <>
                  <Row icon="send"><span>{link ? 'Open your wallet app' : 'Look for your wallet window'}</span></Row>
                  <Row icon="check"><span>Approve the free message</span></Row>
                  {link && <Row icon="arrowRight"><span>Come back to GoodCash</span></Row>}
                </>
              ) : isIn ? (
                <>
                  <Row icon="check" className="is-end gc-acc__done"><span>Invite accepted</span></Row>
                  {!verified && <Row icon="shield"><span>Verify with GoodDollar</span></Row>}
                  {vote !== 'off' && (
                    <li className={vote === 'done' ? 'is-voted' : undefined}>
                      <i aria-hidden="true"><Icon name={vote === 'done' ? 'check' : 'thumbsUp'} size={18} /></i>
                      <span className="gc-inv__vote"><b>Support GoodCash by voting</b><span>{vote === 'done' ? 'Thank you' : 'Optional'}</span></span>
                      {vote === 'ask' && <button type="button" className="gc-inv__remind gc-hit" onClick={onVote}>Vote</button>}
                    </li>
                  )}
                  <Row icon="coins"><span>Claim free G$ for {need} days</span></Row>
                  <Row icon="bank"><span>Join us, add your bank, get your bonus</span></Row>
                </>
              ) : open ? (
                <>
                  <Row icon="shield"><span>Verify with GoodDollar</span></Row>
                  <Row icon="coins"><span>Claim free G$ for {need} days</span></Row>
                  <Row icon="users"><span>Join us and add your bank</span></Row>
                  <Row icon="check" className="is-end"><span>Get a bonus for your first cash out</span></Row>
                </>
              ) : (
                <>
                  <Row icon="shield"><span>Verify with GoodDollar</span></Row>
                  <Row icon="coins"><span>Claim free G$ every day</span></Row>
                  <Row icon="bank" className="is-end"><span>Cash out to your bank</span></Row>
                </>
              )}
            </ol>
          )}
          {inWallet ? <div className="gc-acc__fine">{link ? 'Nothing there? Tap Try again.' : 'Wallet on your phone? Open it there.'}</div> : !sorry && !isIn && open && <div className="gc-acc__fine">New people only. While rewards last.</div>}
        </div>
        <footer className="gc-acc__foot">
          {inWallet ? (
            <>
              {link && <button type="button" className="gc-btn gc-hit" onClick={openWalletApp}>Open {link.name}</button>}
              <button type="button" className={`gc-btn gc-hit${link ? ' gc-btn--white' : ''}`} onClick={() => void (verifying ? goVerify() : goAccept())}>Try again</button>
              {free}
            </>
          ) : sorry ? <button type="button" className="gc-btn gc-hit" onClick={onClose}>Done</button>
            : isIn || !open ? next
            : phase === 'accepting' ? <><button type="button" className="gc-btn" disabled aria-busy="true">Accepting…</button><small>This takes a few seconds.</small></>
            : problem ? <><button type="button" className="gc-btn gc-hit" onClick={() => void goAccept()}>Try again</button><small className="gc-acc__bad" role="alert">{problem}</small></>
            : <><button type="button" className="gc-btn gc-hit" onClick={() => void goAccept()}>Accept</button>{email ? <small>It's free. One tap and you're in.</small> : free}</>}
        </footer>
      </div>
    </div>
  );
};
