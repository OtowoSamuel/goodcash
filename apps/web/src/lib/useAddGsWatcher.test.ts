import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useAddGsWatcher } from './useAddGsWatcher';
import { loadSavedAddGs, saveAddGs } from './addGsSaved';

const WALLET = '0x1111111111111111111111111111111111111111';
const ORDER = {
  orderId: '11111111-2222-3333-4444-555555555555',
  status: 'initiated',
  bank: { institution: 'B', accountIdentifier: '9990001111', accountName: 'P' },
  amountToTransfer: '1000',
  validUntil: '2030-01-01T00:00:00Z',
};

function mockApi(o: { stage?: string; convert?: string; arrived?: boolean }) {
  const posts: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === 'POST') posts.push(u);
      const body = { orderId: 'x', status: 's', stage: o.stage ?? 'waiting', auto: true, ...(o.convert ? { convert: o.convert } : {}), ...(o.arrived ? { arrived: true } : {}) };
      return new Response(JSON.stringify(body), { status: 200 });
    })
  );
  return posts;
}

const store = new Map<string, string>();
const storageMock = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
};

describe('Add G$ watcher (works with the pop-up closed)', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'localStorage', { value: storageMock, configurable: true });
    store.clear();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('follows the order to "working" once paid, never asks the customer to tap, and calls onArrived when the G$ lands', async () => {
    saveAddGs({ order: ORDER, wallet: WALLET });
    const onArrived = vi.fn();
    const { result, rerender } = renderHook(({ o }) => { mockApi(o); return useAddGsWatcher({ wallet: WALLET, popupOpen: false, onArrived, intervalMs: 20 }); }, { initialProps: { o: { stage: 'waiting' } as Parameters<typeof mockApi>[0] } });
    await waitFor(() => expect(result.current).toBe('waiting'));
    rerender({ o: { stage: 'done', convert: 'working' } });
    await waitFor(() => expect(result.current).toBe('working'));
    rerender({ o: { stage: 'done', arrived: true } });
    await waitFor(() => expect(onArrived).toHaveBeenCalledTimes(1));
    expect(result.current).toBeNull();
    expect(loadSavedAddGs(WALLET)).toBeNull();
  });

  it('dollars sent back by the swap service show as a problem', async () => {
    saveAddGs({ order: ORDER, wallet: WALLET, sent: true });
    mockApi({ stage: 'done', convert: 'refund' });
    const { result } = renderHook(() => useAddGsWatcher({ wallet: WALLET, popupOpen: false, onArrived: vi.fn(), intervalMs: 20 }));
    await waitFor(() => expect(result.current).toBe('problem'));
  });

  it('an order the server no longer knows (404) is forgotten, so Add G$ opens fresh instead of "Waiting for your payment"', async () => {
    saveAddGs({ order: ORDER, wallet: WALLET, sent: true });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'Order not found' }), { status: 404 })));
    const { result } = renderHook(() => useAddGsWatcher({ wallet: WALLET, popupOpen: false, onArrived: vi.fn(), intervalMs: 20 }));
    await waitFor(() => expect(loadSavedAddGs(WALLET)).toBeNull());
    expect(result.current).toBeNull();
  });

  it('stays quiet while the pop-up is open, and does nothing without a saved order', async () => {
    saveAddGs({ order: ORDER, wallet: WALLET });
    const posts = mockApi({ stage: 'done' });
    const onArrived = vi.fn();
    renderHook(() => useAddGsWatcher({ wallet: WALLET, popupOpen: true, onArrived, intervalMs: 20 }));
    await new Promise((r) => setTimeout(r, 80));
    expect(onArrived).not.toHaveBeenCalled();
    localStorage.clear();
    const { result } = renderHook(() => useAddGsWatcher({ wallet: WALLET, popupOpen: false, onArrived, intervalMs: 20 }));
    await new Promise((r) => setTimeout(r, 60));
    expect(result.current).toBeNull();
    expect(posts).toHaveLength(0);
  });
});

describe('an order the server no longer knows', () => {
  it('is forgotten, so Add G$ starts fresh instead of waiting forever', async () => {
    const { isOrderGone, ApiError } = await import('./addGs');
    expect(isOrderGone(new ApiError('Order not found', 404))).toBe(true);
    expect(isOrderGone(new ApiError('Server error', 500))).toBe(false);
    expect(isOrderGone(new Error("We couldn't reach GoodCash."))).toBe(false);
  });
});
