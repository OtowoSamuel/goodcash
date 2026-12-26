import React, { useState } from 'react';
import { Modal } from './Modal';
import { Icon } from './Icon';
import { formatNaira, getCashoutRate } from '../lib/rate';
import { HIDDEN_AMOUNT, useHiddenBalance } from '../lib/hiddenBalance';
import { GOAL_MAX, GOAL_MIN, GOAL_NAME_MAX, cleanGoalName, goalAmount, goalPercent, type Goal } from '../lib/goal';

const DUNE_B = 'M0 60 C65 40 130 30 195 45 S325 80 390 60 C455 40 520 30 585 45 S715 80 780 60 L780 200 L0 200 Z';

const g = (n: number) => `${Math.floor(n).toLocaleString('en-US')} G$`;

/** What an amount of G$ is worth today after fees, or null while the price is unknown */
export function worthToday(amountG: number, ngnPerUsdt: number | null | undefined): number | null {
  const r = getCashoutRate(amountG, 123.48, ngnPerUsdt);
  return r.rateUnavailable ? null : Math.max(0, r.netNaira);
}

/**
 * Save for something on Home (board Six ideas): the sand rises as the G$ balance grows. The goal is in G$, so the
 * price moving never moves the sand; the naira the goal is worth today is shown under it.
 */
export const GoalCard: React.FC<{ goal: Goal | null; balanceG: number; ngnPerUsdt: number | null | undefined; onEdit: () => void; onCashOut: () => void }> = ({ goal, balanceG, ngnPerUsdt, onEdit, onCashOut }) => {
  const [hidden] = useHiddenBalance();
  if (!goal) {
    return (
      <button type="button" className="gc-bonusrow gc-bonusrow--btn gc-hit" data-testid="goal-start" onClick={onEdit}>
        <span className="gc-saved__ic"><Icon name="coins" size={22} /></span>
        <span className="gc-bonusrow__text">
          <b>Save for something</b>
          <span>Name a goal and watch your G$ fill it up.</span>
        </span>
        <span className="gc-bonusrow__go" aria-hidden="true"><Icon name="arrowRight" size={20} /></span>
      </button>
    );
  }
  const have = Math.max(0, balanceG);
  const pct = goalPercent(have, goal);
  const done = pct >= 100;
  const worth = worthToday(goal.g, ngnPerUsdt);
  const show = (text: string) => (hidden ? HIDDEN_AMOUNT : text);
  return (
    <section className="gc-goal" aria-label={`Goal: ${goal.name}`} data-testid="goal-card">
      <div className="gc-goal__sand" style={{ height: `${6 + pct * 0.2}%` }} aria-hidden="true">
        <svg viewBox="0 0 780 200" preserveAspectRatio="none"><path d={DUNE_B} fill="#9d82f0" /></svg>
      </div>
      <div className="gc-goal__top">
        <div className="gc-goal__text">
          <span className="gc-goal__name">{goal.name}</span>
          <b className="gc-goal__have">{show(g(Math.min(have, goal.g)))}</b>
          <span className="gc-goal__of">of {show(g(goal.g))}</span>
          {worth != null && <span className="gc-goal__worth">Worth {hidden ? `₦${HIDDEN_AMOUNT}` : formatNaira(worth)} today</span>}
        </div>
        <button type="button" className="gc-goal__edit gc-hit" onClick={onEdit} aria-label={`Change goal ${goal.name}`}>Change</button>
      </div>
      <div className="gc-goal__foot">
        <span className="gc-goal__pct" role="status">{done ? 'You reached it' : `${pct}% there`}</span>
        {done && <button type="button" className="gc-goal__cash gc-hit" onClick={onCashOut}>Cash out</button>}
      </div>
    </section>
  );
};

/** Set, change or remove the goal */
export const GoalModal: React.FC<{ goal: Goal | null; ngnPerUsdt: number | null | undefined; onSave: (g: Goal | null) => void; onClose: () => void }> = ({ goal, ngnPerUsdt, onSave, onClose }) => {
  const [name, setName] = useState(goal?.name ?? '');
  const [amount, setAmount] = useState(goal ? goal.g.toLocaleString('en-US') : '');
  const [tried, setTried] = useState(false);
  const cleanName = cleanGoalName(name);
  const amountG = goalAmount(amount);
  const nameBad = !cleanName;
  const amountBad = amountG === null;
  const worth = amountG ? worthToday(amountG, ngnPerUsdt) : null;
  const save = () => {
    setTried(true);
    if (nameBad || amountBad || amountG === null) return;
    onSave({ name: cleanName, g: amountG });
  };
  return (
    <Modal
      label={goal ? 'Change your goal' : 'Save for something'}
      title={goal ? 'Change your goal' : 'Save for something'}
      onClose={onClose}
      size="sm"
      z={70}
      footer={
        <div className="gc-goalm__foot">
          <button type="button" className="gc-btn gc-hit w-full" onClick={save}>{goal ? 'Save goal' : 'Start saving'}</button>
          {goal && <button type="button" className="gc-btn gc-btn--white gc-hit w-full" onClick={() => onSave(null)}>Remove goal</button>}
        </div>
      }
    >
      <form className="gc-goalm" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <div>
          <label className="gc-lab block mb-1.5" htmlFor="goal-name">What are you saving for?</label>
          <div className="gc-send__field">
            <input id="goal-name" type="text" autoComplete="off" maxLength={GOAL_NAME_MAX} value={name} onChange={(e) => setName(e.target.value)} placeholder="Rent" aria-invalid={tried && nameBad} />
          </div>
          {tried && nameBad && <div className="gc-send__err" role="alert">Give your goal a name.</div>}
        </div>
        <div>
          <label className="gc-lab block mb-1.5" htmlFor="goal-amount">How much</label>
          <div className="gc-send__field">
            <input id="goal-amount" type="text" inputMode="numeric" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d,]/g, ''))} placeholder="30,000" className="gc-send__amt" aria-invalid={tried && amountBad} />
            <span className="gc-send__unit">G$</span>
          </div>
          {tried && amountBad
            ? <div className="gc-send__err" role="alert">Use a whole amount from {g(GOAL_MIN)} to {g(GOAL_MAX)}.</div>
            : <div className="gc-sm gc-send__hint">{worth != null ? `Worth ${formatNaira(worth)} today, after fees. ` : ''}The G$ price moves, so the naira can change. Your G$ stays in your wallet.</div>}
        </div>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
};
