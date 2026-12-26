import React, { useState } from 'react';
import { Modal } from './Modal';
import { Icon } from './Icon';
import { formatNaira } from '../lib/rate';
import { HIDDEN_AMOUNT, useHiddenBalance } from '../lib/hiddenBalance';
import { GOAL_MAX, GOAL_MIN, GOAL_NAME_MAX, cleanGoalName, goalAmount, goalPercent, type Goal } from '../lib/goal';

const DUNE_B = 'M0 60 C65 40 130 30 195 45 S325 80 390 60 C455 40 520 30 585 45 S715 80 780 60 L780 200 L0 200 Z';

/**
 * Save for something on Home (board Six ideas): the sand rises as the balance grows. `haveNaira` is the balance's
 * worth today after fees (null while the price is unknown).
 */
export const GoalCard: React.FC<{ goal: Goal | null; haveNaira: number | null; onEdit: () => void; onCashOut: () => void }> = ({ goal, haveNaira, onEdit, onCashOut }) => {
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
  const have = haveNaira ?? 0;
  const pct = goalPercent(have, goal);
  const done = pct >= 100;
  const amount = (n: number) => (hidden ? `₦${HIDDEN_AMOUNT}` : formatNaira(n));
  return (
    <section className="gc-goal" aria-label={`Goal: ${goal.name}`} data-testid="goal-card">
      <div className="gc-goal__sand" style={{ height: `${8 + pct * 0.24}%` }} aria-hidden="true">
        <svg viewBox="0 0 780 200" preserveAspectRatio="none"><path d={DUNE_B} fill="#9d82f0" /></svg>
      </div>
      <div className="gc-goal__top">
        <div className="gc-goal__text">
          <span className="gc-goal__name">{goal.name}</span>
          <b className="gc-goal__have">{haveNaira == null ? '₦ -' : amount(Math.min(have, goal.naira))}</b>
          <span className="gc-goal__of">of {amount(goal.naira)}</span>
        </div>
        <button type="button" className="gc-goal__edit gc-hit" onClick={onEdit} aria-label={`Change goal ${goal.name}`}>Change</button>
      </div>
      <div className="gc-goal__foot">
        <span className="gc-goal__pct" role="status">{haveNaira == null ? 'Checking today’s price' : done ? 'You reached it' : `${pct}% there`}</span>
        {done && <button type="button" className="gc-goal__cash gc-hit" onClick={onCashOut}>Cash out</button>}
      </div>
    </section>
  );
};

/** Set, change or remove the goal */
export const GoalModal: React.FC<{ goal: Goal | null; onSave: (g: Goal | null) => void; onClose: () => void }> = ({ goal, onSave, onClose }) => {
  const [name, setName] = useState(goal?.name ?? '');
  const [amount, setAmount] = useState(goal ? goal.naira.toLocaleString('en-NG') : '');
  const [tried, setTried] = useState(false);
  const cleanName = cleanGoalName(name);
  const naira = goalAmount(amount);
  const nameBad = !cleanName;
  const amountBad = naira === null;
  const save = () => {
    setTried(true);
    if (nameBad || amountBad || naira === null) return;
    onSave({ name: cleanName, naira });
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
            <span className="gc-send__unit">₦</span>
            <input id="goal-amount" type="text" inputMode="numeric" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d,]/g, ''))} placeholder="20,000" className="gc-send__amt" aria-invalid={tried && amountBad} />
          </div>
          {tried && amountBad
            ? <div className="gc-send__err" role="alert">Use a whole amount from {formatNaira(GOAL_MIN)} to {formatNaira(GOAL_MAX)}.</div>
            : <div className="gc-sm gc-send__hint">Your G$ stays in your wallet. The goal shows what it is worth today, after fees.</div>}
        </div>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
};
