import React, { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { Icon } from './Icon';
import { BankDetailsModal, type SavedBank } from './BankDetailsModal';
import { reportIssue } from '../lib/diag';
import { readBallot } from '../lib/vote';
import { askFirstBonus, cleanX, fetchFirstBonus, GROUPS, loadJoined, reportBonusStep, saveJoined, X_URL, type FirstBonus, type FirstBonusAnswer, type FirstBonusReason, type Group, type Joined } from '../lib/firstBonus';
import { signedInWithEmail } from '../lib/router';

const fmt = (g: number) => g.toLocaleString('en-NG');

/** The bonus for a wallet, read when it connects and whenever `tick` changes. */
export function useFirstBonus(wallet: string | null, tick: number, load: (wallet: string) => Promise<FirstBonus> = fetchFirstBonus): FirstBonus {
  const [bonus, setBonus] = useState<{ wallet: string | null; value: FirstBonus }>({ wallet: null, value: { state: 'none' } });
  useEffect(() => {
    if (!wallet) return;
    let alive = true;
    // A failed read answers "none": keep the row that is already there instead of making it blink away
    const read = () => void load(wallet).then((value) => alive && setBonus((b) => (value.state === 'none' && b.wallet === wallet && (b.value.state === 'claiming' || b.value.state === 'ready') ? b : { wallet, value })));
    read();
    // Back from the wallet app, X or WhatsApp: read again, so nobody has to reload
    const back = () => { if (document.visibilityState === 'visible') read(); };
    document.addEventListener('visibilitychange', back);
    return () => { alive = false; document.removeEventListener('visibilitychange', back); };
  }, [wallet, tick, load]);
  return bonus.wallet === wallet ? bonus.value : { state: 'none' };
}

/** The Home row, under the daily claim. */
export const FirstBonusRow: React.FC<{ bonus: FirstBonus; onOpen: () => void; onCashOut: () => void }> = ({ bonus, onOpen, onCashOut }) => {
  if (bonus.state === 'none') return null;
  const go = <span className="gc-bonusrow__go" aria-hidden="true"><Icon name="arrowRight" size={20} /></span>;
  let title: string, sub: React.ReactNode, end: React.ReactNode;
  if (bonus.state === 'paid') {
    title = `${fmt(bonus.g)} G$ added`;
    sub = 'You can cash out now';
    end = <span className="gc-bonusrow__tag gc-bonusrow__tag--paid">Paid</span>;
  } else if (bonus.state === 'ready') {
    title = 'Your bonus is ready';
    sub = '2 quick steps to get it';
    end = <span className="gc-bonusrow__tag gc-bonusrow__tag--go">Get it</span>;
  } else if (bonus.days === 0) {
    title = `Claim ${bonus.need} days, get a bonus`;
    sub = 'Enough for your first cash out';
    end = go;
  } else {
    title = `${bonus.days} of ${bonus.need} days claimed`;
    sub = (
      <span className="gc-fb__days" aria-hidden="true">
        {Array.from({ length: bonus.need }, (_, i) => <i key={i} className={i < bonus.days ? 'on' : undefined} />)}
      </span>
    );
    end = go;
  }
  return (
    <button type="button" className="gc-bonusrow gc-bonusrow--btn gc-hit" data-testid="first-bonus-row" onClick={bonus.state === 'paid' ? onCashOut : onOpen}>
      <span className="gc-saved__ic"><Icon name="gift" size={22} /></span>
      <span className="gc-bonusrow__text"><b>{title}</b><span>{sub}</span></span>
      {end}
    </button>
  );
};

const PROBLEM: Record<FirstBonusReason | 'cancel' | 'not_connected', string> = {
  off: 'The bonus has ended.',
  full: 'All bonuses are taken.',
  days: 'Your last claim is not counted yet. Try again in a minute.',
  not_verified: 'Verify with GoodDollar first.',
  used_before: 'The bonus is only for a first cash out.',
  already: "You've already had this bonus.",
  bad_bank: 'We could not find that account. Check the number.',
  bank_used: 'This bank account has already been used for a bonus.',
  enough: 'You already have enough to cash out.',
  low_balance: 'Your balance is too low. Claim again tomorrow, then try again.',
  empty: 'Bonuses are paused right now. Try again later.',
  busy: 'We are sending another bonus. Try again in a minute.',
  bad_signature: "That didn't work. Try again.",
  error: "That didn't work. Try again in a few minutes.",
  cancel: 'You cancelled. Tap Try again.',
  not_connected: "Your wallet isn't connected. Sign out and sign in again.",
};
/** Nothing the person does here will change these */
const FINAL: ReadonlySet<string> = new Set(['off', 'full', 'used_before', 'already', 'enough']);

const Dot: React.FC<{ n: number; done?: boolean }> = ({ n, done }) => (
  <span className={`gc-fb__dot${done ? ' is-done' : ''}`}>{done ? <Icon name="check" size={18} /> : n}</span>
);

type Step = 'join' | 'bank' | 'getting' | 'problem' | 'added';

interface Props {
  wallet: string;
  bonus: Extract<FirstBonus, { state: 'claiming' | 'ready' }>;
  /** The vote screen is open on top. When it closes, look again whether they voted */
  voteOpen: boolean;
  onVote: () => void;
  onBank: (bank: SavedBank) => void;
  onAdded: () => void;
  onCashOut: () => void;
  onClose: () => void;
  ask?: (wallet: string, input: { institution: string; account: string; x: string; group: Group }) => Promise<FirstBonusAnswer>;
  ballotOf?: typeof readBallot;
  report?: typeof reportBonusStep;
}

/** Everything behind the row: how it works while claiming; then Join us, the bank, and the bonus. */
export const FirstBonusFlow: React.FC<Props> = ({ wallet, bonus, voteOpen, onVote, onBank, onAdded, onCashOut, onClose, ask = askFirstBonus, ballotOf = readBallot, report = reportBonusStep }) => {
  const [step, setStep] = useState<Step>('join');
  const [joined, setJoined] = useState<Joined>(() => loadJoined(wallet));
  const [bank, setBank] = useState<SavedBank | null>(null);
  const [reason, setReason] = useState<keyof typeof PROBLEM>('error');
  const [added, setAdded] = useState(0);
  const [vote, setVote] = useState<'wait' | 'ask' | 'done' | 'off'>('wait');
  const change = (part: Partial<Joined>) => setJoined((j) => { const next = { ...j, ...part }; saveJoined(wallet, next); return next; });

  useEffect(() => {
    if (voteOpen) return;
    let alive = true;
    ballotOf(wallet).then((b) => alive && setVote(b.mine > 0 ? 'done' : b.active ? 'ask' : 'off')).catch(() => undefined);
    return () => { alive = false; };
  }, [wallet, voteOpen, ballotOf]);

  useEffect(() => {
    if (bonus.state === 'ready') report(wallet, 'open');
  }, [wallet, bonus.state, report]);

  // Once it has started, a slow answer or a balance change must not swap the pop-up under them
  if (bonus.state === 'claiming' && step === 'join') {
    const claimButton = () => [...document.querySelectorAll<HTMLButtonElement>('[data-testid="claim-card"] button.gc-free__btn')].find((b) => b.offsetParent !== null);
    const canClaim = !!claimButton();
    return (
      <Modal label="First cash out bonus" title="First cash out bonus" onClose={onClose} footer={
        <button type="button" className="gc-btn gc-hit" style={{ width: '100%' }} onClick={() => {
          const b = claimButton();
          onClose();
          b?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          b?.focus({ preventScroll: true });
        }}>{canClaim ? "Claim today's G$" : 'Come back tomorrow'}</button>
      }>
        <ol className="gc-fb__list">
          <li><Dot n={1} /><span><b>Claim your free G$ for {bonus.need} days</b><span>They don't have to be in a row</span></span></li>
          <li><Dot n={2} /><span><b>Join us</b><span>Follow on X, and join Telegram or WhatsApp</span></span></li>
          {vote !== 'off' && (
            <li className="gc-fb__votestep">
              <Dot n={3} done={vote === 'done'} />
              <span><b>Support GoodCash by voting</b><span>{vote === 'done' ? 'Thank you' : 'Optional'}</span></span>
              {vote === 'ask' && <button type="button" className="gc-btn gc-btn--white gc-fb__small" onClick={onVote}>Vote</button>}
            </li>
          )}
          <li><Dot n={vote === 'off' ? 3 : 4} /><span><b>Add your bank</b><span>Where your naira will go</span></span></li>
          <li><Dot n={vote === 'off' ? 4 : 5} /><span><b>We add the rest</b><span>Then cash out to your bank</span></span></li>
        </ol>
        <p className="gc-fb__fine">Once per person. Ends 31 Jan, or when all bonuses are taken.</p>
      </Modal>
    );
  }

  const x = cleanX(joined.x);
  const get = async (b: SavedBank) => {
    if (!x || !joined.group) return setStep('join');
    setStep('getting');
    try {
      const r = await ask(wallet, { institution: b.bankCode, account: b.accountNumber, x, group: joined.group });
      if (r.ok) {
        setAdded(r.g);
        setStep('added');
        onAdded();
        return;
      }
      setReason(r.reason);
    } catch (e) {
      const err = e as { code?: number; message?: string; cause?: { code?: number } } | null;
      const cancelled = err?.code === 4001 || err?.cause?.code === 4001 || /user rejected|user denied|rejected the request|cancel/i.test(err?.message ?? '');
      if (!cancelled) reportIssue('first_bonus_failed', e);
      setReason(cancelled ? 'cancel' : err?.message === 'NO_WALLET' || err?.message === 'WRONG_ACCOUNT' ? 'not_connected' : 'error');
    }
    setStep('problem');
  };

  if (step === 'bank') {
    // Saving also closes that pop-up, which would send them back to Join us: only a real close does
    let saved = false;
    return <BankDetailsModal isOpen onSave={(b) => { saved = true; report(wallet, 'bank'); setBank(b); onBank(b); void get(b); }} onClose={() => { if (!saved) setStep('join'); }} />;
  }
  if (step === 'getting') {
    return (
      <Modal label="Getting your bonus" title="Getting your bonus" size="sm" onClose={() => undefined} icon={<Icon name="gift" size={26} />}>
        <p className="gc-week__p" role="status">{signedInWithEmail() ? 'This can take a minute. You don\'t need to do anything.' : 'Approve the free message in your wallet if it asks. This can take a minute.'}</p>
      </Modal>
    );
  }
  if (step === 'added') {
    return (
      <Modal label="Bonus added" title={`${fmt(added)} G$ added`} size="sm" onClose={onClose} icon={<Icon name="check" size={26} />} footer={<button type="button" className="gc-btn gc-hit w-full" onClick={onCashOut}>Cash out now</button>}>
        <p className="gc-week__p" role="status">You have enough for your first cash out.</p>
      </Modal>
    );
  }
  if (step === 'problem') {
    const final = FINAL.has(reason);
    const again = () => (reason === 'bad_bank' || reason === 'bank_used' || !bank ? setStep('bank') : void get(bank));
    return (
      <Modal label="No bonus yet" title={final ? 'No bonus' : 'Not yet'} size="sm" onClose={onClose} footer={<button type="button" className="gc-btn gc-hit w-full" onClick={final ? onClose : again}>{final ? 'OK' : 'Try again'}</button>}>
        <p className="gc-week__p" role="alert">{PROBLEM[reason]}</p>
      </Modal>
    );
  }

  const followed = joined.followed && !!x;
  const ready = followed && !!joined.group;
  return (
    <Modal label="Join us" title="Join us" onClose={onClose} footer={
      <button type="button" className={`gc-btn gc-hit${ready ? '' : ' gc-btn--dis'}`} style={{ width: '100%' }} disabled={!ready} onClick={() => { report(wallet, 'join'); setStep('bank'); }}>Next: add your bank</button>
    }>
      <div className="gc-fb__join">
        <div>
          <div className="gc-fb__line"><Dot n={1} done={followed} /><b>Follow us on X</b>
            {!followed && <a className={`gc-btn gc-fb__small${joined.followed ? ' gc-btn--white' : ''}`} href={X_URL} target="_blank" rel="noopener noreferrer" onClick={() => change({ followed: true })}>Follow</a>}
          </div>
          <label htmlFor="gc-fb-x">Your X username</label>
          <input id="gc-fb-x" className="gc-field" placeholder="@username" value={joined.x} maxLength={60} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => change({ x: e.target.value })} aria-describedby={joined.x && !x ? 'gc-fb-xbad' : undefined} />
          {joined.x && !x && <p id="gc-fb-xbad" className="gc-fb__fine">Use letters, numbers and _ only.</p>}
        </div>
        <div>
          <div className="gc-fb__line"><Dot n={2} done={!!joined.group} /><b>Join our group</b></div>
          <div className="gc-fb__pair">
            {(Object.keys(GROUPS) as Group[]).map((g) => (
              <a key={g} className={`gc-btn gc-btn--white gc-fb__small${joined.group === g ? ' is-picked' : ''}`} href={GROUPS[g].url} target="_blank" rel="noopener noreferrer" onClick={() => change({ group: g })}>{GROUPS[g].name}</a>
            ))}
          </div>
        </div>
        {(vote === 'ask' || vote === 'done') && (
          <div className="gc-fb__line gc-fb__vote">
            <Dot n={3} done={vote === 'done'} />
            <span><b>Support GoodCash by voting</b><span>{vote === 'done' ? 'Thank you' : 'Optional'}</span></span>
            {vote === 'ask' && <button type="button" className="gc-btn gc-btn--white gc-fb__small" onClick={onVote}>Vote</button>}
          </div>
        )}
      </div>
    </Modal>
  );
};
