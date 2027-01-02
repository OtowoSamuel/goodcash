/** Milestones (board Six ideas, 26 Dec 2026): badges from GET /milestones. Counts only, never money. */
import { ORDERS_API_BASE } from './rate';
import { safeStorage } from './safeStorage';

export type MilestoneId = 'first' | 'five' | 'ten' | 'twentyFive' | 'firstSend' | 'threeMonths' | 'firstTopUp';
export interface MilestoneCounts {
  cashOuts: number;
  bestRun: number;
  sends: number;
  topUps: number;
  reached: MilestoneId[];
}

/** In the order they show. `goal` and `have` make the "7 of 10" on a badge not reached yet. */
export const MILESTONES: { id: MilestoneId; label: string; goal: number; have: (c: MilestoneCounts) => number; line: string }[] = [
  { id: 'first', label: 'First cash out', goal: 1, have: (c) => c.cashOuts, line: 'Your first naira from G$.' },
  { id: 'five', label: '5 cash outs', goal: 5, have: (c) => c.cashOuts, line: 'You are a regular now.' },
  { id: 'ten', label: '10 cash outs', goal: 10, have: (c) => c.cashOuts, line: 'Ten times to your bank.' },
  { id: 'twentyFive', label: '25 cash outs', goal: 25, have: (c) => c.cashOuts, line: 'A true GoodCash pro.' },
  { id: 'firstSend', label: 'First send', goal: 1, have: (c) => c.sends, line: 'You shared G$ with someone.' },
  { id: 'threeMonths', label: '3 months in a row', goal: 3, have: (c) => c.bestRun, line: 'You keep showing up.' },
  { id: 'firstTopUp', label: 'First top up', goal: 1, have: (c) => c.topUps, line: 'You added G$ with naira.' },
];

/** The badge closest to being reached, for the top of the pop-up. Null once every badge is reached. */
export function nextMilestone(c: MilestoneCounts) {
  const left = MILESTONES.filter((m) => !c.reached.includes(m.id));
  const share = (m: (typeof MILESTONES)[number]) => Math.min(1, m.have(c) / m.goal);
  return left.reduce<(typeof MILESTONES)[number] | null>((best, m) => (!best || share(m) > share(best) ? m : best), null);
}

export async function fetchMilestones(wallet: string, fetchImpl: typeof fetch = fetch): Promise<MilestoneCounts | null> {
  try {
    const res = await fetchImpl(`${ORDERS_API_BASE}/milestones?wallet=${wallet}`);
    if (!res.ok) return null;
    const b = (await res.json()) as MilestoneCounts;
    // Not shown until the server has read the whole wallet, so a badge never seems lost and then found
    if (typeof b?.cashOuts !== 'number' || !Array.isArray(b.reached) || (b as { complete?: boolean }).complete === false) return null;
    const known = new Set(MILESTONES.map((m) => m.id));
    return { cashOuts: b.cashOuts, bestRun: Number(b.bestRun) || 0, sends: Number(b.sends) || 0, topUps: Number(b.topUps) || 0, reached: b.reached.filter((r) => known.has(r)) };
  } catch {
    return null;
  }
}

const seenKey = (wallet: string) => `goodcash_milestones_seen_${wallet.toLowerCase()}`;
/** Badges reached that this device has not shown yet */
export function newMilestones(wallet: string, reached: MilestoneId[]): MilestoneId[] {
  const raw = safeStorage.getItem(seenKey(wallet));
  // The first time on this device, what is already reached counts as seen: "New" is for what comes next
  if (raw === null) {
    markMilestonesSeen(wallet, reached);
    return [];
  }
  let seen: string[] = [];
  try {
    seen = JSON.parse(raw) as string[];
  } catch {
    seen = [];
  }
  return reached.filter((r) => !seen.includes(r));
}
export function markMilestonesSeen(wallet: string, reached: MilestoneId[]): void {
  safeStorage.setItem(seenKey(wallet), JSON.stringify(reached));
}
