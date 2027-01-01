import React, { useEffect, useState } from 'react';
import { Icon } from './Icon';
import { readBallot } from '../lib/vote';

// The phone and laptop Home both ask at once: one read is enough for the two
const asking = new Map<string, ReturnType<typeof readBallot>>();
// What was true last time, so Invite friends opens with the ask already in place instead of it pushing in late
const last = new Map<string, boolean>();
const canAsk = (b: Awaited<ReturnType<typeof readBallot>>) => b.active && b.mine === 0;
const ballotOnce: typeof readBallot = (wallet) => {
  const now = asking.get(wallet);
  if (now) return now;
  const job = readBallot(wallet).then((b) => { last.set(wallet, canAsk(b)); return b; }).finally(() => asking.delete(wallet));
  asking.set(wallet, job);
  return job;
};

/**
 * "Support GoodCash" by voting: a small, optional ask, shown only to someone who has not given GoodCash any points yet.
 * Nothing depends on it: no reward is tied to voting. `panel` is the laptop Home card under Recent activity.
 */
export const VoteNudge: React.FC<{ wallet: string; onVote: () => void; ballotOf?: typeof readBallot; panel?: boolean }> = ({
  wallet,
  onVote,
  ballotOf = ballotOnce,
  panel = false,
}) => {
  const [show, setShow] = useState(() => last.get(wallet) ?? false);
  useEffect(() => {
    let alive = true;
    setShow(last.get(wallet) ?? false);
    ballotOf(wallet)
      .then((b) => alive && setShow(canAsk(b)))
      .catch(() => undefined); // unreadable: say nothing
    return () => {
      alive = false;
    };
  }, [wallet, ballotOf]);
  if (!show) return null;
  if (panel) {
    return (
      <section className="gc-votepanel" data-testid="vote-nudge" aria-label="Support GoodCash">
        <Icon name="thumbsUp" size={28} />
        <div>
          <b>Support GoodCash</b>
          <span>Vote for us. It's free.</span>
        </div>
        <button type="button" className="gc-btn gc-hit" onClick={onVote}>Vote</button>
      </section>
    );
  }
  return (
    <div className="gc-bonusrow gc-voterow" data-testid="vote-nudge">
      <span className="gc-saved__ic" aria-hidden="true"><Icon name="thumbsUp" size={22} /></span>
      <span className="gc-bonusrow__text">
        <b>Support GoodCash</b>
        <span>Vote for us. It's free.</span>
      </span>
      <button type="button" className="gc-voterow__btn gc-hit" onClick={onVote}>Vote</button>
    </div>
  );
};
