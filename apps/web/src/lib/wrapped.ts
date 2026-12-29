/**
 * "Your 2026 with GoodCash" (board Wrapped v3, 26 Dec 2026). The year comes from the server's GET /wrapped, which
 * counts the person's own cash outs and sends. Shown on Home from 27 Dec 2026 to 7 Jan 2027 (Lagos time).
 */
import { ORDERS_API_BASE } from './rate';
import { safeStorage } from './safeStorage';

export type WrappedStyle = 'sharer' | 'steady' | 'bigMover' | 'earlyBird' | 'freshStart';

export interface WrappedYear {
  year: number;
  cashOuts: number;
  months: number[];
  first: { at: number; naira: number | null } | null;
  biggest: { at: number; naira: number } | null;
  totalNaira: number;
  nairaComplete: boolean;
  people: number;
  names: string[];
  style: WrappedStyle;
  /** False while the server is still reading the wallet's past; the counts can only go up until it is true */
  complete: boolean;
}

/** 27 Dec 2026 00:00 to 7 Jan 2027 23:59:59, Lagos (UTC+1) */
export const WRAPPED_FROM = Date.parse('2026-12-26T23:00:00Z');
export const WRAPPED_UNTIL = Date.parse('2027-01-07T23:00:00Z');

/** On Home now? `?wrapped=show` shows it at any time (for checking; it only ever shows the person's own year). */
/** On since 29 Dec 2026: the server keeps a running list of cash outs (services/orders/src/cashOutIndex.ts). Test with ?wrapped=show */
export const WRAPPED_LIVE = true;

export function wrappedOpen(now = Date.now(), search = typeof location !== 'undefined' ? location.search : '', live = WRAPPED_LIVE): boolean {
  if (/[?&]wrapped=show\b/.test(search)) return true;
  return live && now >= WRAPPED_FROM && now < WRAPPED_UNTIL;
}

/**
 * Did this person cash out in 2026 (Lagos time)? Without one their year is almost empty, so Home does not offer it
 * (board "Clearer Home", 29 Dec 2026). Sends and top-ups don't count.
 */
const YEAR_START = Date.parse('2025-12-31T23:00:00Z');
const YEAR_END = Date.parse('2026-12-31T23:00:00Z');
export const cashedOutThisYear = (history: Array<{ kind?: string; timestamp: number }>): boolean =>
  history.some((h) => h.kind !== 'send' && h.kind !== 'onramp' && h.timestamp >= YEAR_START && h.timestamp < YEAR_END);

const hiddenKey = (wallet: string) => `goodcash_wrapped_hidden_${wallet.toLowerCase()}`;
export const wrappedHidden = (wallet: string) => safeStorage.getItem(hiddenKey(wallet)) === '1';
export const hideWrapped = (wallet: string) => safeStorage.setItem(hiddenKey(wallet), '1');

function isYear(v: unknown): v is WrappedYear {
  const y = v as WrappedYear | null;
  return !!y && typeof y.cashOuts === 'number' && Array.isArray(y.months) && y.months.length === 12 && typeof y.people === 'number';
}

/** The year, or null when it can't be read right now */
export async function fetchWrapped(wallet: string, fetchImpl: typeof fetch = fetch): Promise<WrappedYear | null> {
  try {
    const res = await fetchImpl(`${ORDERS_API_BASE}/wrapped?wallet=${wallet}`);
    if (!res.ok) return null;
    const body = (await res.json()) as unknown;
    if (!isYear(body)) return null;
    return { ...body, complete: body.complete !== false, names: Array.isArray(body.names) ? body.names.filter((n) => typeof n === 'string').slice(0, 3) : [] };
  } catch {
    return null;
  }
}

export const STYLE_TEXT: Record<WrappedStyle, { name: string; line: (y: WrappedYear) => string }> = {
  steady: { name: 'Steady', line: (y) => `You cashed out in ${monthsUsed(y)} different months. You keep showing up.` },
  sharer: { name: 'Sharer', line: (y) => `You sent G$ to ${y.people} people. Your G$ went further because you shared it.` },
  bigMover: { name: 'Big mover', line: (y) => `One cash out of ${y.biggest ? naira(y.biggest.naira) : 'over ₦10,000'}. You made it count.` },
  earlyBird: { name: 'Early bird', line: () => 'Most of your cash outs were before 9 in the morning. Up and done.' },
  freshStart: { name: 'Fresh start', line: () => 'You started this year. Every big year starts with a first step.' },
};

