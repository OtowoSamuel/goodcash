import { reportInviteStep } from '../lib/inviteSteps';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { VerifiedStatus } from '../lib/verified';
import {
  askClaimGas,
  canTryClaim,
  claimStartedRecently,
  clearClaimStarted,
  confirmClaim,
  friendlyClaimError,
  markClaimStarted,
  needsClaimGas,
  readClaim,
  reportClaim,
  sendClaim,
  timeUntil,
  waitForClaimGas,
  type ClaimInfo,
} from '../lib/claim';
import { signedInWithEmail } from '../lib/router';

/** One report at a time per wallet, across every copy of the card on the page, so a claim is never counted twice */
const reporting = new Set<string>();

type Step = 'idle' | 'gas' | 'wallet' | 'confirming';

export interface ClaimDeps {
  readClaim: typeof readClaim;
  needsClaimGas: typeof needsClaimGas;
  askClaimGas: typeof askClaimGas;
  waitForClaimGas: typeof waitForClaimGas;
  canTryClaim?: typeof canTryClaim;
  sendClaim: typeof sendClaim;
  confirmClaim: typeof confirmClaim;
  /** Tells GoodCash the claim happened here (referrals, stats). Optional so tests can leave it out. */
  reportClaim?: (wallet: string, hash: string | null) => Promise<boolean>;
}
const live: ClaimDeps = { readClaim, needsClaimGas, askClaimGas, waitForClaimGas, canTryClaim, sendClaim, confirmClaim, reportClaim: (w, h) => reportClaim(w, h) };

const fmt = (g: number) => g.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const STEP_TEXT: Record<Exclude<Step, 'idle'>, string> = {
  gas: 'Getting the network fee for you…',
  wallet: 'Confirm the claim in your wallet',
  confirming: 'Claiming your G$…',
};

/**
 * "Your free G$ today": the daily GoodDollar claim, inside GoodCash.
 * Verified and ready: one tap to claim. Already claimed: when the next one opens. Not verified: one step to start.
 */
