/** When a wallet first used GoodCash: its first counted top-up, or its first cash out on either contract. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { liveChain } from './referral';

const W = '0x' + 'ab'.repeat(20);
const store = (raw: string | null) => ({ get: async (k: string) => (k === `topupwallet:${W}` ? raw : null) }) as unknown as KVNamespace;
const logs = (byRouter: Record<string, number[]>) =>
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const u = new URL(url);
    expect(u.searchParams.get('topic1')).toBe(`0x${'0'.repeat(24)}${W.slice(2)}`);
    const times = byRouter[u.searchParams.get('address')!.toLowerCase()] ?? [];
    return Response.json(times.length ? { status: '1', result: times.map((t) => ({ timeStamp: '0x' + t.toString(16) })) } : { status: '0', message: 'No logs found', result: [] });
  }));
afterEach(() => vi.unstubAllGlobals());
const V1 = '0xa4338586d4b2f0e1641c54b8cf0d53cd06b5c407';
const V2 = '0x546698368a246539df5e641edc2b79c5782ea359';

describe('firstUseAt', () => {
  it('is null for a wallet that never used GoodCash', async () => {
    logs({});
    expect(await liveChain({ ORDER_STORE: store(null), ROUTER_V2_ADDRESS: V2 }).firstUseAt(W)).toBeNull();
  });
  it('takes the earliest of a top-up and cash outs on both contracts', async () => {
    logs({ [V1]: [2_000], [V2]: [1_500, 3_000] });
    expect(await liveChain({ ORDER_STORE: store(JSON.stringify({ n: 1, first: 1_800_000 })), ROUTER_V2_ADDRESS: V2 }).firstUseAt(W)).toBe(1_500_000);
    logs({});
    expect(await liveChain({ ORDER_STORE: store(JSON.stringify({ n: 2, first: 1_800_000 })), ROUTER_V2_ADDRESS: V2 }).firstUseAt(W)).toBe(1_800_000);
  });
  it('treats an old top-up marker with no date as long ago', async () => {
    logs({});
    expect(await liveChain({ ORDER_STORE: store('1'), ROUTER_V2_ADDRESS: V2 }).firstUseAt(W)).toBe(0);
  });
  it('throws rather than guess when the explorer fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 502 })));
    await expect(liveChain({ ORDER_STORE: store(null), ROUTER_V2_ADDRESS: V2 }).firstUseAt(W)).rejects.toThrow();
  });
});
