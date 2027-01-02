import { useEffect, useSyncExternalStore } from 'react';
import { ORDERS_API_BASE } from './rate';

/**
 * Invite friends (board draft 6, 31 Dec 2026): G$ for each friend who claims on 3 days and gets the first cash out
 * bonus. The server decides everything (services/orders/src/invite.ts). 'off' means the round is not running.
 */
export interface InviteFriend { name: string | null; avatar: number; days: number; done: boolean; paid: boolean; /** Needs the GoodDollar face check first */ check?: boolean }
export interface Invite { state: 'open' | 'over'; rewardG: number; need: number; earnedG: number; done: number; waiting: number; verified: boolean; friends: InviteFriend[] }

/** Null when the round is off, so nothing is promised by mistake. Undefined when there was no answer. */
export async function fetchInvite(wallet: string, fetchImpl: typeof fetch = fetch): Promise<Invite | null | undefined> {
  try {
    const res = await fetchImpl(`${ORDERS_API_BASE}/invite/me?wallet=${encodeURIComponent(wallet)}`);
    if (!res.ok) return undefined;
    const d = (await res.json()) as Partial<Invite>;
    return (d.state === 'open' || d.state === 'over') && typeof d.rewardG === 'number' && typeof d.need === 'number' && Array.isArray(d.friends) ? (d as Invite) : null;
  } catch {
    return undefined;
  }
}

/** The last real answer for each wallet. Home asks early, so the right Invite screen opens at once. */
const known = new Map<string, Invite | null>();
const asking = new Map<string, Promise<void>>();
const watchers = new Set<() => void>();
const watch = (tell: () => void) => {
  watchers.add(tell);
  return () => void watchers.delete(tell);
};

/** Asks the server again. With no answer in 6 seconds it gives up and keeps what was known. */
export function loadInvite(wallet: string): Promise<void> {
  const now = asking.get(wallet);
  if (now) return now;
  const job = Promise.race([fetchInvite(wallet), new Promise<undefined>((r) => setTimeout(r, 6000))]).then((v) => {
    asking.delete(wallet);
    if (v === undefined) return;
    known.set(wallet, v);
    watchers.forEach((tell) => tell());
  });
  asking.set(wallet, job);
  return job;
}

/** What is known for this wallet: the round, null when it is off, undefined when not known yet. */
export function useInvite(wallet: string | null | undefined): Invite | null | undefined {
  useEffect(() => {
    if (wallet && !known.has(wallet)) void loadInvite(wallet);
  }, [wallet]);
  return useSyncExternalStore(watch, () => (wallet ? known.get(wallet) : null));
}

/** Opens WhatsApp with the text ready; the person picks who gets it. */
export const whatsAppLink = (text: string): string => `https://wa.me/?text=${encodeURIComponent(text)}`;
