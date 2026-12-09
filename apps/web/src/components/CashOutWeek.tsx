import React, { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { Icon } from './Icon';
import { askCashOutFee, fetchBonus, type BonusState, type CashOutFeeOutcome } from '../lib/cashOutWeek';

type Phase = 'ask' | 'signing' | 'sending' | 'done' | 'problem';

const PROBLEM: Partial<Record<CashOutFeeOutcome | 'cancel' | 'slow', string>> = {
  already: 'GoodCash has already sent you the network fee once. Add a little CELO to cash out.',
  not_verified: 'The free network fee is for GoodDollar-verified people. Verify once with GoodDollar, or add a little CELO.',
  low_balance: 'Your G$ does not cover the cash out minimum yet, so the free network fee is not available.',
  ended: 'Cash Out Week has ended. Add a little CELO to cash out.',
  off: 'The free network fee is not available right now. Add a little CELO to cash out.',
  empty: 'GoodCash has given all the free network fees it can for today. Please try again tomorrow, or add a little CELO.',
  busy: 'GoodCash is sending another network fee. Please try again in a moment.',
  cancel: 'You cancelled in your wallet. Nothing was sent. Tap Get the network fee to try again.',
  slow: 'The network fee is on its way but is taking longer than usual. Please wait a minute, then try Cash out again.',
  error: 'Something went wrong. Nothing was taken from you. Please try again.',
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
export const FreeFeeModal: React.FC<{ wallet: string; deps: FreeFeeDeps; onCashOut: () => void; onAddCelo?: () => void; onClose: () => void }> = ({ wallet, deps, onCashOut, onAddCelo, onClose }) => {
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
      setProblem((cancelled ? PROBLEM.cancel : PROBLEM.error) ?? null);
      setPhase('problem');
    }
  };

  const busy = phase === 'signing' || phase === 'sending';

  if (phase === 'done') {
    return (
      <Modal label="Your network fee is in" title="Your network fee is in" onClose={onClose} size="sm" z={70}
        icon={<span className="gc-week__ic gc-week__ic--ok"><Icon name="check" size={26} /></span>}
        footer={<button type="button" className="gc-btn gc-hit w-full" onClick={onCashOut}>Cash out now</button>}>
        <p className="gc-week__p">GoodCash sent the CELO to your wallet. You are ready to cash out.</p>
      </Modal>
    );
  }

  return (
    <Modal label="We pay your network fee" title="We pay your network fee" onClose={busy ? () => undefined : onClose} size="sm" z={70}
      icon={<span className="gc-week__ic"><Icon name="flash" size={26} /></span>}
      footer={
        <div className="gc-week__foot">
          <button type="button" className="gc-btn gc-hit w-full" onClick={() => void go()} disabled={busy} aria-busy={busy}>
            {phase === 'signing' ? 'Confirm in your wallet' : phase === 'sending' ? 'Sending the network fee…' : 'Get the network fee'}
          </button>
          {onAddCelo && !busy && (
            <button type="button" className="gc-btn gc-week__ghost gc-hit w-full" onClick={onAddCelo}>Add CELO myself</button>
          )}
        </div>
      }>
      <p className="gc-week__p">Your wallet has no CELO for the network fee. This week GoodCash sends it to you for free, so you can cash out.</p>
      <div className="gc-week__rows">
        <div><span>Network fee</span><b>Free</b></div>
        <div><span>What you do</span><b>Sign once in your wallet</b></div>
        <div><span>Signing costs</span><b>Nothing</b></div>
      </div>
      {problem && <div className="gc-week__problem" role="alert">{problem}</div>}
      <p className="gc-week__fine">For GoodDollar-verified people, once per person.</p>
    </Modal>
  );
};

const BONUS_TEXT: Record<Exclude<BonusState, 'none'>, { title: string; sub: string; tag?: { text: string; kind: 'wait' | 'paid' } }> = {
  offer: { title: 'First cash out bonus', sub: 'Cash out before 15 December and get ₦300 extra in G$.' },
  pending: { title: 'Your ₦300 bonus is on its way', sub: 'It lands in your wallet as G$ shortly after your naira.', tag: { text: 'Processing', kind: 'wait' } },
  paid: { title: 'Your ₦300 bonus is in your wallet', sub: 'Thank you for cashing out with GoodCash.', tag: { text: 'Paid', kind: 'paid' } },
};

/** The first cash out bonus row on Home (board CashOutWeek frames 1, 4 and 5). Shows nothing unless the server says so. */
export const BonusRow: React.FC<{ wallet: string; refreshKey?: unknown; load?: (wallet: string) => Promise<BonusState> }> = ({ wallet, refreshKey, load = fetchBonus }) => {
  const [state, setState] = useState<BonusState>('none');
  useEffect(() => {
    let alive = true;
    void load(wallet).then((s) => alive && setState(s));
    const iv = setInterval(() => void load(wallet).then((s) => alive && setState(s)), 60_000);
    return () => {
      alive = false;
      clearInterval(iv);
    };
  }, [wallet, refreshKey, load]);
  if (state === 'none') return null;
  const t = BONUS_TEXT[state];
  return (
    <div className="gc-bonusrow" data-testid="bonus-row" role={state === 'offer' ? undefined : 'status'}>
      <span className="gc-saved__ic"><Icon name="gift" size={22} /></span>
      <div className="gc-bonusrow__text">
        <b>{t.title}</b>
        <span>{t.sub}</span>
      </div>
      {t.tag && <span className={`gc-bonusrow__tag gc-bonusrow__tag--${t.tag.kind}`}>{t.tag.text}</span>}
    </div>
  );
};
