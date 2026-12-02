import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { CashOutCard } from './CashOutCard';

describe('Bank Details - Part 8 compliance', () => {
  it('enforces NO pre-filled bank values on mount', () => {
    const mockFetch = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ data: { sell: { rate: 1500 } } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ institutions: [] }),
      });
    vi.stubGlobal('fetch', mockFetch);

    render(
      <CashOutCard
        balanceG={5000}
        onInitiateCashOut={() => {}}
        language="en"
        ngnPerUsdt={1500}
      />
    );

    // Bank select should be empty/default
    const bankPicker = screen.getByLabelText(/Bank/i);
    expect(bankPicker.textContent).toMatch(/Choose your bank|Loading banks/);

    // Account number should be empty
    const accountInput = screen.getByPlaceholderText(/10-digit account number/i);
    expect(accountInput).toHaveValue('');

    vi.unstubAllGlobals();
  });

  it('shows account name field starts in idle state', () => {
    const mockFetch = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ data: { sell: { rate: 1500 } } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ institutions: [] }),
      });
    vi.stubGlobal('fetch', mockFetch);

    render(
      <CashOutCard
        balanceG={5000}
        onInitiateCashOut={() => {}}
        language="en"
        ngnPerUsdt={1500}
      />
    );

    // Nothing checked yet: no name shown, nothing to confirm
    expect(screen.queryByText(/Checking your account/i)).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();

    vi.unstubAllGlobals();
  });

  it('review button is disabled without confirmed bank details', () => {
    const mockFetch = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ data: { sell: { rate: 1500 } } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ institutions: [] }),
      });
    vi.stubGlobal('fetch', mockFetch);

    render(
      <CashOutCard
        balanceG={5000}
        onInitiateCashOut={() => {}}
        language="en"
        ngnPerUsdt={1500}
      />
    );

    // Review button should be disabled
    const reviewButton = screen.getByRole('button', { name: /^Review$/i });
    expect(reviewButton).toBeDisabled();

    vi.unstubAllGlobals();
  });
});

describe('Price protection', () => {
  it('has no buttons on the Cash out page (live cash outs use a fixed limit)', () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })));
    render(<CashOutCard balanceG={5000} onInitiateCashOut={() => {}} language="en" ngnPerUsdt={1500} />);
    expect(screen.queryByText(/Price protection/i)).toBeNull();
    expect(screen.queryByRole('button', { name: '1%' })).toBeNull();
    expect(screen.queryByText(/Quote refreshes/i)).toBeNull();
    vi.unstubAllGlobals();
  });
});
