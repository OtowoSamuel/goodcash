import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MobileCashOut } from './MobileCashOut';
import { CashOutCard } from './CashOutCard';
import { getCashoutRate } from '../lib/rate';

const NGN = 1400;
const nairaOf = (g: number) => getCashoutRate(g, 123.48, NGN).netNaira;

describe('Cash out: type G$ or naira', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('phone: the switch moves typing to naira and works out the G$ that gives at least that much', () => {
    const onReview = vi.fn();
    render(<MobileCashOut balanceG={200000} ngnPerUsdt={NGN} onClose={() => {}} onReview={onReview} />);
    fireEvent.click(screen.getByRole('button', { name: 'Type the amount in naira instead' }));
    // clear what was carried over, then type ₦5000 on the pad
    for (let i = 0; i < 9; i++) fireEvent.click(screen.getByRole('button', { name: 'Backspace' }));
    for (const d of '5000') fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${d}$`) }));
    expect(screen.getByLabelText('Amount in naira')).toHaveTextContent('₦5,000');
    const g = Number(screen.getByLabelText('G$ you give').textContent!.replace(/,/g, ''));
    expect(nairaOf(g)).toBeGreaterThanOrEqual(5000);
    expect(nairaOf(g - 1)).toBeLessThan(5000);
    fireEvent.click(screen.getByRole('button', { name: /^Continue$/ }));
    expect(onReview).toHaveBeenCalledWith(g, expect.anything(), expect.anything());
    // and back to typing G$
    fireEvent.click(screen.getByRole('button', { name: 'Type the amount in G$ instead' }));
    expect(screen.getByLabelText('Amount in G$')).toHaveTextContent(g.toLocaleString('en-US'));
  });

  it('phone: more naira than the balance can give is blocked with a plain reason', () => {
    render(<MobileCashOut balanceG={8000} ngnPerUsdt={NGN} onClose={() => {}} onReview={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Type the amount in naira instead' }));
    for (let i = 0; i < 9; i++) fireEvent.click(screen.getByRole('button', { name: 'Backspace' }));
    for (const d of '900000') fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${d}$`) }));
    expect(screen.getByRole('alert')).toHaveTextContent(/more than your 8,000 G\$ can give/);
    expect(screen.getByRole('button', { name: /^Continue$/ })).toBeDisabled();
  });

  it('desktop: typing naira fills in the G$ to give', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (String(url).includes('/rates') ? { ok: true, json: async () => ({ data: { sell: { rate: NGN } } }) } : { ok: true, json: async () => ({ institutions: [], data: [] }) })));
    render(<CashOutCard balanceG={200000} onInitiateCashOut={() => {}} language="en" ngnPerUsdt={NGN} />);
    fireEvent.click(screen.getByRole('button', { name: 'Type the amount in naira instead' }));
    fireEvent.change(screen.getByLabelText('Amount in naira'), { target: { value: '5000' } });
    await waitFor(() => {
      const g = Number((screen.getByLabelText('Amount in G$') as HTMLInputElement).value.replace(/,/g, ''));
      expect(nairaOf(g)).toBeGreaterThanOrEqual(5000);
      expect(nairaOf(g - 1)).toBeLessThan(5000);
    });
    // a % chip goes back to typing G$
    fireEvent.click(screen.getByRole('button', { name: '50%' }));
    expect(screen.queryByLabelText('Amount in naira')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Amount in G$')).toHaveValue('100,000');
  });
});

describe('Cash out: the first key after a switch starts a new amount', () => {
  it('₦ carried over from G$, then typing 5000, gives ₦5,000 (not the old amount with 5000 on the end)', () => {
    render(<MobileCashOut balanceG={200000} ngnPerUsdt={NGN} onClose={() => {}} onReview={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    fireEvent.click(screen.getByRole('button', { name: 'Type the amount in naira instead' }));
    for (const d of '5000') fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${d}$`) }));
    expect(screen.getByLabelText('Amount in naira')).toHaveTextContent('₦5,000');
  });
  it('after Half, typing starts a new G$ amount; Backspace still edits the filled-in one', () => {
    render(<MobileCashOut balanceG={20000} ngnPerUsdt={NGN} onClose={() => {}} onReview={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Half' }));
    expect(screen.getByLabelText('Amount in G$')).toHaveTextContent('10,000');
    fireEvent.click(screen.getByRole('button', { name: 'Backspace' }));
    expect(screen.getByLabelText('Amount in G$')).toHaveTextContent('1,000');
    fireEvent.click(screen.getByRole('button', { name: 'Half' }));
    fireEvent.click(screen.getByRole('button', { name: /^6$/ }));
    expect(screen.getByLabelText('Amount in G$')).toHaveTextContent(/^6$/);
  });
});
