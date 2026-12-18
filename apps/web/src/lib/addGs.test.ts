import { describe, it, expect, vi, afterEach } from 'vitest';
import { isAdultDate } from './addGs';

describe('isAdultDate', () => {
  const now = new Date(Date.UTC(2026, 10, 8));
  it('checks 18+ and real dates', () => {
    expect(isAdultDate('2008-11-08', now)).toBe(true);
    expect(isAdultDate('2008-11-09', now)).toBe(false);
    expect(isAdultDate('2026-02-30', now)).toBe(false);
    expect(isAdultDate('nope', now)).toBe(false);
  });
});

describe('Add G$ network errors', () => {
  it('never shows the browser\'s "Failed to fetch" to a customer', async () => {
    const { fetchOnrampQuote } = await import('./addGs');
    const orig = globalThis.fetch;
    globalThis.fetch = (async () => { throw new TypeError('Failed to fetch'); }) as typeof fetch;
    try {
      await expect(fetchOnrampQuote(5000)).rejects.toThrow(/couldn't reach GoodCash/);
    } finally {
      globalThis.fetch = orig;
    }
  });
});
