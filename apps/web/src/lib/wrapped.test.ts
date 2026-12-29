import { describe, expect, it } from 'vitest';
import { WRAPPED_FROM, WRAPPED_UNTIL, bestMonth, cardsFor, cashedOutThisYear, dayMonth, fetchWrapped, peopleLine, wrappedOpen, type WrappedYear } from './wrapped';

const year = (over: Partial<WrappedYear> = {}): WrappedYear => ({
  year: 2026, cashOuts: 12, months: [0, 0, 0, 0, 0, 0, 0, 0, 2, 3, 4, 3], first: { at: 1789380000, naira: 2410 }, biggest: null,
  totalNaira: 0, nairaComplete: false, people: 0, names: [], style: 'steady', complete: true, ...over,
});

describe('wrapped lib', () => {
  it('is on Home from 27 Dec 2026 to 7 Jan 2027, Lagos time', () => {
    expect(wrappedOpen(WRAPPED_FROM, '', false)).toBe(false);
    expect(wrappedOpen(WRAPPED_FROM - 1, '', true)).toBe(false);
    expect(wrappedOpen(WRAPPED_FROM, '', true)).toBe(true);
    expect(wrappedOpen(WRAPPED_UNTIL - 1, '', true)).toBe(true);
    expect(wrappedOpen(WRAPPED_UNTIL, '', true)).toBe(false);
    expect(wrappedOpen(0, '?wrapped=show')).toBe(true);
  });

  it('skips cards with nothing to show', () => {
    expect(cardsFor(year({ cashOuts: 0 }))).toEqual(['empty']);
    expect(cardsFor(year({ cashOuts: 1, people: 0 }))).toEqual(['cover', 'first', 'count', 'style', 'share']);
    expect(cardsFor(year({ people: 2 }))).toEqual(['cover', 'first', 'count', 'best', 'people', 'style', 'share']);
  });

  it('finds the best month, the latest on a tie', () => {
    expect(bestMonth(year({ months: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1] }))).toEqual({ month: 11, count: 1 });
    expect(bestMonth(year({ months: Array(12).fill(0) }))).toBeNull();
  });

  it('names people kindly', () => {
    expect(peopleLine(year({ people: 3, names: ['ada', 'tunde'] }))).toBe('@ada, @tunde and one more.');
    expect(peopleLine(year({ people: 2, names: ['ada', 'tunde'] }))).toBe('@ada and @tunde.');
    expect(peopleLine(year({ people: 1, names: [] }))).toBe('One person got G$ from you.');
    expect(peopleLine(year({ people: 9, names: ['ada'] }))).toBe('@ada and 8 more.');
  });

  it('shows dates in Lagos time with short months', () => {
    expect(dayMonth(Date.parse('2026-09-13T23:30:00Z') / 1000)).toBe('14 Sept');
  });

  it('reads the year and refuses a broken answer', async () => {
    const ok = (body: unknown) => (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;
    expect((await fetchWrapped('0x1', ok(year({ names: ['a', 'b', 'c', 'd'] }))))?.names).toEqual(['a', 'b', 'c']);
    expect(await fetchWrapped('0x1', ok({ nope: 1 }))).toBeNull();
    expect(await fetchWrapped('0x1', (async () => { throw new Error('offline'); }) as unknown as typeof fetch)).toBeNull();
  });
});

import { loadWrapped } from './wrapped';
describe('loadWrapped', () => {
  it('asks again until the server has read the whole wallet', async () => {
    let n = 0;
    const r = await loadWrapped('0x1', async () => year({ complete: ++n >= 3, cashOuts: n }), async () => {});
    expect(r).toMatchObject({ complete: true, cashOuts: 3 });
  });
  it('says "counting" when it is still not finished, and null after repeated failures', async () => {
    expect(await loadWrapped('0x1', async () => year({ complete: false }), async () => {}, 4)).toBe('counting');
    expect(await loadWrapped('0x1', async () => null, async () => {})).toBeNull();
  });
});

describe('who is offered their year on Home', () => {
  const at = Date.parse('2026-12-20T10:00:00Z');
  it('only people with a cash out in 2026; sends and top-ups do not count', () => {
    expect(cashedOutThisYear([])).toBe(false);
    expect(cashedOutThisYear([{ kind: 'send', timestamp: at }, { kind: 'onramp', timestamp: at }])).toBe(false);
    expect(cashedOutThisYear([{ timestamp: at }])).toBe(true);
    // Lagos midnight: 23:30 UTC on 31 Dec is already 2027 there
    expect(cashedOutThisYear([{ timestamp: Date.parse('2026-12-31T23:30:00Z') }])).toBe(false);
  });
});
