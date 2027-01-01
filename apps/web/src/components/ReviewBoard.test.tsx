import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ConfirmModal } from './ConfirmModal';
import { getNetQuote } from '../lib/quote';

const quote = (expiresAt: number) => ({ ...getNetQuote({ amountIn: 8000n * 10n ** 18n, ngnPerUsdt: 1500 }), expiresAt });
const base = {
  isOpen: true, onClose: vi.fn(), onConfirm: vi.fn(async () => undefined), onRefresh: vi.fn(), amountG: 8000, slippageBps: 100,
  language: 'en' as const, bankName: 'GTBank', accountNumber: '0123454821', accountHolderName: 'ADA LOVELACE', ngnPerUsdt: 1500,
};

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe('Review, as on the approved board', () => {
  it('has Back and Confirm in wallet, the whole bank account and You will receive last, with no step bar', () => {
    render(<ConfirmModal {...base} quote={quote(Date.now() + 30000)} />);
    // The same bank card as the phone
    expect(screen.getByText('Paid to').parentElement).toHaveTextContent(/Paid toADA LOVELACEGTBank0123 454 821Change bank/);
    expect(screen.getByText('800 G$')).toBeInTheDocument();
    expect(screen.getByText("You'll receive")).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /Step \d of/ })).toBeNull();
    expect(screen.queryByText(/Quote refreshes/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(base.onClose).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm in wallet' }));
    expect(base.onConfirm).toHaveBeenCalledTimes(1);
  });

  it('an old price is refreshed, never confirmed', () => {
    render(<ConfirmModal {...base} quote={quote(Date.now() - 1000)} />);
    expect(screen.queryByRole('button', { name: 'Confirm in wallet' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh price' }));
    expect(base.onRefresh).toHaveBeenCalled();
    expect(base.onConfirm).not.toHaveBeenCalled();
  });
});
