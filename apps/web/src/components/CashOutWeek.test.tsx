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
    expect(await screen.findByRole('alert')).toHaveTextContent('already sent you the network fee once');
    fireEvent.click(screen.getByRole('button', { name: 'Add CELO myself' }));
    expect(onAddCelo).toHaveBeenCalled();
  });

  it('a cancel in the wallet sends nothing and can be tried again', async () => {
    const ask = vi.fn(async () => { throw Object.assign(new Error('User rejected the request'), { code: 4001 }); });
    render(<FreeFeeModal wallet={W} deps={{ ask, waitForCelo: async () => true }} onCashOut={() => undefined} onClose={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Get the network fee' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('You cancelled in your wallet');
    expect(screen.getByRole('button', { name: 'Get the network fee' })).toBeEnabled();
  });
});

describe('BonusRow', () => {
  it('shows the offer, the processing and the paid rows, and nothing otherwise', async () => {
    const { rerender } = render(<BonusRow wallet={W} load={async () => 'offer'} />);
    expect(await screen.findByText('First cash out bonus')).toBeInTheDocument();
    rerender(<BonusRow wallet={W} load={async () => 'pending'} />);
    expect(await screen.findByText('Processing')).toBeInTheDocument();
    rerender(<BonusRow wallet={W} load={async () => 'paid'} />);
    expect(await screen.findByText('Paid')).toBeInTheDocument();
  });
  it('shows nothing when the server says none', async () => {
    const load = vi.fn(async () => 'none' as const);
    render(<BonusRow wallet={W} load={load} />);
    await vi.waitFor(() => expect(load).toHaveBeenCalled());
    expect(screen.queryByTestId('bonus-row')).toBeNull();
  });
});

describe('the signed message', () => {
  it('is exactly the text the server checks (services/orders/src/cashOutFee.ts)', () => {
    expect(buildCashOutFeeMessage('0xDeaDbeefdEAdbeefdEadbEEFdeadbeEFdEaDbeeF', Date.UTC(2026, 11, 10, 12, 0, 0, 789))).toBe(
      ['Ask GoodCash for the small network fee needed to cash out.', '', 'Chain: 42220', 'Wallet: 0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef', 'Issued at: 2026-12-10T12:00:00Z'].join('\n'),
    );
  });
});
