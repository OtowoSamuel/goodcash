import { describe, expect, it, vi } from 'vitest';
import { encodeAbiParameters, keccak256, toHex } from 'viem';
import { askClaimGas, canTryClaim, confirmClaim, friendlyClaimError, needsClaimGas, readClaim, reportClaim, timeUntil, UBI_SCHEME } from './claim';

const W = '0x2222222222222222222222222222222222222222';
const DAY = 24 * 3600 * 1000;

function client(over: Partial<Record<string, unknown>> = {}) {
  return {
    readContract: vi.fn(async ({ functionName }: { functionName: string }) => {
      if (functionName === 'checkEntitlement') return (over.entitlement as bigint) ?? 0n;
      if (functionName === 'periodStart') return 1_677_672_000n;
      if (functionName === 'currentDay') return 1364n;
      throw new Error('unknown');
    }),
    getBalance: vi.fn(async () => (over.balance as bigint) ?? 0n),
    getGasPrice: vi.fn(async () => 200_000_000_000n),
    waitForTransactionReceipt: vi.fn(async () => over.receipt),
  } as never;
}

describe('readClaim', () => {
  it('says how much is ready now', async () => {
    expect(await readClaim(W, client({ entitlement: 120_872_477_983_376_388_903n }))).toEqual({ readyG: 120.8724, nextAt: 0 });
  });

  it('says when the next claim opens once today is claimed', async () => {
    const dayStart = 1_677_672_000_000 + 1364 * DAY;
    expect(await readClaim(W, client(), dayStart + 1000)).toEqual({ readyG: 0, nextAt: dayStart + DAY });
  });
});

describe('needsClaimGas', () => {
  it('asks for the fee below twice what a claim costs', async () => {
    expect(await needsClaimGas(W, client({ balance: 10n ** 16n }))).toBe(true); // 0.01 CELO
    expect(await needsClaimGas(W, client({ balance: 99n * 10n ** 15n }))).toBe(true); // 0.099 CELO: a real wallet refused
    expect(await needsClaimGas(W, client({ balance: 14n * 10n ** 16n }))).toBe(false); // 0.14 CELO
  });
  it('lets a person try when no fee came but the plain cost is there', async () => {
    expect(await canTryClaim(W, client({ balance: 8n * 10n ** 16n }))).toBe(true);
    expect(await canTryClaim(W, client({ balance: 5n * 10n ** 16n }))).toBe(false);
  });
});

describe('askClaimGas', () => {
  it('passes on the server answer and treats anything else as refused', async () => {
    const f = (body: unknown) => vi.fn(async () => Response.json(body)) as unknown as typeof fetch;
    expect(await askClaimGas(W, f({ ok: true, status: 'sent' }))).toBe('sent');
    expect(await askClaimGas(W, f({ ok: false, reason: 'refused' }))).toBe('refused');
  });
});

describe('reportClaim', () => {
  const TX = `0x${'a'.repeat(64)}`;
  it('sends the wallet and transaction to GoodCash and stops once recorded', async () => {
    const f = vi.fn(async () => Response.json({ ok: true, status: 'recorded', g: 119 })) as unknown as typeof fetch;
    expect(await reportClaim(W, TX, f, { everyMs: 0 })).toBe(true);
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = (f as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/claim\/record$/);
    expect(JSON.parse(String(init.body))).toEqual({ wallet: W.toLowerCase(), tx: TX });
  });
  it('tries again while the claim is still reaching the server, then gives up quietly', async () => {
    const f = vi.fn(async () => Response.json({ ok: false, reason: 'pending' })) as unknown as typeof fetch;
    expect(await reportClaim(W, TX, f, { tries: 3, everyMs: 0 })).toBe(false);
    expect(f).toHaveBeenCalledTimes(3);
  });
  it('does not retry a claim the server refuses, and never throws on network trouble', async () => {
    const refused = vi.fn(async () => Response.json({ ok: false, reason: 'too_old' })) as unknown as typeof fetch;
    expect(await reportClaim(W, TX, refused, { everyMs: 0 })).toBe(false);
    expect(refused).toHaveBeenCalledTimes(1);
    const down = vi.fn(async () => { throw new Error('offline'); }) as unknown as typeof fetch;
    expect(await reportClaim(W, TX, down, { tries: 2, everyMs: 0 })).toBe(false);
  });
});

describe('confirmClaim', () => {
  it('reads the G$ received from the claim event', async () => {
    const topic = keccak256(toHex('UBIClaimed(address,uint256)'));
    const log = { address: UBI_SCHEME, topics: [topic, `0x${'0'.repeat(24)}${W.slice(2)}`], data: encodeAbiParameters([{ type: 'uint256' }], [120_500_000_000_000_000_000n]) };
    expect(await confirmClaim('0xabc', client({ receipt: { status: 'success', logs: [log] } }))).toBe(120.5);
  });

  it('throws when the claim failed on the chain', async () => {
    await expect(confirmClaim('0xabc', client({ receipt: { status: 'reverted', logs: [] } }))).rejects.toThrow('CLAIM_FAILED');
  });
});

describe('plain words', () => {
  it('counts down in hours and minutes', () => {
    expect(timeUntil(5 * 3600_000 + 12 * 60_000, 0)).toBe('5h 12m');
    expect(timeUntil(12 * 60_000, 0)).toBe('12m');
    expect(timeUntil(30_000, 0)).toBe('less than a minute');
  });

  it('explains a cancel and a missing fee without jargon', () => {
    expect(friendlyClaimError({ code: 4001 })).toMatch(/cancelled/);
    expect(friendlyClaimError(new Error('NO_GAS'))).toMatch(/little CELO/);
    expect(friendlyClaimError(new Error('boom'))).toMatch(/Nothing was taken/);
  });
});
