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

/** Midnight at the start of a day, Nigeria time (UTC+1). Month is 1 to 12. */
function wat(y: number, m: number, d: number): number {
  return Date.UTC(y, m - 1, d) - 3600_000;
}
/** The end of a day (11:59 pm and after), Nigeria time: the next midnight. */
function watEnd(y: number, m: number, d: number): number {
  return wat(y, m, d) + 86400_000;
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
  // GoodDrops, details sent 12 Dec 2026. Dates are Nigeria time (UTC+1); each one ends at 11:59 pm on its last day.
  // They asked for the referral race and the welcome chest first: both pay right away.
  {
    id: 'gooddrops-referral-race',
    partner: 'GoodDrops',
    handle: '@gooddropss',
    logo: '/partners/gooddrops.png',
    title: 'Referral race',
    what: 'Invite friends who get verified and claim or hide their first drop.',
    reward: '4,500 G$ per friend, paid right away',
    note: 'Pays from 3 friends (13,500 G$ at once), no limit. Ends 3 Jan, while the 700,000 G$ pot lasts. GoodDollar-verified people only.',
    url: 'https://gooddrops.xyz/competition',
    startsAt: wat(2026, 12, 12),
    endsAt: watEnd(2027, 1, 3),
  },
  {
    id: 'gooddrops-welcome-chest',
    partner: 'GoodDrops',
    handle: '@gooddropss',
    logo: '/partners/gooddrops.png',
    title: 'Welcome chest',
    what: 'Sign up and get verified, and a chest is hidden right where you are standing.',
    reward: '150 to 1,500 G$, right away',
    note: 'New GoodDollar-verified players, one chest each.',
    url: 'https://gooddrops.xyz',
    startsAt: null,
    endsAt: null,
  },
  {
    id: 'gooddrops-hunt-streak',
    partner: 'GoodDrops',
    handle: '@gooddropss',
    logo: '/partners/gooddrops.png',
    title: 'Hunt streak',
    what: 'Find drops on 3 different days in a week.',
    reward: 'Up to 2,000 G$ a week, paid every Monday',
    note: '13 Dec to 2 Jan. GoodDollar-verified people only, no sign-up needed.',
    url: 'https://gooddrops.xyz',
    startsAt: wat(2026, 12, 13),
    endsAt: watEnd(2027, 1, 2),
  },
  {
    id: 'gooddrops-points-race-1',
    partner: 'GoodDrops',
    handle: '@gooddropss',
    logo: '/partners/gooddrops.png',
    title: 'Points race',
    what: 'Hide and find G$ drops around town and bring friends to climb the leaderboard.',
    reward: 'Top 10 share 350,000 G$, up to 70,000 G$ each',
    note: 'Ends 20 Dec, paid 21 Dec. GoodDollar-verified people only.',
    url: 'https://gooddrops.xyz/competition',
    startsAt: wat(2026, 12, 12),
    endsAt: watEnd(2026, 12, 20),
  },
  {
    id: 'gooddrops-points-race-2',
    partner: 'GoodDrops',
    handle: '@gooddropss',
    logo: '/partners/gooddrops.png',
    title: 'Points race 2',
    what: 'Hide and find G$ drops around town and bring friends to climb the leaderboard.',
    reward: 'Top 10 share 300,000 G$',
    note: '26 Dec to 3 Jan, paid 4 Jan. GoodDollar-verified people only.',
    url: 'https://gooddrops.xyz/competition',
    startsAt: wat(2026, 12, 26),
    endsAt: watEnd(2027, 1, 3),
  },
  {
    id: 'gooddrops-content',
    partner: 'GoodDrops',
    handle: '@gooddropss',
    logo: '/partners/gooddrops.png',
    title: 'Content competition',
    what: 'Post a video, thread or cash out story about GoodDrops on X.',
    reward: 'Up to 60,000 G$, plus 15 draw prizes of 3,000 G$',
    note: 'Ends 30 Dec, paid 4 Jan. Tag @gooddropss @usegoodcash @gooddollarorg @Celo and follow @gooddropss and @usegoodcash. GoodDollar-verified people only.',
    url: 'https://gooddrops.xyz/content',
    startsAt: wat(2026, 12, 12),
    endsAt: watEnd(2026, 12, 30),
  },
  {
    id: 'gooddrops-feedback',
    partner: 'GoodDrops',
    handle: '@gooddropss',
    logo: '/partners/gooddrops.png',
    title: 'Feedback challenge',
    what: 'Answer 6 quick questions about GoodDrops.',
    reward: 'Up to 8,000 G$',
    note: 'Ends 19 Dec, paid 21 Dec. GoodDollar-verified people with a GoodDrops username, one entry each.',
    url: 'https://gooddrops.xyz/feedback',
    startsAt: wat(2026, 12, 12),
    endsAt: watEnd(2026, 12, 19),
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
