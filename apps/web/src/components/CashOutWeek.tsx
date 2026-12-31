import React, { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { Icon } from './Icon';
import { askCashOutFee, fetchBonus, type BonusState, type CashOutFeeOutcome } from '../lib/cashOutWeek';
import { reportIssue } from '../lib/diag';
import { signedInWithEmail } from '../lib/router';

type Phase = 'ask' | 'signing' | 'sending' | 'done' | 'problem';

const PROBLEM: Partial<Record<CashOutFeeOutcome | 'cancel' | 'slow' | 'not_connected', string>> = {
  already: "You've had today's free fee. Try again tomorrow, or add a little CELO.",
  not_verified: 'The free fee is for verified people. Verify with GoodDollar, or add CELO.',
  low_balance: 'You need the cash out minimum in G$ first.',
  ended: 'Cash Out Week has ended. Add a little CELO to cash out.',
  off: 'The free network fee is not available right now. Add a little CELO to cash out.',
  empty: "Today's free fees are used up. Try tomorrow, or add CELO.",
  busy: 'GoodCash is sending another network fee. Please try again in a moment.',
  cancel: 'You cancelled. Tap Get the network fee to try again.',
  slow: 'Your fee is on its way. Wait a minute, then tap Cash out.',
  error: "That didn't work. Nothing was taken. Try again.",
  not_connected: "Your wallet isn't connected. Sign out and sign in again.",
};

export interface FreeFeeDeps {
  ask: (wallet: string) => Promise<CashOutFeeOutcome>;
  /** Resolves true once the wallet holds enough CELO to cash out */
  waitForCelo: () => Promise<boolean>;
}

/**
 * "We pay your network fee" (Cash Out Week, board CashOutWeek frames 2 and 3). One free signature, GoodCash sends a
 * little CELO to the customer's own wallet, then Cash out opens as normal.
 */
export const FreeFeeModal: React.FC<{ wallet: string; deps: FreeFeeDeps; onCashOut: () => void; onFeeIn?: () => void; onAddCelo?: () => void; onClose: () => void; continueLabel?: string }> = ({ wallet, deps, onCashOut, onFeeIn, onAddCelo, onClose, continueLabel = 'Cash out now' }) => {
  const [phase, setPhase] = useState<Phase>('ask');
  const [problem, setProblem] = useState<string | null>(null);

  const go = async () => {
    setProblem(null);
    setPhase('signing');
    try {
      const outcome = await deps.ask(wallet);
      if (outcome !== 'sent' && outcome !== 'enough') {
        setProblem(PROBLEM[outcome] ?? PROBLEM.error ?? null);
        setPhase('problem');
        return;
      }
      setPhase('sending');
      if (!(await deps.waitForCelo())) {
        setProblem(PROBLEM.slow ?? null);
        setPhase('problem');
        return;
      }
      setPhase('done');
    } catch (e) {
      const err = e as { code?: number; message?: string; cause?: { code?: number } } | null;
      const cancelled = err?.code === 4001 || err?.cause?.code === 4001 || /user rejected|user denied|rejected the request|cancel/i.test(err?.message ?? '');
      // Before the request reaches GoodCash: say what to do, and log it (the server never sees these)
      if (!cancelled) reportIssue('free_fee_failed', e);
      const short = `${wallet.slice(0, 6)}…${wallet.slice(-4)}`;
      setProblem(
        cancelled
          ? PROBLEM.cancel ?? null
          : err?.message === 'WRONG_ACCOUNT'
            ? `Your wallet has a different account open. Switch to ${short}.`
            : err?.message === 'NO_WALLET'
              ? PROBLEM.not_connected ?? null
              : PROBLEM.error ?? null,
      );
      setPhase('problem');
    }
  };

  const busy = phase === 'signing' || phase === 'sending';
  // Once the fee is in, carry on to Cash out by itself (no extra tap); the button stays for anyone faster
  useEffect(() => {
    if (phase !== 'done') return;
    onFeeIn?.();
    const t = setTimeout(onCashOut, 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  if (phase === 'done') {
    return (
      <Modal label="Your network fee is in" title="Your network fee is in" onClose={onClose} size="sm" z={70}
        icon={<span className="gc-week__ic gc-week__ic--ok"><Icon name="check" size={26} /></span>}
        footer={<button type="button" className="gc-btn gc-hit w-full" onClick={onCashOut}>{continueLabel}</button>}>
        <p className="gc-week__p">CELO sent. You're ready to cash out.</p>
      </Modal>
    );
  }

  return (
    <Modal label="We pay your network fee" title="We pay your network fee" onClose={busy ? () => undefined : onClose} size="sm" z={70}
      icon={<span className="gc-week__ic"><Icon name="flash" size={26} /></span>}
      footer={
        <div className="gc-week__foot">
          <button type="button" className="gc-btn gc-hit w-full" onClick={() => void go()} disabled={busy} aria-busy={busy}>
            {phase === 'signing' ? (signedInWithEmail() ? 'Getting the network fee…' : 'Confirm in your wallet') : phase === 'sending' ? 'Sending the network fee…' : 'Get the network fee'}
          </button>
          {onAddCelo && !busy && (
            <button type="button" className="gc-btn gc-week__ghost gc-hit w-full" onClick={onAddCelo}>Add CELO myself</button>
          )}
        </div>
      }>
      <p className="gc-week__p">You need a little CELO for the network fee. We send it free.</p>
      <div className="gc-week__rows">
        <div><span>Network fee</span><b>Free</b></div>
        <div><span>What you do</span><b>{signedInWithEmail() ? 'Tap once' : 'Sign once in your wallet'}</b></div>
        {!signedInWithEmail() && <div><span>Signing costs</span><b>Nothing</b></div>}
      </div>
      {problem && <div className="gc-week__problem" role="alert">{problem}</div>}
      <p className="gc-week__fine">Verified people only, once each.</p>
    </Modal>
  );
};

const BONUS_TEXT: Record<Exclude<BonusState, 'none'>, { title: string; sub: string; tag?: { text: string; kind: 'go' | 'wait' | 'paid' } }> = {
  offer: { title: '₦300 bonus on your first cash out', sub: 'Until 15 Dec, one per person. Paid in G$.' },
  pending: { title: 'Your ₦300 bonus is on its way', sub: 'Paid in G$ soon after your naira.', tag: { text: 'Processing', kind: 'wait' } },
  paid: { title: 'Your ₦300 bonus is in your wallet', sub: 'Thank you for cashing out with GoodCash.', tag: { text: 'Paid', kind: 'paid' } },
};

/** The bonus state for a wallet, read again every minute and whenever `refreshKey` changes. */
export function useBonus(wallet: string | null, refreshKey?: unknown, load: (wallet: string) => Promise<BonusState> = fetchBonus): BonusState {
  const [state, setState] = useState<BonusState>('none');
  useEffect(() => {
    if (!wallet) {
      setState('none');
      return;
    }
    let alive = true;
    const read = () => void load(wallet).then((s) => alive && setState(s));
    read();
    const iv = setInterval(read, 60_000);
    return () => {
      alive = false;
      clearInterval(iv);
    };
  }, [wallet, refreshKey, load]);
  return state;
}

/** The first cash out bonus row on Home (board CashOutWeek). The offer is a button that opens Cash out. */
export const BonusRow: React.FC<{ state: BonusState; onCashOut?: () => void }> = ({ state, onCashOut }) => {
  if (state === 'none') return null;
  const t = BONUS_TEXT[state];
  const body = (
    <>
      <span className="gc-saved__ic"><Icon name="gift" size={22} /></span>
      <span className="gc-bonusrow__text">
        <b>{t.title}</b>
        <span>{t.sub}</span>
      </span>
      {t.tag && <span className={`gc-bonusrow__tag gc-bonusrow__tag--${t.tag.kind}`}>{t.tag.text}</span>}
      {state === 'offer' && onCashOut && <span className="gc-bonusrow__go" aria-hidden="true"><Icon name="arrowRight" size={20} /></span>}
    </>
  );
  if (state === 'offer' && onCashOut) {
    return <button type="button" className="gc-bonusrow gc-bonusrow--btn gc-hit" data-testid="bonus-row" onClick={onCashOut}>{body}</button>;
  }
  return <div className="gc-bonusrow" data-testid="bonus-row" role="status">{body}</div>;
};
