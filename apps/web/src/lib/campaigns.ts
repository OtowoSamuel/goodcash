import { ORDERS_API_BASE } from './rate';

/** A live partner campaign for Get G$ faster. The server keeps the list; see services/orders/src/campaigns.ts. */
export interface Campaign {
  id: string;
  partner: string;
  handle: string;
  logo: string | null;
  title: string;
  what: string;
  reward: string;
  note: string;
  url: string;
}

/** The campaigns live now; an empty list when the server can't be reached (the card then simply doesn't show) */
export async function fetchCampaigns(): Promise<Campaign[]> {
  try {
    const res = await fetch(`${ORDERS_API_BASE}/campaigns`);
    if (!res.ok) return [];
    const data = (await res.json()) as { campaigns?: Campaign[] };
    return Array.isArray(data.campaigns) ? data.campaigns.filter((c) => /^https:\/\//.test(c.url)) : [];
  } catch {
    return [];
  }
}

/** Count a tap on Open for the partner. Never waits and never fails the tap. */
export function countCampaignTap(id: string, wallet: string): void {
  try {
    void fetch(`${ORDERS_API_BASE}/campaigns/tap`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, wallet }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* counting is never worth an error */
  }
}
