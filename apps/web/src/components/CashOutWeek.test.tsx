import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { BonusRow, FreeFeeModal } from './CashOutWeek';
import { buildCashOutFeeMessage } from '../lib/cashOutWeek';

const W = '0x2222222222222222222222222222222222222222';

describe('FreeFeeModal', () => {
  it('asks once, waits for the CELO, then offers Cash out now', async () => {
    const ask = vi.fn(async () => 'sent' as const);
    const onCashOut = vi.fn();
    render(<FreeFeeModal wallet={W} deps={{ ask, waitForCelo: async () => true }} onCashOut={onCashOut} onClose={() => undefined} />);
    expect(screen.getByText('Free')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Get the network fee' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cash out now' }));
    expect(ask).toHaveBeenCalledWith(W);
    expect(onCashOut).toHaveBeenCalled();
  });

  it('says plainly when the fee was already given, and keeps Add CELO', async () => {
    const onAddCelo = vi.fn();
    render(<FreeFeeModal wallet={W} deps={{ ask: async () => 'already', waitForCelo: async () => true }} onCashOut={() => undefined} onAddCelo={onAddCelo} onClose={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Get the network fee' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("You've had today's free fee");
    fireEvent.click(screen.getByRole('button', { name: 'Add CELO myself' }));
    expect(onAddCelo).toHaveBeenCalled();
  });

  it('a cancel in the wallet sends nothing and can be tried again', async () => {
    const ask = vi.fn(async () => { throw Object.assign(new Error('User rejected the request'), { code: 4001 }); });
    render(<FreeFeeModal wallet={W} deps={{ ask, waitForCelo: async () => true }} onCashOut={() => undefined} onClose={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Get the network fee' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('You cancelled');
    expect(screen.getByRole('button', { name: 'Get the network fee' })).toBeEnabled();
  });
});

describe('BonusRow', () => {
  it('the offer says who qualifies and opens Cash out', () => {
    const onCashOut = vi.fn();
    render(<BonusRow state="offer" onCashOut={onCashOut} />);
    expect(screen.getByText('₦300 bonus on your first cash out')).toBeInTheDocument();
    expect(screen.getByText(/Until 15 Dec, one per person\. Paid in G\$\./)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('bonus-row'));
    expect(onCashOut).toHaveBeenCalled();
  });
  it('shows processing and paid, and nothing for none', () => {
    const { rerender, container } = render(<BonusRow state="pending" />);
    expect(screen.getByText('Processing')).toBeInTheDocument();
    rerender(<BonusRow state="paid" />);
    expect(screen.getByText('Paid')).toBeInTheDocument();
    rerender(<BonusRow state="none" />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('after the fee arrives', () => {
  it('carries on to Cash out by itself', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const onCashOut = vi.fn();
    const onFeeIn = vi.fn();
    render(<FreeFeeModal wallet={W} deps={{ ask: async () => 'sent', waitForCelo: async () => true }} onCashOut={onCashOut} onFeeIn={onFeeIn} onClose={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Get the network fee' }));
    expect(await screen.findByText('Your network fee is in')).toBeInTheDocument();
    expect(onFeeIn).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1600);
    expect(onCashOut).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});

describe('the signed message', () => {
  it('is exactly the text the server checks (services/orders/src/cashOutFee.ts)', () => {
    expect(buildCashOutFeeMessage('0xDeaDbeefdEAdbeefdEadbEEFdeadbeEFdEaDbeeF', Date.UTC(2026, 11, 10, 12, 0, 0, 789))).toBe(
      ['Ask GoodCash for the small network fee needed to cash out.', '', 'Chain: 42220', 'Wallet: 0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef', 'Issued at: 2026-12-10T12:00:00Z'].join('\n'),
    );
  });
});

describe('FreeFeeModal wallet problems', () => {
  const W2 = '0xa62360bAB747baCc8B92F62CA1Af16b0B8799D40';
  it('names the account to switch to when the wallet has another one open', async () => {
    render(<FreeFeeModal wallet={W2} deps={{ ask: async () => { throw new Error('WRONG_ACCOUNT'); }, waitForCelo: async () => true }} onCashOut={() => undefined} onClose={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Get the network fee' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Your wallet has a different account open. Switch to 0xa623…9D40.');
  });
  it('asks to sign in again when the wallet is not connected', async () => {
    render(<FreeFeeModal wallet={W2} deps={{ ask: async () => { throw new Error('NO_WALLET'); }, waitForCelo: async () => true }} onCashOut={() => undefined} onClose={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Get the network fee' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Your wallet isn't connected. Sign out and sign in again.");
  });
});
