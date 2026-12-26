/**
 * Save for something (board Six ideas, 26 Dec 2026): one goal, a name and a naira amount, kept on this device. The
 * G$ stays in the person's own wallet; the goal only shows how far their balance has come, at today's price after
 * fees. GoodCash holds nothing.
 */
import { safeStorage } from './safeStorage';

export interface Goal {
  name: string;
  naira: number;
}

export const GOAL_NAME_MAX = 24;
export const GOAL_MIN = 500;
export const GOAL_MAX = 10_000_000;

const key = (wallet: string) => `goodcash_goal_${wallet.toLowerCase()}`;

export function cleanGoalName(raw: string): string {
  return raw.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').replace(/\s+/g, ' ').trim().slice(0, GOAL_NAME_MAX);
}

/** A whole naira amount from what was typed, or null */
export function goalAmount(raw: string): number | null {
  const t = raw.replace(/[₦,\s]/g, '');
  if (!/^\d{1,8}$/.test(t)) return null;
  const n = Number(t);
  return n >= GOAL_MIN && n <= GOAL_MAX ? n : null;
}

export function readGoal(wallet: string): Goal | null {
  try {
    const g = JSON.parse(safeStorage.getItem(key(wallet)) ?? 'null') as Goal | null;
    if (!g || typeof g.name !== 'string' || typeof g.naira !== 'number') return null;
    const name = cleanGoalName(g.name);
    return name && g.naira >= GOAL_MIN && g.naira <= GOAL_MAX ? { name, naira: Math.round(g.naira) } : null;
  } catch {
    return null;
  }
}

export function saveGoal(wallet: string, goal: Goal | null): void {
  if (!goal) safeStorage.removeItem(key(wallet));
  else safeStorage.setItem(key(wallet), JSON.stringify(goal));
}

/** Whole percent, 0 to 100 */
export function goalPercent(have: number, goal: Goal): number {
  if (!(have > 0)) return 0;
  return Math.min(100, Math.floor((have / goal.naira) * 100));
}
