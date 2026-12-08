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
