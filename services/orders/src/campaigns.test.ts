import { describe, expect, it } from 'vitest';
import { activeCampaigns, recordCampaignTap, type Campaign } from './campaigns';

class MapKV {
  m = new Map<string, string>();
  async get(k: string, type?: string): Promise<any> {
    const v = this.m.get(k) ?? null;
    return v !== null && type === 'json' ? JSON.parse(v) : v;
  }
  async put(k: string, v: string) {
    this.m.set(k, v);
  }
}

const base: Campaign = { id: 'x', partner: 'P', handle: '@p', logo: null, title: 'T', what: 'W', reward: 'R', note: 'N', url: 'https://p.xyz', startsAt: null, endsAt: null };

describe('Get G$ faster campaigns', () => {
  it('shows a campaign only between its start and end', () => {
    const list = [{ ...base, id: 'later', startsAt: 2000 }, { ...base, id: 'over', endsAt: 1000 }, { ...base, id: 'live', startsAt: 500, endsAt: 5000 }];
    expect(activeCampaigns(1500, list).map((c) => c.id)).toEqual(['live']);
  });

  it('GoodBuild is live and goes to its daily page', () => {
    const c = activeCampaigns().find((x) => x.id === 'goodbuild-streak');
    expect(c?.url).toBe('https://goodbuildit.xyz/home/daily');
  });

  it('GoodDrops campaigns open and close on Nigeria time', () => {
    const ids = (iso: string) => activeCampaigns(Date.parse(iso)).map((c) => c.id).filter((id) => id.startsWith('gooddrops'));
    // 12 Dec 2026, 13:00 Nigeria: race 1, referral, chest, content, feedback (hunt streak starts tomorrow)
    expect(ids('2026-12-12T12:00:00Z')).toEqual(['gooddrops-referral-race', 'gooddrops-welcome-chest', 'gooddrops-points-race-1', 'gooddrops-content', 'gooddrops-feedback']);
    // 19 Dec 11:59 pm Nigeria the feedback challenge is still on; at midnight it is gone
    expect(ids('2026-12-19T22:59:00Z')).toContain('gooddrops-feedback');
    expect(ids('2026-12-19T23:00:00Z')).not.toContain('gooddrops-feedback');
    // Between the two races neither race shows
    expect(ids('2026-12-23T12:00:00Z').filter((id) => id.includes('race-'))).toEqual([]);
    // 4 Jan: only the welcome chest is left
    expect(ids('2027-01-04T12:00:00Z')).toEqual(['gooddrops-welcome-chest']);
  });

  it('counts taps per wallet, keeping the first tap', async () => {
    const kv = new MapKV();
    const w = '0xEDb1b4d54a2DcAf42EAb09ABFdDB0C88a0852325';
    expect(await recordCampaignTap(kv as unknown as KVNamespace, 'goodbuild-streak', w, 100)).toBe(true);
    expect(await recordCampaignTap(kv as unknown as KVNamespace, 'goodbuild-streak', w, 200)).toBe(true);
    expect(JSON.parse(kv.m.get(`ctap:goodbuild-streak:${w.toLowerCase()}`)!)).toEqual({ first: 100, last: 200, taps: 2 });
    expect(await recordCampaignTap(kv as unknown as KVNamespace, 'nope', w)).toBe(false);
    expect(await recordCampaignTap(kv as unknown as KVNamespace, 'goodbuild-streak', 'not-a-wallet')).toBe(false);
    expect(kv.m.size).toBe(1);
  });
});
