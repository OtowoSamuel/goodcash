import React, { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { Icon } from './Icon';
import { MILESTONES, fetchMilestones, markMilestonesSeen, newMilestones, type MilestoneCounts, type MilestoneId } from '../lib/milestones';

const DUNE_A = 'M0 80 C80 30 150 20 195 50 S310 130 390 80 C470 30 540 20 585 50 S700 130 780 80 L780 200 L0 200 Z';
const DUNE_B = 'M0 60 C65 40 130 30 195 45 S325 80 390 60 C455 40 520 30 585 45 S715 80 780 60 L780 200 L0 200 Z';

/** Milestones at the top of History (board Six ideas): how many reached, "New" until opened, the badges in a pop-up */
export const MilestonesRow: React.FC<{ wallet: string; load?: (w: string) => Promise<MilestoneCounts | null> }> = ({ wallet, load = fetchMilestones }) => {
  const [c, setC] = useState<MilestoneCounts | null>(null);
  const [open, setOpen] = useState(false);
  const [fresh, setFresh] = useState<MilestoneId[]>([]);
  useEffect(() => {
    let alive = true;
    void load(wallet).then((m) => {
      if (!alive || !m) return;
      setC(m);
      setFresh(newMilestones(wallet, m.reached));
    });
    return () => {
      alive = false;
    };
  }, [wallet, load]);
  if (!c) return null;
  const newest = MILESTONES.filter((m) => fresh.includes(m.id)).pop();
  const openIt = () => {
    setOpen(true);
    markMilestonesSeen(wallet, c.reached);
  };
  return (
    <>
      <button type="button" className="gc-bonusrow gc-bonusrow--btn gc-hit" data-testid="milestones-row" onClick={openIt}>
        <span className="gc-saved__ic"><Icon name="gift" size={22} /></span>
        <span className="gc-bonusrow__text">
          <b>{newest ? `New: ${newest.label}` : 'Milestones'}</b>
          <span>{c.reached.length} of {MILESTONES.length} reached</span>
        </span>
        {newest && <span className="gc-bonusrow__tag gc-bonusrow__tag--go">New</span>}
        <span className="gc-bonusrow__go" aria-hidden="true"><Icon name="arrowRight" size={20} /></span>
      </button>
      {open && <MilestonesModal counts={c} fresh={fresh} onClose={() => { setOpen(false); setFresh([]); }} />}
    </>
  );
};

export const MilestonesModal: React.FC<{ counts: MilestoneCounts; fresh: MilestoneId[]; onClose: () => void }> = ({ counts, fresh, onClose }) => {
  const newest = MILESTONES.filter((m) => fresh.includes(m.id)).pop();
  return (
    <Modal label="Your milestones" title="Your milestones" onClose={onClose} z={70}
      footer={<button type="button" className="gc-btn gc-hit w-full" onClick={onClose}>Done</button>}>
      {newest && (
        <div className="gc-ms__new" role="status">
          <span><b>New: {newest.label}</b><span>{newest.line}</span></span>
          <span className="gc-ms__newface" aria-hidden="true">{newest.face}</span>
        </div>
      )}
      <ul className="gc-ms">
        {MILESTONES.map((m) => {
          const done = counts.reached.includes(m.id);
          const have = Math.min(m.have(counts), m.goal);
          const started = !done && have > 0 && m.goal > 1;
          return (
            <li key={m.id} className={`gc-ms__item${done ? ' is-done' : started ? ' is-half' : ' is-locked'}`}>
              <span className="gc-ms__face" aria-hidden="true">
                {done ? (
                  <>
                    <svg viewBox="0 0 780 200" preserveAspectRatio="none" className="gc-ms__d1"><path d={DUNE_B} fill="#9d82f0" /></svg>
                    <svg viewBox="0 0 780 200" preserveAspectRatio="none" className="gc-ms__d2"><path d={DUNE_A} fill="#8463e8" /></svg>
                    <i>{m.face}</i>
                  </>
                ) : started ? (
                  <i className="gc-ms__of">{have} of {m.goal}</i>
                ) : (
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#857e9c" strokeWidth="2"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 018 0v3" /></svg>
                )}
              </span>
              <span className="gc-ms__label">{m.label}</span>
              <span className="gc-sr">{done ? 'Reached' : started ? `${have} of ${m.goal}` : 'Not yet'}</span>
            </li>
          );
        })}
      </ul>
      <p className="gc-sm" style={{ margin: 0, textAlign: 'center' }}>Milestones count cash outs, sends and top ups, never money amounts.</p>
    </Modal>
  );
};
