import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { canOfferVote, isVotePromptSnoozed, snoozeVotePrompt, useVotePrompt, VOTE_PROMPT_SNOOZE_MS } from './votePrompt';
import type { Ballot } from './vote';

const W = '0xAbC0000000000000000000000000000000000001';
const ballot = (o: Partial<Ballot> = {}): Ballot => ({
  registered: true, power: 10, allocated: 0, mine: 0, partnerMine: 0, partnerActive: true, available: 10, active: true, spread: 0, projects: 0, ...o,
});

// A plain in-memory storage (this test setup has none of its own)
const mem = new Map<string, string>();
const storage = {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
};
Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
beforeEach(() => mem.clear());
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('canOfferVote', () => {
  it('offers to someone who has not voted for GoodCash and has free points', () => {
    expect(canOfferVote(ballot())).toBe(true);
  });
  it('never offers to someone who already voted for GoodCash', () => {
    expect(canOfferVote(ballot({ mine: 3, allocated: 3, available: 7, projects: 1 }))).toBe(false);
  });
  it('does not offer when voting for GoodCash is closed', () => {
    expect(canOfferVote(ballot({ active: false }))).toBe(false);
  });
  it('does not offer when every point is already given elsewhere', () => {
    expect(canOfferVote(ballot({ allocated: 10, available: 0, projects: 2 }))).toBe(false);
  });
  it('does not offer when the voter cannot support another project', () => {
    expect(canOfferVote(ballot({ spread: 2, projects: 2, allocated: 5, available: 5 }))).toBe(false);
  });
  it('offers to a verified person whose points are not set up yet (the vote screen sets them up)', () => {
    expect(canOfferVote(ballot({ registered: false, power: 0, available: 0 }))).toBe(true);
  });
});

describe('snooze', () => {
  it('Not now hides it for 7 days for that wallet only', () => {
    const now = 1_000_000;
    snoozeVotePrompt(W, now);
    expect(isVotePromptSnoozed(W, now + 1)).toBe(true);
    expect(isVotePromptSnoozed(W.toLowerCase(), now + 1)).toBe(true);
    expect(isVotePromptSnoozed(W, now + VOTE_PROMPT_SNOOZE_MS + 1)).toBe(false);
    expect(isVotePromptSnoozed('0x0000000000000000000000000000000000000002', now + 1)).toBe(false);
  });
  it('works when the browser refuses storage', () => {
    const deny = () => { throw new Error('denied'); };
    Object.defineProperty(globalThis, 'localStorage', { get: deny, configurable: true });
    try {
      expect(() => snoozeVotePrompt(W)).not.toThrow();
      expect(isVotePromptSnoozed(W)).toBe(false);
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
    }
  });
});

describe('useVotePrompt', () => {
  const flush = async (ms = 2600) => {
    // let the chain answer and React update, then let the short wait before showing run out
    for (let i = 0; i < 3; i++) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(Math.ceil(ms / 3));
      });
    }
  };

  it('opens once on Home for a verified person who has not voted', async () => {
    vi.useFakeTimers();
    const readBallot = vi.fn().mockResolvedValue(ballot());
    const { result, rerender } = renderHook(({ ready }) => useVotePrompt(W, 'verified', ready, { readBallot }), { initialProps: { ready: true } });
    await flush();
    expect(result.current.open).toBe(true);
    act(() => result.current.dismiss());
    expect(result.current.open).toBe(false);
    rerender({ ready: true });
    await flush(5000);
    expect(result.current.open).toBe(false);
    expect(readBallot).toHaveBeenCalledTimes(1);
  });

  it('never opens for someone who already voted for GoodCash', async () => {
    vi.useFakeTimers();
    const readBallot = vi.fn().mockResolvedValue(ballot({ mine: 10, allocated: 10, available: 0, projects: 1 }));
    const { result } = renderHook(() => useVotePrompt(W, 'verified', true, { readBallot }));
    await flush();
    expect(result.current.open).toBe(false);
    act(() => result.current.afterClaim());
    await flush();
    expect(result.current.open).toBe(false);
  });

  it('does not check or open for someone not verified, or with no wallet', async () => {
    vi.useFakeTimers();
    const readBallot = vi.fn().mockResolvedValue(ballot());
    const a = renderHook(() => useVotePrompt(W, 'not_verified', true, { readBallot }));
    const b = renderHook(() => useVotePrompt(null, 'verified', true, { readBallot }));
    await flush();
    expect(a.result.current.open).toBe(false);
    expect(b.result.current.open).toBe(false);
    expect(readBallot).not.toHaveBeenCalled();
  });

  it('stays hidden while snoozed, even after a claim', async () => {
    vi.useFakeTimers();
    snoozeVotePrompt(W);
    const readBallot = vi.fn().mockResolvedValue(ballot());
    const { result } = renderHook(() => useVotePrompt(W, 'verified', true, { readBallot }));
    await flush();
    act(() => result.current.afterClaim());
    await flush();
    expect(result.current.open).toBe(false);
  });

  it('waits until nothing else is open, then shows', async () => {
    vi.useFakeTimers();
    const readBallot = vi.fn().mockResolvedValue(ballot());
    const { result, rerender } = renderHook(({ ready }) => useVotePrompt(W, 'verified', ready, { readBallot }), { initialProps: { ready: false } });
    await flush(5000);
    expect(result.current.open).toBe(false);
    // On Home now, but another pop-up is on screen
    const other = document.createElement('div');
    other.setAttribute('role', 'dialog');
    document.body.appendChild(other);
    rerender({ ready: true });
    await flush(4000);
    expect(result.current.open).toBe(false);
    other.remove();
    await flush(2600);
    expect(result.current.open).toBe(true);
  });

  it('after a claim, asks again for someone who has not voted (when not snoozed)', async () => {
    vi.useFakeTimers();
    // On opening the app they had voted elsewhere with every point; by the claim they have free points again
    const readBallot = vi.fn().mockResolvedValueOnce(ballot({ allocated: 10, available: 0, projects: 2 })).mockResolvedValue(ballot());
    const { result } = renderHook(() => useVotePrompt(W, 'verified', true, { readBallot }));
    await flush();
    expect(result.current.open).toBe(false);
    act(() => result.current.afterClaim());
    await flush();
    expect(result.current.open).toBe(true);
  });

  it('Vote closes it and does not ask again for 7 days', async () => {
    vi.useFakeTimers();
    const readBallot = vi.fn().mockResolvedValue(ballot());
    const { result } = renderHook(() => useVotePrompt(W, 'verified', true, { readBallot }));
    await flush();
    act(() => result.current.accept());
    expect(result.current.open).toBe(false);
    expect(isVotePromptSnoozed(W)).toBe(true);
  });

  it('says nothing when the chain cannot be read', async () => {
    vi.useFakeTimers();
    const readBallot = vi.fn().mockRejectedValue(new Error('rpc down'));
    const { result } = renderHook(() => useVotePrompt(W, 'verified', true, { readBallot }));
    await flush();
    expect(result.current.open).toBe(false);
  });
});
