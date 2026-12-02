import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { CashOutCard } from './CashOutCard';

// When the payout partner has no naira price, the screen says cash out is paused, offers Try again,
// and does not let the customer go on to bank details.
describe('Cash out paused when the naira price is missing', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows a plain paused message, blocks Review, and recovers on Try again', async () => {
    let priceBack = false;
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes('/rates')) {
        return priceBack
          ? { ok: true, json: async () => ({ data: { sell: { rate: 1430 } } }) }
          : { ok: false, status: 404, json: async () => ({}) };
      }
      return { ok: true, json: async () => ({ institutions: [], data: [] }) };
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<CashOutCard balanceG={50000} onInitiateCashOut={() => {}} language="en" ngnPerUsdt={null} />);

    const notice = await screen.findByText(/Your G\$ is safe in your wallet/);
    expect(notice).toHaveAttribute('role', 'alert');
    expect(notice).toHaveTextContent(/Cash out is paused for now/);
    const review = screen.getByRole('button', { name: 'Cash out is paused for now' });
    expect(review).toBeDisabled();

    priceBack = true;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByText(/Your G\$ is safe in your wallet/)).not.toBeInTheDocument());
    // Back to the normal button (it still needs bank details)
    expect(screen.getByRole('button', { name: 'Review cash out' })).toBeInTheDocument();
  });
});

import { MobileCashOut } from './MobileCashOut';

describe('Phone cash out when the naira price is missing', () => {
  it('says cash out is paused, shows no naira amount, and blocks Review', () => {
    const retry = vi.fn();
    render(<MobileCashOut balanceG={50000} ngnPerUsdt={null} payoutPaused onRetryPrice={retry} onClose={() => {}} onReview={() => {}} />);
    expect(screen.getByText(/Your G\$ is safe in your wallet/)).toHaveAttribute('role', 'alert');
    expect(screen.getByText('₦—')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cash out is paused for now' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
