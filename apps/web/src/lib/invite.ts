import { ORDERS_API_BASE } from './rate';

/**
 * Invite friends (board draft 6, 31 Dec 2026): G$ for each friend who claims on 3 days and gets the first cash out
 * bonus. The server decides everything (services/orders/src/invite.ts). 'off' means the round is not running.
 */
export interface InviteFriend { name: string | null; avatar: number; days: number; done: boolean; paid: boolean }
export interface Invite { state: 'open' | 'over'; rewardG: number; need: number; earnedG: number; done: number; waiting: number; verified: boolean; friends: InviteFriend[] }

/** Null when the round is off or the answer cannot be read, so nothing is promised by mistake. */
export async function fetchInvite(wallet: string, fetchImpl: typeof fetch = fetch): Promise<Invite | null> {
  try {
    const res = await fetchImpl(`${ORDERS_API_BASE}/invite/me?wallet=${encodeURIComponent(wallet)}`);
    if (!res.ok) return null;
    const d = (await res.json()) as Partial<Invite>;
    return (d.state === 'open' || d.state === 'over') && typeof d.rewardG === 'number' && typeof d.need === 'number' && Array.isArray(d.friends) ? (d as Invite) : null;
  } catch {
    return null;
  }
}

/** Opens WhatsApp with the text ready; the person picks who gets it. */
export const whatsAppLink = (text: string): string => `https://wa.me/?text=${encodeURIComponent(text)}`;
