import { describe, expect, it } from 'vitest';
import { recordBonusAnswer, recordBonusStep } from './bonusSteps';
import type { FirstBonusEnv } from './firstBonus';

const W = '0xDeaDbeefdEAdbeefdEadbEEFdeadbeEFdEaDbeeF';
const w = W.toLowerCase();
const NOW = Date.UTC(2027, 0, 5, 12);

function setup(o: { claims?: number; enabled?: string; broken?: boolean } = {}) {
  const m = new Map<string, unknown>();
  const values = new Map<string, string>([[`claimw:${w}`, JSON.stringify({ n: o.claims ?? 3, first: 1, last: 2 })]]);
  const env = {
    FIRST_BONUS_ENABLED: o.enabled ?? 'true', FIRST_BONUS_UNTIL: '2027-01-31T22:59:59Z',
    ORDER_STORE: {
      get: async (k: string) => values.get(k) ?? null,
      put: async (k: string, v: string, opt: { metadata: unknown }) => { if (o.broken) throw new Error('down'); values.set(k, v); m.set(k, opt.metadata); },
    },
  } as unknown as FirstBonusEnv;
  return { env, m };
}

describe('first cash out bonus: steps reached', () => {
  it('keeps each step once, with the first time', async () => {
    const s = setup();
    for (const [i, step] of ['open', 'join', 'bank', 'open'].entries()) expect(await recordBonusStep(s.env, { wallet: W, step }, NOW + i)).toBe(true);
    expect(Object.fromEntries(s.m)).toEqual({ [`fbstep:${w}:open`]: { at: NOW }, [`fbstep:${w}:join`]: { at: NOW + 1 }, [`fbstep:${w}:bank`]: { at: NOW + 2 } });
  });

  it('writes nothing for a wrong step, a wrong wallet, too few claims, or when the bonus is off', async () => {
    const s = setup();
    for (const body of [null, {}, { wallet: W, step: 'paid' }, { wallet: W, step: 'ask' }, { wallet: '0x12', step: 'open' }]) expect(await recordBonusStep(s.env, body, NOW)).toBe(false);
    const few = setup({ claims: 2 }), off = setup({ enabled: 'false' });
    for (const t of [few, off]) expect(await recordBonusStep(t.env, { wallet: W, step: 'open' }, NOW)).toBe(false);
    expect(s.m.size + few.m.size + off.m.size).toBe(0);
  });

  it('keeps the last answer, but not one that was never proven to be theirs', async () => {
    const s = setup();
    await recordBonusAnswer(s.env, W, { ok: false, reason: 'bad_signature' }, NOW);
    expect(s.m.size).toBe(0);
    await recordBonusAnswer(s.env, W, { ok: false, reason: 'bank_used' }, NOW);
    expect(s.m.get(`fbstep:${w}:ask`)).toEqual({ at: NOW, r: 'bank_used', c: 1 });
    await recordBonusAnswer(s.env, W, { ok: true, g: 4943, hash: '0xab' }, NOW + 1);
    expect(s.m.get(`fbstep:${w}:ask`)).toEqual({ at: NOW + 1, r: 'paid', c: 2 });
  });

  it('never throws when storage is down, so a paid bonus still says paid', async () => {
    await expect(recordBonusAnswer(setup({ broken: true }).env, W, { ok: true, g: 1, hash: '0xab' }, NOW)).resolves.toBeUndefined();
  });
});
