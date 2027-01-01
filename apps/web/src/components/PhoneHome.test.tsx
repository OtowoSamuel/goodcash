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
    expect(within(dialog).getByText(/Cash out from/)).toBeInTheDocument();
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
    expect(amount()).toBe('1,240G$');
    fireEvent.click(screen.getByRole('button', { name: 'Hide balance' }));
    expect(amount()).toBe('••••••');
    fireEvent.click(screen.getByRole('button', { name: 'Show balance' }));
    expect(amount()).toBe('1,240G$');
  });

  it('below the minimum it says how much G$ is missing, never "about"', () => {
    hero({ balanceG: 1240 });
    expect(screen.getByText('Get 3,820 G$ more to cash out')).toBeInTheDocument();
    expect(screen.queryByText(/You can get/)).toBeNull();
    expect(document.body.textContent).not.toMatch(/about ₦/);
  });

  it('the row is Cash out, Add G$, Send, History, in that order; Claim lives on its own card', () => {
    const h = hero({ onSendClick: vi.fn() });
    const row = screen.getByRole('navigation', { name: 'Quick actions' });
    expect(within(row).getAllByRole('button').map((b) => b.textContent)).toEqual(['Cash out', 'Add G$', 'Send', 'History']);
    expect(within(row).queryByRole('button', { name: 'Claim' })).not.toBeInTheDocument();
    expect(h.onClaimClick).not.toHaveBeenCalled();
  });

  it('Send opens Send, and is hidden without a wallet to send from', () => {
    const onSendClick = vi.fn();
    hero({ onSendClick });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(onSendClick).toHaveBeenCalledTimes(1);
  });

  it('no Send button when it is not given', () => {
    hero();
    expect(screen.queryByRole('button', { name: 'Send' })).not.toBeInTheDocument();
  });
});

describe('Desktop balance buttons (option B)', () => {
  const desk = (props: Partial<React.ComponentProps<typeof ReadinessCard>> = {}) =>
    render(<ReadinessCard variant="deskBalance" balanceG={999_999} language="en" ngnPerUsdt={1500} onCashOutClick={vi.fn()} onAddClick={vi.fn()} onSendClick={vi.fn()} {...props} />);

  it('Cash out is the one purple button; Add G$ and Send follow in white', () => {
    desk();
    const buttons = Array.from(document.querySelectorAll('.gc-dbal__actions button'));
    expect(buttons.map((b) => b.textContent)).toEqual(['Cash out', 'Add G$', 'Send']);
    expect(buttons[0]).toHaveClass('gc-dbal__main--pu');
    expect(buttons[1]).not.toHaveClass('gc-dbal__main--pu');
    expect(buttons[2]).not.toHaveClass('gc-dbal__main--pu');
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

describe('Phone Home: Request and the bar to the first cash out (board "GoodCash words and screens")', () => {
  it('with Request given, the row is Cash out, Add G$, Send, Request; History lives in the bottom menu', () => {
    const onRequestClick = vi.fn();
    hero({ balanceG: 1240, onSendClick: vi.fn(), onRequestClick });
    const names = within(screen.getByRole('navigation', { name: 'Quick actions' })).getAllByRole('button').map((b) => b.textContent);
    expect(names).toEqual(['Cash out', 'Add G$', 'Send', 'Request']);
    fireEvent.click(screen.getByRole('button', { name: 'Request' }));
    expect(onRequestClick).toHaveBeenCalled();
  });
  it('shows the bar between 0 and the minimum, never at 0, above the minimum or while hidden', () => {
    const { unmount } = render(<ReadinessCard variant="phoneHero" balanceG={1240} language="en" ngnPerUsdt={1500} onCashOutClick={vi.fn()} />);
    const bar = screen.getByRole('progressbar', { name: 'Towards your first cash out' });
    expect(bar).toHaveAttribute('aria-valuenow', '1240');
    fireEvent.click(screen.getByRole('button', { name: 'Hide balance' }));
    expect(screen.queryByRole('progressbar')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show balance' }));
    unmount();
    const zero = render(<ReadinessCard variant="phoneHero" balanceG={0} language="en" ngnPerUsdt={1500} onCashOutClick={vi.fn()} />);
    expect(screen.queryByRole('progressbar')).toBeNull();
    zero.unmount();
    render(<ReadinessCard variant="phoneHero" balanceG={90000} language="en" ngnPerUsdt={1500} onCashOutClick={vi.fn()} />);
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.getByText(/^You can get ₦[\d,]+$/)).toBeInTheDocument();
  });
});
