import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chainStateFromReads } from '@goodcash/core/chain';

vi.mock('./livePrice', async (real) => ({ ...(await real<typeof import('./livePrice')>()), LIVE_QUOTES: true }));

import { ConfirmModal } from '../components/ConfirmModal';
import { ReadinessCard } from '../components/ReadinessCard';
import { setLivePrice } from './livePrice';
import { getNetQuote } from './quote';
import { formatNaira, getCashoutRate, getMinimumCashOutG } from './rate';
import { nairaFromUsdt } from './units';

// Celo on 1 Jan 2027: 12,500 G$ gave 1.364425 dollars, and a dollar was worth 1,460.85 naira
const G = 12_500n * 10n ** 18n;
const NGN = 1460.85;
const LIVE = chainStateFromReads(G, 1_365_000_000_000_000_000n, 1_364_425n);
const realNaira = nairaFromUsdt(1.364425, NGN);

const home = (balanceG: number) =>
  render(React.createElement(ReadinessCard, { balanceG, dailyClaimG: 100, onCashOutClick: () => undefined, language: 'en', ngnPerUsdt: NGN }));

afterEach(() => {
  cleanup();
  setLivePrice(null);
});

describe('one live price on every screen', () => {
  it('prices Home from the live price, not the old fixed one', () => {
    setLivePrice(LIVE);
    expect(Math.abs(getCashoutRate(12_500, 100, NGN).netNaira - realNaira)).toBeLessThan(0.01);
    home(12_500);
    expect(document.body.textContent).toContain(formatNaira(realNaira));
  });

  it('shows no naira until the live price has been read', () => {
    home(12_500);
    expect(document.body.textContent).not.toMatch(/₦\d/);
  });

  it('Review shows the same naira as Home, from the quote being confirmed', () => {
    setLivePrice(LIVE);
    const quote = getNetQuote({ amountIn: G, route: 'reserve', chainState: LIVE });
    render(React.createElement(ConfirmModal, { isOpen: true, onClose: () => undefined, onConfirm: async () => undefined, quote, amountG: 12_500, slippageBps: 100, language: 'en', ngnPerUsdt: NGN } as React.ComponentProps<typeof ConfirmModal>));
    expect(screen.getAllByText(formatNaira(realNaira)).length).toBeGreaterThan(0);
  });

  it('the smallest cash out really clears the payout floor at the live price', () => {
    const old = getMinimumCashOutG();
    setLivePrice(LIVE);
    const min = getMinimumCashOutG();
    expect(getCashoutRate(old).minimumReached).toBe(false);
    expect(getCashoutRate(min).minimumReached).toBe(true);
  });
});
