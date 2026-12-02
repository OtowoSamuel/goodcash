import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { RecentActivity } from './RecentActivity';
import { MobileHistoryView } from './MobileHistoryView';

const item = { id: 'h1', kind: 'offramp', timestamp: Date.now(), amountInG: 7777, amountOutUsdt: 0.88, txHash: '0xabc', orderId: undefined, steps: { swapped: 'completed', sentToPartner: 'completed', paidInNaira: 'completed' } } as never;

function setHidden(v: boolean) {
  localStorage.setItem('goodcash_hide_balance', v ? '1' : '0');
  window.dispatchEvent(new Event('goodcash-hide-balance'));
}

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
});

describe('The balance eye also hides history amounts', () => {
  beforeEach(() => store.clear());

  it('Recent activity: amounts hidden while the balance is hidden, back when shown', () => {
    setHidden(true);
    render(<RecentActivity history={[item]} ngnPerUsdt={1430} onSeeAll={() => {}} />);
    expect(screen.queryByText(/7,777/)).toBeNull();
    expect(screen.getByText('₦••••')).toBeInTheDocument();
    act(() => setHidden(false));
    expect(screen.getByText(/7,777/)).toBeInTheDocument();
  });

  it('History screen: row amounts and totals hidden', () => {
    setHidden(true);
    render(<MobileHistoryView history={[item]} ngnPerUsdt={1430} onClose={() => {}} />);
    expect(screen.queryByText(/7,777/)).toBeNull();
    expect(screen.queryByText(/\$0\.88/)).toBeNull();
  });
});
