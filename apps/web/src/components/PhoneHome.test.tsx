import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ReadinessCard } from './ReadinessCard';
import { RecentActivity } from './RecentActivity';
import type { SwapHistoryItem } from './HistoryCard';
import { nextClaimTime } from '../lib/claim';

function hero(props: Partial<React.ComponentProps<typeof ReadinessCard>> = {}) {
  const handlers = {
    onCashOutClick: vi.fn(),
    onAddClick: vi.fn(),
    onClaimClick: vi.fn(),
    onHistoryClick: vi.fn(),
    onAddCelo: vi.fn(),
  };
  render(<ReadinessCard variant="phoneHero" balanceG={0} language="en" ngnPerUsdt={1500} {...handlers} {...props} />);
  return handlers;
}

describe('Phone Home round buttons', () => {
  it('below the minimum, Cash out explains on Home instead of opening a screen that cannot finish', () => {
    const h = hero({ balanceG: 0 });
    fireEvent.click(screen.getByRole('button', { name: 'Cash out' }));
    expect(h.onCashOutClick).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/Cash out opens at/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Claim your free G\$ every day/)).toBeInTheDocument();
  });

  it('the explanation leads straight to Claim', () => {
    const h = hero({ balanceG: 0 });
    fireEvent.click(screen.getByRole('button', { name: 'Cash out' }));
    fireEvent.click(screen.getByRole('button', { name: 'Claim free G$' }));
    expect(h.onClaimClick).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('once the minimum is reached, Cash out opens cash out', () => {
    const h = hero({ balanceG: 100000 });
    fireEvent.click(screen.getByRole('button', { name: 'Cash out' }));
    expect(h.onCashOutClick).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('when the network fee is short, the button says so and opens Add CELO', () => {
    const h = hero({ balanceG: 100000, celoShort: { needCelo: 0.1, haveCelo: 0, celoUsd: 0.5 } });
    fireEvent.click(screen.getByRole('button', { name: 'Add CELO' }));
    expect(h.onAddCelo).toHaveBeenCalledTimes(1);
    expect(h.onCashOutClick).not.toHaveBeenCalled();
  });

  it('Add G$ and Claim only show when they can be used; History always opens History', () => {
    const h = hero({ onAddClick: undefined, onClaimClick: undefined });
    expect(screen.queryByRole('button', { name: 'Add G$' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Claim' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'History' }));
    expect(h.onHistoryClick).toHaveBeenCalledTimes(1);
  });

  it('the eye hides and shows the balance', () => {
    hero({ balanceG: 1240 });
    const amount = () => document.querySelector('.gc-phero__amount')?.textContent?.replace(/\s/g, '');
    expect(amount()).toBe('1,240.00G$');
    fireEvent.click(screen.getByRole('button', { name: 'Hide balance' }));
    expect(amount()).toBe('••••••');
    fireEvent.click(screen.getByRole('button', { name: 'Show balance' }));
    expect(amount()).toBe('1,240.00G$');
  });

  it('money wording is precise: "Worth ... after fees", never "about"', () => {
    hero({ balanceG: 1240 });
    expect(screen.getByText(/^Worth .* after fees$/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/about ₦/);
  });

  it('after claiming, the Claim button counts down to the next free G$, and still leads to the card', () => {
    const nextAt = Date.now() + (5 * 60 + 12) * 60_000;
    const h = hero({ claimNextAt: nextAt });
    const button = screen.getByRole('button', { name: /Next free G\$ in 5h 1[12]m/ });
    expect(button).toHaveTextContent(/In 5h 1[12]m/);
    fireEvent.click(button);
    expect(h.onClaimClick).toHaveBeenCalledTimes(1);
  });

  it('once the next claim time has passed, the button simply says Claim again', () => {
    hero({ claimNextAt: Date.now() - 1000 });
    expect(screen.getByRole('button', { name: 'Claim' })).toBeInTheDocument();
  });
});

describe('Next claim time', () => {
  it('says the clock time today, or tomorrow', () => {
    const now = new Date(2026, 10, 30, 9, 0).getTime();
    expect(nextClaimTime(new Date(2026, 10, 30, 18, 40).getTime(), now)).toMatch(/^at 6:40\sPM$/);
    expect(nextClaimTime(new Date(2026, 11, 1, 6, 5).getTime(), now)).toMatch(/^tomorrow at 6:05\sAM$/);
  });
});

describe('Recent on the phone Home', () => {
  const item = (id: string, paid: boolean): SwapHistoryItem => ({
    id,
    txHash: '0x' + id.padStart(64, '0'),
    timestamp: Date.UTC(2026, 10, 30, 12, 0),
    amountInG: 1000,
    amountOutUsdt: 0.11,
    route: 'one-tap',
    nairaAmount: 160,
    steps: { swapped: 'completed', sentToPartner: 'completed', paidInNaira: paid ? 'completed' : 'processing' } as SwapHistoryItem['steps'],
  });

  it('shows at most three rows, with the same Paid and Processing words as History', () => {
    const onSeeAll = vi.fn();
    render(<RecentActivity history={[item('1', false), item('2', true), item('3', true), item('4', true)]} limit={3} title="Recent" onSeeAll={onSeeAll} />);
    expect(screen.getByRole('heading', { name: 'Recent' })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByText('Processing')).toBeInTheDocument();
    expect(screen.getAllByText('Paid')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'See all' }));
    expect(onSeeAll).toHaveBeenCalledTimes(1);
  });
});
