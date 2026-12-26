import { describe, expect, it } from 'vitest';
import { buildWrapped, lagosParts, pickStyle } from './wrapped';

const t = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const deps = (naira: Record<string, number> = {}, names: Record<string, string> = {}) => ({
  nairaOf: async (tx: string) => naira[tx] ?? null,
  nameOf: async (w: string) => names[w] ?? null,
});

describe('wrapped', () => {
  it('uses Lagos time: 23:30 UTC on 31 Dec 2025 is already 2026 in Lagos', () => {
    expect(lagosParts(t('2025-12-31T23:30:00Z'))).toEqual({ year: 2026, month: 0, hour: 0 });
  });

  it('counts only 2026 cash outs above the floor, by month, with the first and biggest', async () => {
    const swaps = [
      { txHash: 'a', at: t('2026-09-14T10:00:00Z'), usdt: 1.6 },
      { txHash: 'b', at: t('2026-11-22T10:00:00Z'), usdt: 6 },
      { txHash: 'c', at: t('2026-11-23T10:00:00Z'), usdt: 0.2 }, // too small to pay out
      { txHash: 'd', at: t('2025-06-01T10:00:00Z'), usdt: 5 }, // last year
    ];
    const w = await buildWrapped(2026, swaps, [], deps({ a: 2410, b: 9120 }));
    expect(w.cashOuts).toBe(2);
    expect(w.months[8]).toBe(1);
    expect(w.months[10]).toBe(1);
    expect(w.first).toEqual({ at: swaps[0].at, naira: 2410 });
    expect(w.biggest).toEqual({ at: swaps[1].at, naira: 9120 });
    expect(w.totalNaira).toBe(11530);
    expect(w.nairaComplete).toBe(true);
  });

  it('marks naira incomplete when an amount is missing, and counts people with up to 3 names', async () => {
    const sends = ['0xA', '0xa', '0xB', '0xC', '0xD'].map((to) => ({ to, at: t('2026-05-01T10:00:00Z') }));
    const w = await buildWrapped(2026, [{ txHash: 'x', at: t('2026-03-01T10:00:00Z'), usdt: 2 }], sends, deps({}, { '0xa': 'ada', '0xc': 'tunde', '0xd': 'bola' }));
    expect(w.nairaComplete).toBe(false);
    expect(w.first?.naira).toBeNull();
    expect(w.people).toBe(4);
    expect(w.names).toEqual(['ada', 'tunde', 'bola']);
    expect(w.style).toBe('sharer');
  });

  it('an empty year has no first cash out and is a fresh start', async () => {
    const w = await buildWrapped(2026, [], [], deps());
    expect(w.cashOuts).toBe(0);
    expect(w.first).toBeNull();
    expect(w.nairaComplete).toBe(false);
    expect(w.style).toBe('freshStart');
  });

  it('picks the style in order', () => {
    const m = (n: number) => Array.from({ length: 12 }, (_, i) => (i < n ? 1 : 0));
    expect(pickStyle({ months: m(5), people: 3, biggestNaira: 0, earlyShare: 0, cashOuts: 5 })).toBe('sharer');
    expect(pickStyle({ months: m(4), people: 0, biggestNaira: 50000, earlyShare: 1, cashOuts: 4 })).toBe('steady');
    expect(pickStyle({ months: m(1), people: 0, biggestNaira: 10000, earlyShare: 1, cashOuts: 3 })).toBe('bigMover');
    expect(pickStyle({ months: m(2), people: 0, biggestNaira: 900, earlyShare: 0.7, cashOuts: 3 })).toBe('earlyBird');
    expect(pickStyle({ months: m(2), people: 0, biggestNaira: 900, earlyShare: 0.7, cashOuts: 2 })).toBe('freshStart');
  });
});

import { bestMonthRun, buildMilestones } from './wrapped';
describe('milestones', () => {
  it('finds the longest run of months, across a new year', () => {
    const at = (iso: string) => Math.floor(Date.parse(iso) / 1000);
    expect(bestMonthRun([at('2026-11-02T10:00:00Z'), at('2026-12-05T10:00:00Z'), at('2027-01-03T10:00:00Z'), at('2026-08-01T10:00:00Z')])).toBe(3);
    expect(bestMonthRun([])).toBe(0);
  });
  it('lists what is reached, counting only real cash outs', () => {
    const swaps = Array.from({ length: 6 }, (_, i) => ({ txHash: String(i), at: 1790000000 + i * 86400, usdt: i === 0 ? 0.1 : 2 }));
    const m = buildMilestones(swaps, 1, 0);
    expect(m.cashOuts).toBe(5);
    expect(m.reached).toEqual(['first', 'five', 'firstSend']);
  });
});
