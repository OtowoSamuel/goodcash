import { describe, expect, it } from 'vitest';
import { gForNaira, getCashoutRate } from './rate';

describe('gForNaira (cash out by naira)', () => {
  const ngn = 1450;
  it('finds the smallest whole G$ that gives at least the naira typed', () => {
    const r = gForNaira(5000, ngn, 1_000_000)!;
    expect(r.short).toBe(false);
    expect(getCashoutRate(r.g, 123.48, ngn).netNaira).toBeGreaterThanOrEqual(5000);
    expect(getCashoutRate(r.g - 1, 123.48, ngn).netNaira).toBeLessThan(5000);
  });
  it('says when the whole balance is not enough', () => {
    expect(gForNaira(1_000_000, ngn, 20_000)).toEqual({ g: 20_000, short: true });
  });
  it('gives nothing without a naira price or an amount', () => {
    expect(gForNaira(5000, null, 1_000_000)).toBeNull();
    expect(gForNaira(0, ngn, 1_000_000)).toBeNull();
  });
});