const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'June', 'July', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
const LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Day and month in Lagos time, for unix seconds */
export function lagosDay(at: number): { day: number; month: number } {
  const d = new Date((at + 3600) * 1000);
  return { day: d.getUTCDate(), month: d.getUTCMonth() };
}
export const shortMonth = (m: number) => SHORT[m] ?? '';
export const longMonth = (m: number) => LONG[m] ?? '';
export const dayMonth = (at: number) => {
  const d = lagosDay(at);
  return `${d.day} ${shortMonth(d.month)}`;
};

export const naira = (n: number) => `₦${Math.round(n).toLocaleString('en-NG')}`;
export const monthsUsed = (y: WrappedYear) => y.months.filter((n) => n > 0).length;

/** The busiest month (the latest one on a tie), or null with no cash outs */
export function bestMonth(y: WrappedYear): { month: number; count: number } | null {
  let best = -1;
  y.months.forEach((n, i) => {
    if (n > 0 && (best < 0 || n >= y.months[best])) best = i;
  });
  return best < 0 ? null : { month: best, count: y.months[best] };
}

/** "@ada, @tunde and one more." from the names we have and the number of people */
export function peopleLine(y: WrappedYear): string {
  const names = y.names.map((n) => `@${n}`);
  const rest = y.people - names.length;
  if (!names.length) return y.people === 1 ? 'One person got G$ from you.' : `${y.people} people got G$ from you.`;
  const words = ['', 'one more', 'two more', 'three more'];
  const more = rest > 0 ? (rest < words.length ? words[rest] : `${rest} more`) : '';
  if (!more) return names.length === 1 ? `${names[0]}.` : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}.`;
  return `${names.join(', ')} and ${more}.`;
}

/**
 * Ask until the server has read the whole wallet (it reads a little more on each request), at most `tries` times.
 * Resolves with the finished year, 'counting' if it is still not finished, or null when it can't be read.
 */
export async function loadWrapped(
  wallet: string,
  read: (w: string) => Promise<WrappedYear | null> = fetchWrapped,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  tries = 6,
): Promise<WrappedYear | 'counting' | null> {
  let failures = 0;
  for (let i = 0; i < tries; i++) {
    const y = await read(wallet);
    if (y?.complete) return y;
    if (!y) failures += 1;
    if (failures >= 3) return null;
    if (i < tries - 1) await wait(2500);
  }
  return 'counting';
}

/** The cards this person gets, in order. A card with nothing to show is skipped. */
export type WrappedCard = 'cover' | 'first' | 'count' | 'best' | 'people' | 'style' | 'share' | 'empty';
export function cardsFor(y: WrappedYear): WrappedCard[] {
  if (y.cashOuts === 0) return ['empty'];
  const out: WrappedCard[] = ['cover', 'first', 'count'];
  if (y.cashOuts >= 2) out.push('best');
  if (y.people >= 1) out.push('people');
  out.push('style', 'share');
  return out;
}

/** A smooth ridge through the 12 months (viewBox 0 0 780 200), the dune that is the chart on the best month card */
export function ridgePath(months: number[]): { d: string; peak: { x: number; y: number } } {
  const max = Math.max(1, ...months);
  const pts = months.map((n, i) => ({ x: 30 + i * (720 / 11), y: 170 - (n / max) * 140 }));
  let d = `M0 ${pts[0].y.toFixed(1)} L${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const mx = ((a.x + b.x) / 2).toFixed(1);
    d += ` C${mx} ${a.y.toFixed(1)} ${mx} ${b.y.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
  }
  d += ` L780 ${pts[11].y.toFixed(1)} L780 200 L0 200 Z`;
  const best = bestMonth({ months } as WrappedYear);
  return { d, peak: best ? pts[best.month] : pts[0] };
}
