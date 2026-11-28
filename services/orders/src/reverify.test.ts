/** GoodDollar's first verification lasts 3 days. People whose check ran out are told to verify once more, and keep counting for referrals. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleVerified, NOT_VERIFIED_MESSAGE, REVERIFY_MESSAGE, verifiedGate } from './verified';
import { liveChain } from './referral';

const LAPSED = '0x' + '1'.repeat(40); // verified once, 3 days ran out
const NEVER = '0x' + '2'.repeat(40);
const LINKED = '0x' + '3'.repeat(40); // connected to LAPSED
const NOW = '0x' + '4'.repeat(40); // verified right now
const ZERO = '0x' + '0'.repeat(40);
const word = (v: bigint | string) => (typeof v === 'string' ? v.slice(2).toLowerCase() : v.toString(16)).padStart(64, '0');
const status: Record<string, number> = { [LAPSED]: 1, [NEVER]: 0, [LINKED]: 0, [NOW]: 1 };
const root: Record<string, string> = { [NOW]: NOW };
const linked: Record<string, string> = { [LINKED]: LAPSED };

function answer(data: string): string {
  const who = `0x${data.slice(-40)}`;
  if (data.startsWith('0x2d0e9b46')) return '0x' + word(root[who] ?? ZERO); // getWhitelistedRoot
  if (data.startsWith('0x61320040')) return '0x' + word(linked[who] ?? ZERO); // connectedAccounts
  if (data.startsWith('0xf653b81e')) return '0x' + [1n, 1n, 192n, 42220n, BigInt(status[who] ?? 0), 0n, 0n].map(word).join(''); // identities
  throw new Error('unexpected call ' + data.slice(0, 10));
}
function chain() {
  vi.stubGlobal('fetch', vi.fn(async (_u: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    const one = (c: { id: number; params: Array<{ data: string }> }) => ({ jsonrpc: '2.0', id: c.id, result: answer(c.params[0].data) });
    return Response.json(Array.isArray(body) ? body.map(one) : one(body));
  }));
}
afterEach(() => vi.unstubAllGlobals());
const env = { REQUIRE_VERIFIED: 'true' };

describe('verify once more', () => {
  it('tells a person whose first 3 days ran out to verify once more, and a new person to verify', async () => {
    chain();
    const lapsed = (await (await verifiedGate(env, LAPSED))!.json()) as { error: string; reverify: boolean };
    expect(lapsed).toMatchObject({ error: REVERIFY_MESSAGE, reverify: true });
    const never = (await (await verifiedGate(env, NEVER))!.json()) as { error: string; reverify: boolean };
    expect(never).toMatchObject({ error: NOT_VERIFIED_MESSAGE, reverify: false });
    expect(NOT_VERIFIED_MESSAGE).not.toMatch(/once/);
    expect(await verifiedGate(env, NOW)).toBeNull();
  });
  it('GET /verified says when it is a second check', async () => {
    chain();
    expect(await (await handleVerified(env, LAPSED)).json()).toMatchObject({ verified: false, reverify: true });
    expect(await (await handleVerified(env, NEVER)).json()).toMatchObject({ verified: false, reverify: false });
  });
});

describe('referrals keep counting people whose first 3 days ran out', () => {
  it('a lapsed wallet is its own person, a wallet connected to it counts as that person, a never-verified one does not', async () => {
    chain();
    const c = liveChain({ ORDER_STORE: { get: async () => null } as unknown as KVNamespace });
    expect(await c.personOf(NOW)).toBe(NOW);
    expect(await c.personOf(LAPSED)).toBe(LAPSED);
    expect(await c.personOf(LINKED)).toBe(LAPSED);
    expect(await c.personOf(NEVER)).toBeNull();
  });
});
