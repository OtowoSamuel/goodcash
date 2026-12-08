// Get G$ faster: live campaigns from GoodDollar partners, shown to people whose balance is below the cash out minimum.
// The list lives here (not in the app) so a campaign can be added, changed or ended with a server deploy only.
//
// Partners asked for counts: how many people tapped Open, and how many of those wallets then cashed out through
// GoodCash (in the app or on a partner site with the SDK). Each tap keeps the wallet and when it first and last tapped.

export interface Campaign {
  id: string;
  /** The partner's name and X handle, as they gave them */
  partner: string;
  handle: string;
  /** Path of the partner's logo on the GoodCash site; null shows their initials */
  logo: string | null;
  title: string;
  /** What people do, one line, in the partner's words */
  what: string;
  /** What people get, one short line */
  reward: string;
  /** Who can join and how long it runs */
  note: string;
  url: string;
  /** Milliseconds; the campaign shows only between these (null: no limit) */
  startsAt: number | null;
  endsAt: number | null;
}

export const CAMPAIGNS: Campaign[] = [
  {
    // Details from GoodBuild on 8 Dec 2026 (Telegram). Start and end dates not given yet: shown until changed here.
    id: 'goodbuild-streak',
    partner: 'GoodBuild',
    handle: '@goodbuildit',
    logo: '/partners/goodbuild.png',
    title: 'GoodBuild 28-Day Streak',
    what: 'Build and publish one small app or game each day, in one tap.',
    reward: '₦250 to ₦500 in G$ a day',
    note: '28-day streak. GoodDollar-verified people only.',
    url: 'https://goodbuildit.xyz/home/daily',
    startsAt: null,
    endsAt: null,
  },
];

export function activeCampaigns(now = Date.now(), list: Campaign[] = CAMPAIGNS): Campaign[] {
  return list.filter((c) => (c.startsAt === null || now >= c.startsAt) && (c.endsAt === null || now < c.endsAt));
}

export interface TapRecord {
  first: number;
  last: number;
  taps: number;
}

/** One record per campaign and wallet. Returns false when the campaign is unknown or not live, or the wallet is not a wallet. */
export async function recordCampaignTap(store: KVNamespace, id: string, wallet: string, now = Date.now()): Promise<boolean> {
  if (!activeCampaigns(now).some((c) => c.id === id)) return false;
  if (!/^0x[0-9a-fA-F]{40}$/.test(wallet)) return false;
  const key = `ctap:${id}:${wallet.toLowerCase()}`;
  const prev = (await store.get(key, 'json').catch(() => null)) as TapRecord | null;
  const next: TapRecord = prev ? { first: prev.first, last: now, taps: prev.taps + 1 } : { first: now, last: now, taps: 1 };
  await store.put(key, JSON.stringify(next));
  return true;
}
