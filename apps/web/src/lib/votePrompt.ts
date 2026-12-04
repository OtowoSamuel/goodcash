import { useCallback, useEffect, useRef, useState } from 'react';
import { safeStorage } from './safeStorage';
import { planVote, readBallot, type Ballot } from './vote';
import type { VerifiedStatus } from './verified';

/**
 * The small "Support GoodCash" pop-up. It is offered when someone opens GoodCash and again right after they claim
 * their free G$, but only to a verified person who has not voted for GoodCash and could vote now. Anyone who already
 * voted for GoodCash never sees it. "Not now" (or closing it) hides it for 7 days on this device for this wallet.
 * Nothing is ever voted automatically: Vote only opens the vote screen, where the person approves in their own wallet.
 */

export const VOTE_PROMPT_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;
const key = (wallet: string) => `goodcash_vote_prompt_snooze:${wallet.toLowerCase()}`;

/** Could this person vote for GoodCash right now, and have they not yet? */
export function canOfferVote(ballot: Ballot): boolean {
  if (!ballot.active) return false; // voting for GoodCash is closed
  if (ballot.mine > 0) return false; // already supports GoodCash
  // Not set up yet: the vote screen sets up their points first, so they can vote
  if (!ballot.registered) return true;
  // Set up: they need free points, and room for one more project
  return ballot.available > 0 && planVote(ballot, ballot.available).ok;
}

export function isVotePromptSnoozed(wallet: string, now: number = Date.now()): boolean {
  const until = Number(safeStorage.getItem(key(wallet)));
  return Number.isFinite(until) && until > now;
}

export function snoozeVotePrompt(wallet: string, now: number = Date.now()): void {
  safeStorage.setItem(key(wallet), String(now + VOTE_PROMPT_SNOOZE_MS));
}

type Deps = { readBallot: (wallet: string) => Promise<Ballot> };
const live: Deps = { readBallot: (w) => readBallot(w) };

/**
 * When to show the pop-up. `ready` is true only when nothing else is in the way (on Home, no other pop-up or flow
 * open); a wanted pop-up waits for that. `afterClaim()` asks again once a claim has gone through.
 */
export function useVotePrompt(
  wallet: string | null,
  verified: VerifiedStatus,
  ready: boolean,
  deps: Deps = live,
): { open: boolean; afterClaim: () => void; dismiss: () => void; accept: () => void } {
  const [wanted, setWanted] = useState(false);
  const [open, setOpen] = useState(false);
  // Shown once already in this visit for this wallet: opening GoodCash does not ask twice
  const askedOnOpen = useRef<string | null>(null);
  const shownFor = useRef<string | null>(null);

  const check = useCallback(
    async (w: string) => {
      if (isVotePromptSnoozed(w)) return;
      try {
        const ballot = await deps.readBallot(w);
        if (canOfferVote(ballot) && !isVotePromptSnoozed(w)) setWanted(true);
      } catch {
        // the chain could not be read: say nothing rather than guess
      }
    },
    [deps],
  );

  // A new wallet starts fresh
  useEffect(() => {
    setWanted(false);
    setOpen(false);
    shownFor.current = null;
  }, [wallet]);

  // Opening GoodCash: once per visit, once verification is known
  useEffect(() => {
    if (!wallet || verified !== 'verified' || askedOnOpen.current === wallet) return;
    askedOnOpen.current = wallet;
    void check(wallet);
  }, [wallet, verified, check]);

  // Show it only when nothing else is open, and only once per visit
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!wanted || !ready || open || !wallet || shownFor.current === wallet) return;
    const t = window.setTimeout(() => {
      // Another pop-up opened by a part of the app we do not track: look again shortly
      if (document.querySelector('[role="dialog"]')) {
        setTries((n) => n + 1);
        return;
      }
      shownFor.current = wallet;
      setWanted(false);
      setOpen(true);
    }, 1200);
    return () => window.clearTimeout(t);
  }, [wanted, ready, open, wallet, tries]);

  const afterClaim = useCallback(() => {
    if (!wallet || verified !== 'verified') return;
    // Claiming is a new moment: allow one more showing in this visit (still not if snoozed or already voted)
    shownFor.current = null;
    void check(wallet);
  }, [wallet, verified, check]);

  const dismiss = useCallback(() => {
    if (wallet) snoozeVotePrompt(wallet);
    setOpen(false);
  }, [wallet]);

  // Vote opens the vote screen. If they vote, the chain shows it and the pop-up never comes back; if they leave the
  // vote screen without voting, they are not asked again for 7 days either.
  const accept = useCallback(() => {
    if (wallet) snoozeVotePrompt(wallet);
    setOpen(false);
  }, [wallet]);

  return { open, afterClaim, dismiss, accept };
}
