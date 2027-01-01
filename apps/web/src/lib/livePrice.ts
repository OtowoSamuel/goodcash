import { useSyncExternalStore } from 'react';
import type { QuoteChainState } from './quote';

/** Live on-chain prices are used in production builds. Dev and tests keep the fixed prices. */
export const LIVE_QUOTES: boolean =
  typeof import.meta !== 'undefined' && Boolean((import.meta as { env?: { PROD?: boolean } }).env?.PROD);

/**
 * The one live G$ price every screen shares, so Home, Cash out and Review never show different naira for the same G$.
 * Every live quote puts its price here; getCashoutRate (rate.ts) reads it.
 */
let price: QuoteChainState | null = null;
const listeners = new Set<() => void>();

/** Dollars come back with 6 decimals, so a price read on a tiny amount is rounded too much to reuse for a bigger one. */
export const MIN_G_FOR_PRICE = 1000n * 10n ** 18n;

export const getLivePrice = (): QuoteChainState | null => price;

export function setLivePrice(next: QuoteChainState | null): void {
  price = next;
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** Redraws the screen when the shared price changes. */
export const useLivePrice = (): QuoteChainState | null => useSyncExternalStore(subscribe, getLivePrice, getLivePrice);