export const ClaimCard: React.FC<{
  wallet: string;
  verified: VerifiedStatus;
  onVerify: () => void;
  /** Asked before a claim starts. True when something else comes first; it runs `go` afterwards */
  onBeforeClaim?: (go: () => void) => boolean;
  onClaimed?: (g: number) => void;
  onAddCelo?: () => void;
  deps?: ClaimDeps;
  /** Told whether the card is on screen (it waits hidden while verification or today's claim is still loading) */
  onShownChange?: (shown: boolean) => void;
  /** Told when the next free G$ opens once today's is claimed, else null */
  onNextClaimChange?: (nextAt: number | null) => void;
  /** How often to check the chain for the claim while the wallet is still answering (ms) */
  watchEveryMs?: number;
}> = ({ wallet, verified, onVerify, onBeforeClaim, onClaimed, onAddCelo, deps = live, onShownChange, onNextClaimChange, watchEveryMs = 2000 }) => {
  const [info, setInfo] = useState<ClaimInfo | null>(null);
  const shown = verified === 'not_verified' || (verified === 'verified' && info !== null);
  useEffect(() => {
    onShownChange?.(shown);
  }, [shown, onShownChange]);
  const [step, setStep] = useState<Step>('idle');
  const [claimedG, setClaimedG] = useState<number | null>(null);
  // Once today's free G$ is claimed, Home shows when the next one opens
  const nextClaimAt = verified === 'verified' && info && (claimedG !== null || info.readyG === 0) && info.nextAt > 0 ? info.nextAt : null;
  useEffect(() => {
    onNextClaimChange?.(nextClaimAt);
  }, [nextClaimAt, onNextClaimChange]);
  const [problem, setProblem] = useState<string | null>(null);
  const [noGas, setNoGas] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const alive = useRef(true);

  /** Counts a claim with GoodCash. No transaction: the server finds it. */
  const report = useCallback(
    async (hash: string | null) => {
      if (reporting.has(wallet)) return;
      reporting.add(wallet);
      try {
        if (await deps.reportClaim?.(wallet, hash).catch(() => false)) clearClaimStarted();
      } finally {
        reporting.delete(wallet);
      }
    },
    [wallet, deps],
  );

  const load = useCallback(async () => {
    try {
      const next = await deps.readClaim(wallet);
      if (alive.current) setInfo(next);
      // Claimed here a moment ago, but the page closed before it was counted
      if (next.readyG === 0 && claimStartedRecently(wallet)) void report(null);
    } catch {
      // The card waits quietly; the next refresh tries again
    }
  }, [wallet, deps, report]);

  useEffect(() => {
    alive.current = true;
    setInfo(null);
    setClaimedG(null);
    setProblem(null);
    if (verified === 'verified') void load();
    return () => {
      alive.current = false;
    };
  }, [verified, load]);

  // The countdown ticks; when the next claim opens, read again
  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(iv);
  }, []);
  useEffect(() => {
    if (info && info.readyG === 0 && info.nextAt > 0 && now >= info.nextAt && step === 'idle') void load();
  }, [now, info, step, load]);

  const claim = async () => {
    setProblem(null);
    setNoGas(false);
    try {
      if (await deps.needsClaimGas(wallet)) {
        setStep('gas');
        const answer = await deps.askClaimGas(wallet);
        const arrived = answer !== 'refused' && (await deps.waitForClaimGas(wallet));
        if (!arrived && !(await deps.canTryClaim?.(wallet))) {
          setNoGas(true);
          throw new Error('NO_GAS');
        }
      }
      setStep('wallet');
      markClaimStarted(wallet);
      // Some wallets take a long time to hand back the transaction, or its confirmation, after the claim has already
      // landed. So while waiting, also ask the chain whether today's G$ is still there to claim: once it is gone, the
      // claim went through and the card says so at once (no reload needed).
      const watch = watchClaimed();
      try {
        const sent = await Promise.race([deps.sendClaim(wallet).then((hash) => ({ hash })), watch.done]);
        let got = 0;
        let hash: string | null = null;
        if ('hash' in sent) {
          hash = sent.hash;
          if (alive.current) setStep('confirming');
          const confirmed = await Promise.race([deps.confirmClaim(sent.hash).then((g) => ({ g })), watch.done]);
          if ('g' in confirmed) got = confirmed.g;
        }
        void report(hash);
        finish(got);
      } catch (e) {
        // A late error (a slow node, a timeout) after the claim had landed is not a failure: check once more
        const landed = await deps.readClaim(wallet).then((r) => r.readyG === 0).catch(() => false);
        if (!landed) throw e;
        void report(null);
        finish(0);
      } finally {
        watch.stop();
      }
    } catch (e) {
      if (!alive.current) return;
      const message = friendlyClaimError(e);
      // Only a cancel is certain. After any other error the claim may still land, so keep the note
      if (message.startsWith('You cancelled')) clearClaimStarted();
      reportInviteStep(wallet, 'claim', message.startsWith('You cancelled') ? 'cancelled' : (e as Error)?.message === 'NO_GAS' ? 'no_gas' : 'failed');
      setProblem(message);
      setStep('idle');
    }
  };

  const finish = (got: number) => {
    const amount = got || info?.readyG || 0;
    if (!alive.current) return;
    setClaimedG(amount);
    setStep('idle');
    onClaimed?.(amount);
    void load();
  };

  /** Resolves once the chain shows today's free G$ as claimed. Never rejects; stop() ends it. */
  const watchClaimed = () => {
    let stopped = false;
    const done = new Promise<{ landed: true }>((resolve) => {
      const tick = async () => {
        while (!stopped) {
          await new Promise((r) => setTimeout(r, watchEveryMs));
          if (stopped) return;
          const r = await deps.readClaim(wallet).catch(() => null);
          if (!stopped && r && r.readyG === 0) return resolve({ landed: true });
        }
      };
      void tick();
    });
    return { done, stop: () => { stopped = true; } };
  };

  // One dashed card in every state. Not verified yet: an offer, not a warning; Claim opens the one-time step (Home
  // never shows a verify banner).
  if (verified === 'not_verified') {
    return (
      <div className="gc-free" data-testid="claim-card">
        <div className="gc-free__text">
          <div className="gc-free__lab">Free G$ every day</div>
          <div className="gc-free__sub">From GoodDollar, claim it here</div>
        </div>
        <button type="button" className="gc-free__btn gc-hit" onClick={onVerify}>
          Claim
        </button>
      </div>
    );
  }
  if (verified !== 'verified' || !info) return null;

  // Claimed (just now, or earlier today): one slim line, so it stops taking a big card's room once it is done
  // (board "GoodCash words and screens", 26 Dec 2026)
  if (claimedG !== null || info.readyG === 0) {
    return (
      <div className="gc-free gc-free--done gc-free--slim" data-testid="claim-card" role={claimedG !== null ? 'status' : undefined}>
        <span className="gc-free__tickc" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" /></svg></span>
        <span className="gc-free__line">
          <b>{claimedG !== null ? `+${fmt(claimedG)} G$ claimed` : 'Claimed'}</b>
          <span>{info.nextAt > 0 ? ` · next in ${timeUntil(info.nextAt, now)}` : ' · in your balance'}</span>
        </span>
      </div>
    );
  }

  // Ready to claim
  const busy = step !== 'idle';
  return (
    <div className="gc-free" data-testid="claim-card">
      <div className="gc-free__text">
        <div className="gc-free__lab">Free G$ today</div>
        <div className="gc-free__amount">+{fmt(info.readyG)} G$</div>
        {(busy || problem) && (
          <div className="gc-free__sub" aria-live="polite">
            {busy ? STEP_TEXT[step === 'wallet' && signedInWithEmail() ? 'confirming' : (step as Exclude<Step, 'idle'>)] : problem}
            {!busy && noGas && onAddCelo && (
              <>
                {' '}
                <button type="button" className="gc-linkbtn" onClick={onAddCelo}>
                  Add a little CELO
                </button>
              </>
            )}
          </div>
        )}
      </div>
      <button type="button" className="gc-free__btn gc-hit" onClick={() => { if (!onBeforeClaim?.(() => void claim())) void claim(); }} disabled={busy} aria-busy={busy}>
        {busy ? <span className="gc-claim__spin" aria-label="Working" /> : 'Claim'}
      </button>
    </div>
  );
};
