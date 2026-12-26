/**
 * Save for something (board Six ideas, 26 Dec 2026): one goal, a name and a G$ amount, kept on this device. The goal
 * is in G$ (founder, 26 Dec) because the G$ price moves: the sand only rises or falls when the balance does, never
 * with the price. What it is worth in naira today is shown beside it. The G$ stays in the person's own wallet;
 * GoodCash holds nothing.
 */
import { safeStorage } from './safeStorage';

export interface Goal {
  name: string;
  /** The goal in G$ */
  g: number;
}

export const GOAL_NAME_MAX = 24;
export const GOAL_MIN = 100;
export const GOAL_MAX = 100_000_000;

// v2: the goal is in G$ (the first version, never released, was in naira)
const key = (wallet: string) => `goodcash_goal2_${wallet.toLowerCase()}`;

export function cleanGoalName(raw: string): string {
  return raw.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').replace(/\s+/g, ' ').trim().slice(0, GOAL_NAME_MAX);
}

/** A whole G$ amount from what was typed, or null */
export function goalAmount(raw: string): number | null {
  const t = raw.replace(/[,\s]|G\$/g, '');
  if (!/^\d{1,9}$/.test(t)) return null;
  const n = Number(t);
  return n >= GOAL_MIN && n <= GOAL_MAX ? n : null;
}

export function readGoal(wallet: string): Goal | null {
  try {
    const g = JSON.parse(safeStorage.getItem(key(wallet)) ?? 'null') as Goal | null;
    if (!g || typeof g.name !== 'string' || typeof g.g !== 'number') return null;
    const name = cleanGoalName(g.name);
    return name && g.g >= GOAL_MIN && g.g <= GOAL_MAX ? { name, g: Math.round(g.g) } : null;
  } catch {
    return null;
  }
}

export function saveGoal(wallet: string, goal: Goal | null): void {
  if (!goal) safeStorage.removeItem(key(wallet));
  else safeStorage.setItem(key(wallet), JSON.stringify(goal));
}

/** Whole percent, 0 to 100 */
export function goalPercent(haveG: number, goal: Goal): number {
  if (!(haveG > 0)) return 0;
  return Math.min(100, Math.floor((haveG / goal.g) * 100));
}
