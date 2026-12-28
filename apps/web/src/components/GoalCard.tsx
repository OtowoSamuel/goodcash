import React, { useState } from 'react';
import { Modal } from './Modal';
import { Icon } from './Icon';
import { formatNaira, getCashoutRate } from '../lib/rate';
import { HIDDEN_AMOUNT, useHiddenBalance } from '../lib/hiddenBalance';
import { GOAL_MAX, GOAL_MIN, GOAL_NAME_MAX, cleanGoalName, goalAmount, goalPercent, type Goal } from '../lib/goal';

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
export const GoalCard: React.FC<{ goal: Goal | null; balanceG: number; ngnPerUsdt: number | null | undefined; onEdit: () => void; onCashOut?: () => void }> = ({ goal, balanceG, onEdit }) => {
  const [hidden] = useHiddenBalance();
  if (!goal) {
    return (
      <button type="button" className="gc-bonusrow gc-bonusrow--btn gc-hit" data-testid="goal-start" onClick={onEdit}>
        <span className="gc-saved__ic"><Icon name="coins" size={22} /></span>
        <span className="gc-bonusrow__text">
          <b>Savings target</b>
          <span>Rent, school fees, a phone…</span>
        </span>
        <span className="gc-bonusrow__go" aria-hidden="true"><Icon name="arrowRight" size={20} /></span>
      </button>
    );
  }
  const have = Math.max(0, balanceG);
  const pct = goalPercent(have, goal);
  const done = pct >= 100;
  const show = (text: string) => (hidden ? HIDDEN_AMOUNT : text);
  // A slim white row like the other Home cards (board "Savings target on Home", option A, 28 Dec 2026): name, how much
  // of the target, a thin bar. Tapping it opens the same form to change or remove the target.
  return (
    <button
      type="button"
      className={`gc-goalrow gc-hit${done ? ' gc-goalrow--done' : ''}`}
      data-testid="goal-card"
      onClick={onEdit}
      aria-label={`${goal.name}: ${done ? 'reached' : `${pct}%`}. Change target`}
    >
      <span className="gc-goalrow__top">
        <span className="gc-goalrow__name">{goal.name}</span>
        <span className="gc-goalrow__end">
          {done ? <span className="gc-goalrow__tag">Reached</span> : <span className="gc-goalrow__pct">{pct}%</span>}
          <Icon name="chevronRight" size={18} />
        </span>
      </span>
      <span className="gc-goalrow__sub">{show(Math.floor(Math.min(have, goal.g)).toLocaleString('en-US'))} of {show(g(goal.g))}</span>
      <span className="gc-goalrow__bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Progress to your target">
        <i style={{ width: `${pct}%` }} />
      </span>
    </button>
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
      label={goal ? 'Change your target' : 'Savings target'}
      title={goal ? 'Change your target' : 'Savings target'}
      onClose={onClose}
      size="sm"
      z={70}
      footer={
        <div className="gc-goalm__foot">
          <button type="button" className="gc-btn gc-hit w-full" onClick={save}>{goal ? 'Save' : 'Start saving'}</button>
          {goal && <button type="button" className="gc-btn gc-btn--white gc-hit w-full" onClick={() => onSave(null)}>Remove</button>}
        </div>
      }
    >
      <form className="gc-goalm" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <div>
          <label className="gc-lab block mb-1.5" htmlFor="goal-name">For what?</label>
          <div className="gc-send__field">
            <input id="goal-name" type="text" autoComplete="off" maxLength={GOAL_NAME_MAX} value={name} onChange={(e) => setName(e.target.value)} placeholder="Rent, school fees…" aria-invalid={tried && nameBad} />
          </div>
          {tried && nameBad && <div className="gc-send__err" role="alert">Add a name.</div>}
        </div>
        <div>
          <label className="gc-lab block mb-1.5" htmlFor="goal-amount">How much G$</label>
          <div className="gc-send__field">
            <input id="goal-amount" type="text" inputMode="numeric" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d,]/g, ''))} placeholder="0" className="gc-send__amt" aria-invalid={tried && amountBad} />
            <span className="gc-send__unit">G$</span>
          </div>
          {tried && amountBad
            ? <div className="gc-send__err" role="alert">Use a whole amount from {g(GOAL_MIN)} to {g(GOAL_MAX)}.</div>
            : <div className="gc-sm gc-send__hint">{worth != null ? `Worth ${formatNaira(worth)} today. ` : ''}Your G$ stays with you. Its naira value can change.</div>}
        </div>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
};
