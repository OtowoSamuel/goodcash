import React, { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { Icon } from './Icon';
import { BadgeArt, badgeColour } from './BadgeArt';
import { MILESTONES, fetchMilestones, markMilestonesSeen, newMilestones, nextMilestone, type MilestoneCounts, type MilestoneId } from '../lib/milestones';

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
          <b>{newest ? `New: ${newest.label}` : 'Badges'}</b>
          <span>{c.reached.length} of {MILESTONES.length}</span>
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
  const next = nextMilestone(counts);
  // One badge always sits on top, so the other six fill two even rows. With all reached, it is the biggest one.
  const top = next ?? MILESTONES.find((m) => m.id === 'twentyFive')!;
  const have = Math.min(top.have(counts), top.goal);
  return (
    <Modal label="Your badges" title="Your badges" onClose={onClose} z={70}
      footer={<button type="button" className="gc-btn gc-hit w-full" onClick={onClose}>Done</button>}>
      {newest && (
        <div className="gc-ms__new" role="status">
          <span><b>New: {newest.label}</b><span>{newest.line}</span></span>
          <BadgeArt id={newest.id} done progress={1} className="gc-ms__newart" />
        </div>
      )}
      <div className="gc-ms__next" data-testid="next-badge">
        <span className="gc-ms__nextart"><BadgeArt id={top.id} done={!next} progress={have / top.goal} /></span>
        <div className="gc-ms__nexttext">
          <span>{next ? 'Next badge' : `${MILESTONES.length} of ${MILESTONES.length}`}</span>
          <b>{next ? top.label : 'You have every badge'}</b>
          {next && (
            <>
              <span className="gc-ms__bar" aria-hidden="true"><i style={{ width: `${(have / top.goal) * 100}%`, background: badgeColour(top.id) }} /></span>
              {/* Months in a row can start again, so that one says how far, not how many are left */}
              <span>{top.id === 'threeMonths' ? `${have} of ${top.goal} so far` : `${top.goal - have} more to go`}</span>
            </>
          )}
        </div>
      </div>
      <ul className="gc-ms">
        {MILESTONES.filter((m) => m.id !== top.id).map((m) => {
          const done = counts.reached.includes(m.id);
          const n = Math.min(m.have(counts), m.goal);
          return (
            <li key={m.id} className={`gc-ms__item${done ? ' is-done' : ''}`}>
              <BadgeArt id={m.id} done={done} progress={n / m.goal} className="gc-ms__art" />
              <span className="gc-ms__label">{m.label}</span>
              <span className="gc-ms__state">{done ? 'Done' : n > 0 ? `${n} of ${m.goal}` : 'Not yet'}</span>
            </li>
          );
        })}
      </ul>
      <p className="gc-sm gc-ms__note">Badges count cash outs, sends and top ups, never money.</p>
    </Modal>
  );
};
