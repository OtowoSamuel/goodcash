/**
 * "Your 2026 with GoodCash" (board Wrapped v3, 26 Dec 2026): one person's year, counted from their own cash outs and
 * sends. Only counts and dates by default; naira amounts are sent too, and the app shows them only when the person
 * switches them on. Nothing new is collected.
 */

/** Lagos is UTC+1 all year (no summer time). */
const LAGOS_OFFSET_S = 3600;
/** A swap this small never pays out (the same floor History uses), so it is not a cash out. */
export const MIN_CASHOUT_USDT = 0.57;

export type WrappedStyle = 'sharer' | 'steady' | 'bigMover' | 'earlyBird' | 'freshStart';

export interface WrappedSwap {
  txHash: string;
  /** Unix seconds */
  at: number;
  usdt: number;
}

export interface WrappedSend {
  to: string;
  /** Unix seconds */
  at: number;
}

export interface Wrapped {
  year: number;
  cashOuts: number;
  /** Cash outs per month, January first, in Lagos time */
  months: number[];
  first: { at: number; naira: number | null } | null;
  biggest: { at: number; naira: number } | null;
  /** Sum of the naira we have on record (see nairaComplete) */
  totalNaira: number;
  /** True when every cash out of the year has a naira amount on record */
  nairaComplete: boolean;
  /** Different wallets they sent G$ to this year */
  people: number;
  /** Up to 3 @names of those people */
  names: string[];
  style: WrappedStyle;
}

/** The Lagos calendar year and month (0-11) and hour of a time */
export function lagosParts(at: number): { year: number; month: number; hour: number } {
  const d = new Date((at + LAGOS_OFFSET_S) * 1000);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth(), hour: d.getUTCHours() };
}

/**
 * The style is always praise. First match wins:
 * sharer (sent to 3 or more people), steady (cash outs in 4 or more months), big mover (one cash out of ₦10,000 or
 * more), early bird (3 or more cash outs and most before 9 a.m.), else fresh start.
 */
export function pickStyle(w: { months: number[]; people: number; biggestNaira: number; earlyShare: number; cashOuts: number }): WrappedStyle {
  if (w.people >= 3) return 'sharer';
  if (w.months.filter((n) => n > 0).length >= 4) return 'steady';
  if (w.biggestNaira >= 10_000) return 'bigMover';
  if (w.cashOuts >= 3 && w.earlyShare > 0.5) return 'earlyBird';
  return 'freshStart';
}

export interface WrappedDeps {
  /** Naira paid out for a swap, when we have it on record */
  nairaOf: (txHash: string) => Promise<number | null>;
  /** The @name of a wallet, or null */
  nameOf: (wallet: string) => Promise<string | null>;
}

/** At most this many naira look-ups per request (KV reads); a year with more cash outs is marked incomplete. */
const MAX_NAIRA_READS = 200;

export async function buildWrapped(year: number, swapsIn: WrappedSwap[], sendsIn: WrappedSend[], deps: WrappedDeps): Promise<Wrapped> {
  const swaps = swapsIn
    .filter((s) => s.usdt >= MIN_CASHOUT_USDT && lagosParts(s.at).year === year)
    .sort((a, b) => a.at - b.at);
  const months = Array.from({ length: 12 }, () => 0);
  let early = 0;
  for (const s of swaps) {
    const p = lagosParts(s.at);
    months[p.month] += 1;
    if (p.hour < 9) early += 1;
  }

  let totalNaira = 0;
  let known = 0;
  let biggest: { at: number; naira: number } | null = null;
  let firstNaira: number | null = null;
  for (let i = 0; i < swaps.length && i < MAX_NAIRA_READS; i++) {
    const n = await deps.nairaOf(swaps[i].txHash);
    if (n === null || !(n > 0)) continue;
    known += 1;
    totalNaira += n;
    if (i === 0) firstNaira = n;
    if (!biggest || n > biggest.naira) biggest = { at: swaps[i].at, naira: n };
  }

  const seen = new Set<string>();
  for (const s of sendsIn) {
    if (lagosParts(s.at).year !== year) continue;
    seen.add(s.to.toLowerCase());
  }
  const names: string[] = [];
  for (const to of [...seen].slice(0, 6)) {
    if (names.length >= 3) break;
    const n = await deps.nameOf(to).catch(() => null);
    if (n) names.push(n);
  }

  const cashOuts = swaps.length;
  return {
    year,
    cashOuts,
    months,
    first: swaps[0] ? { at: swaps[0].at, naira: firstNaira } : null,
    biggest,
    totalNaira: Math.round(totalNaira),
    nairaComplete: cashOuts > 0 && known === cashOuts,
    people: seen.size,
    names,
    style: pickStyle({ months, people: seen.size, biggestNaira: biggest?.naira ?? 0, earlyShare: cashOuts ? early / cashOuts : 0, cashOuts }),
  };
}

/**
 * Milestones (board Six ideas, 26 Dec 2026): counts only, all time, never money. Monthly, not daily: daily streaks
 * belong to GoodBuild.
 */
export type MilestoneId = 'first' | 'five' | 'ten' | 'twentyFive' | 'firstSend' | 'threeMonths' | 'firstTopUp';
export interface Milestones {
  cashOuts: number;
  /** Longest run of calendar months in a row with a cash out (Lagos time) */
  bestRun: number;
  sends: number;
  topUps: number;
  reached: MilestoneId[];
}

export function bestMonthRun(ats: number[]): number {
  const months = [...new Set(ats.map((at) => { const p = lagosParts(at); return p.year * 12 + p.month; }))].sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  for (let i = 0; i < months.length; i++) {
    run = i > 0 && months[i] === months[i - 1] + 1 ? run + 1 : 1;
    best = Math.max(best, run);
  }
  return best;
}

export function buildMilestones(swaps: WrappedSwap[], sends: number, topUps: number): Milestones {
  const real = swaps.filter((s) => s.usdt >= MIN_CASHOUT_USDT);
  const cashOuts = real.length;
  const bestRun = bestMonthRun(real.map((s) => s.at));
  const reached: MilestoneId[] = [];
  if (cashOuts >= 1) reached.push('first');
  if (cashOuts >= 5) reached.push('five');
  if (cashOuts >= 10) reached.push('ten');
  if (cashOuts >= 25) reached.push('twentyFive');
  if (sends >= 1) reached.push('firstSend');
  if (bestRun >= 3) reached.push('threeMonths');
  if (topUps >= 1) reached.push('firstTopUp');
  return { cashOuts, bestRun, sends, topUps, reached };
}
