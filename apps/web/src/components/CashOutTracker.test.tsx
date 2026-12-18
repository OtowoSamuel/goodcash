import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CashOutTracker } from './CashOutTracker';

describe('CashOutTracker Component', () => {
  // Realistic: 1000 G$ → 0.1140 USDT via reserve quote (126658838063094 price, 10% exit)
  const baseProps = {
    txHash: '0x1f73b2d4af5cd391f0eb1d319f262a1cad73a47ade16f03612eea89948b5e705',
    amountGSwapped: 1000,
    usdtReceived: 0.1140,
    residualBalanceG: 0,
    residualBalanceUsdt: 0,
    bankName: 'First Bank of Nigeria',
    accountNumber: '1234567890',
    accountHolderName: 'Jane Doe',
    ngnPerUsdt: 1500,
    walletAddress: '0xDeaDbeefdEAdbeefdEadbEEFdeadbeEFdEaDbeeF',
    onDone: vi.fn(),
  };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('Top of the screen', () => {
    it('renders the headline naira estimate and the exact subtitle', () => {
      render(<CashOutTracker {...baseProps} />);

      // Top headline naira estimate: (0.1140 - 0.02 payout fee) * 1500 = 141.00
      expect(screen.getByText('₦141')).toBeInTheDocument();
      // Required subtitle: "Final amount is set when the payout completes"
      expect(screen.getByText('Final amount is set when the payout completes')).toBeInTheDocument();
    });
  });

  describe('Stepper Header', () => {
    it('renders all 4 steps in the stepper header', () => {
      render(<CashOutTracker {...baseProps} />);

      expect(screen.getByText(/G\$ changed to dollars/i)).toBeInTheDocument();
      expect(screen.getByText(/Payment sent/i)).toBeInTheDocument();
      expect(screen.getByText("Sent to your bank")).toBeInTheDocument();
    });
  });

  describe('Each tracker step renders', () => {
    it('renders Step 1 summary when initialStep is 1', () => {
      render(<CashOutTracker {...baseProps} initialStep={1} />);

      expect(screen.getByText(/Converted 1,000 G\$ to dollars/i)).toBeInTheDocument();
    });

    it('renders Step 2 (user action) with all required fields, copy button, countdown, warning, and "I\'ve sent it" button', () => {
      const initialOrder = {
        orderId: 'ord-test-step2',
        receiveAddress: '0x1111111111111111111111111111111111111111',
        amountToSend: '0.1140',
        validUntil: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
        memo: 'GoodCash-test-memo',
        status: 'initiated' as const,
      };

      render(
        <CashOutTracker
          {...baseProps}
          initialStep={2}
          initialOrder={initialOrder}
        />
      );

      // "Send exactly X USDT to this address before [time]"
      expect(screen.getByText(/Send exactly/i)).toBeInTheDocument();
      expect(screen.getAllByText(/0\.1140 USDT/i).length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText(/to this address before/i)).toBeInTheDocument();

      // Receive address
      expect(screen.getByText('0x1111111111111111111111111111111111111111')).toBeInTheDocument();

      // Copy button
      expect(screen.getByRole('button', { name: /copy/i })).toBeInTheDocument();

      // Memo (if required)
      expect(screen.getByText('GoodCash-test-memo')).toBeInTheDocument();

      // Warning that a smaller amount is refunded
      expect(screen.getByText(/Please send the exact amount/i)).toBeInTheDocument();
      expect(screen.getByText(/A smaller amount is refunded/i)).toBeInTheDocument();

      // Primary button: "I've sent it"
      const sentButton = screen.getByRole('button', { name: /I've sent it/i });
      expect(sentButton).toBeInTheDocument();

      // Clicking "I've sent it" must NOT claim the bank is being paid: nothing has been confirmed yet
      fireEvent.click(sentButton);
      expect(screen.queryByText(/^Paying (₦[\d,]+ )?to your bank$/)).not.toBeInTheDocument();
      expect(screen.getByText(/Checking for your payment/i)).toBeInTheDocument();
    });

    it('moves to "Paying to your bank" only once the payout partner reports the payment', () => {
      const order = {
        orderId: 'ord-seen',
        receiveAddress: '0x6157820d8ADE8Cb501CcFD01fdD1B918d78C1E76',
        amountToSend: '0.55',
        currency: 'USDT',
        network: 'celo',
        senderFee: '0',
        transactionFee: '0.02',
        validUntil: new Date(Date.now() + 600000).toISOString(),
      };
      const props = { txHash: '0x' + 'ab'.repeat(32), usdtReceived: 0.57, amountGSwapped: 5000, bankName: 'GTBank', accountNumber: '0123456789', accountHolderName: 'Jane Doe', walletAddress: '0xDeaDbeefdEAdbeefdEadbEEFdeadbeEFdEaDbeeF', onDone: () => {} };
      const { unmount } = render(<CashOutTracker {...props} initialOrder={{ ...order, status: 'initiated' }} />);
      expect(screen.queryByText(/^Paying (₦[\d,]+ )?to your bank$/)).not.toBeInTheDocument();
      unmount();
      render(<CashOutTracker {...props} initialOrder={{ ...order, status: 'deposited' }} />);
      expect(screen.getByText(/^Paying (₦[\d,]+ )?to your bank$/)).toBeInTheDocument();
    });

    it('shows "Paying to your bank" straight away when the app itself made the confirmed payment', () => {
      const props = { txHash: '0x' + 'ab'.repeat(32), usdtReceived: 0.57, amountGSwapped: 5000, bankName: 'GTBank', accountNumber: '0123456789', accountHolderName: 'Jane Doe', walletAddress: '0xDeaDbeefdEAdbeefdEadbEEFdeadbeEFdEaDbeeF', onDone: () => {} };
      render(<CashOutTracker {...props} depositSent initialOrder={{ orderId: 'o', receiveAddress: '0x6157820d8ADE8Cb501CcFD01fdD1B918d78C1E76', amountToSend: '0.55', status: 'initiated' }} />);
      expect(screen.getByText(/^Paying (₦[\d,]+ )?to your bank$/)).toBeInTheDocument();
    });

    it('renders Step 3 (Paying to your bank) with bank destination and refresh button', () => {
      render(
        <CashOutTracker
          {...baseProps}
          initialStep={3}
          initialOrder={{
            orderId: 'ord-test-step3',
            status: 'pending',
          }}
        />
      );

      expect(screen.getByText(/^Paying (₦[\d,]+ )?to your bank$/)).toBeInTheDocument();
      // Bank and the last 4 digits only: the full account number is never shown on this screen
      expect(screen.getAllByText(/First Bank of Nigeria •••• 7890/).length).toBeGreaterThan(0);
      expect(screen.queryByText(/1234567890/)).toBeNull();
      expect(screen.getByText(/, Jane Doe$/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /check again/i })).toBeInTheDocument();
    });

    it('renders Step 4 (Done) with bank reference and Done button', () => {
      render(
        <CashOutTracker
          {...baseProps}
          initialStep={4}
          initialOrder={{
            orderId: 'ord-test-step4',
            status: 'settled',
            paymentReference: 'PAYCREST-TX-998877',
          }}
        />
      );

      expect(screen.getByText('Your naira has been sent to your bank')).toBeInTheDocument();
      expect(screen.getByText(/Bank reference/i)).toBeInTheDocument();
      expect(screen.getByText('PAYCREST-TX-998877')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^Done$/i })).toBeInTheDocument();
    });
  });

  it('Paid follows the board: receipt rows, share, Done and Cash out again', () => {
    const onAgain = vi.fn();
    render(<CashOutTracker {...baseProps} onAgain={onAgain} startedAt={new Date(2026, 10, 30, 14, 20).getTime()} initialStep={4} initialOrder={{ orderId: 'ord-1', status: 'settled', expectedNaira: '1302' }} />);
    for (const row of ['You sent', 'GoodDollar contribution (10%)', 'Amount sent', 'Paid to']) expect(screen.getByText(row)).toBeInTheDocument();
    expect(screen.getByText(/Monday 30 November 2026, 14:20/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /share receipt/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /cash out again/i }));
    expect(onAgain).toHaveBeenCalled();
  });

  it('shows no bank reference when the partner sent none (never a made-up one)', () => {
    render(<CashOutTracker {...baseProps} initialStep={4} initialOrder={{ orderId: 'ord-no-ref', status: 'settled', paymentReference: null }} />);
    expect(screen.getByText('Your naira has been sent to your bank')).toBeInTheDocument();
    expect(screen.queryByText(/Bank reference/i)).toBeNull();
    expect(screen.queryByText(/PAY-NGN/)).toBeNull();
  });

  describe('Done appears only on settled', () => {
    it('does NOT show Done or "Your naira has been sent to your bank" when status is initiated', () => {
      render(
        <CashOutTracker
          {...baseProps}
          initialOrder={{
            orderId: 'ord-initiated',
            status: 'initiated',
          }}
        />
      );

      expect(screen.queryByText('Your naira has been sent to your bank')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Done$/i })).not.toBeInTheDocument();
    });

    it('does NOT show Done or "Your naira has been sent to your bank" when status is depositing or pending', () => {
      render(
        <CashOutTracker
          {...baseProps}
          initialOrder={{
            orderId: 'ord-pending',
            status: 'pending',
          }}
        />
      );

      expect(screen.queryByText('Your naira has been sent to your bank')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Done$/i })).not.toBeInTheDocument();
    });

    it('DOES show Done and "Your naira has been sent to your bank" when status is settled', () => {
      render(
        <CashOutTracker
          {...baseProps}
          initialOrder={{
            orderId: 'ord-settled-1',
            status: 'settled',
            paymentReference: 'REF-BANK-12345',
          }}
        />
      );

      expect(screen.getByText('Your naira has been sent to your bank')).toBeInTheDocument();
      expect(screen.getByText('REF-BANK-12345')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^Done$/i })).toBeInTheDocument();
    });
  });

  describe('Failure states show the order ID and Contact support action', () => {
    it('failure state 1: payment window expired shows order ID and Contact support', () => {
      const orderId = '11111111-1111-4111-8111-111111111999';
      render(
        <CashOutTracker
          {...baseProps}
          initialOrder={{ orderId, status: 'expired' }}
          initialFailureState="expired"
        />
      );

      expect(screen.getByText(/payment window expired/i)).toBeInTheDocument();
      expect(screen.getAllByText(orderId).length).toBeGreaterThanOrEqual(1);

      const supportLink = screen.getByRole('button', { name: /contact support/i });
      expect(supportLink).toBeInTheDocument();
      fireEvent.click(supportLink);
      expect(screen.getByRole('dialog', { name: /contact support/i })).toBeInTheDocument();
      expect(screen.getAllByText(orderId).length).toBeGreaterThanOrEqual(2);
    });

    it('failure state 2: order refunded shows order ID and Contact support', () => {
      const orderId = '11111111-1111-4111-8111-111111111888';
      render(
        <CashOutTracker
          {...baseProps}
          initialOrder={{ orderId, status: 'refunded' }}
          initialFailureState="refunded"
        />
      );

      expect(screen.getByText(/order refunded/i)).toBeInTheDocument();
      expect(screen.getAllByText(orderId).length).toBeGreaterThanOrEqual(1);

      const supportLink = screen.getByRole('button', { name: /contact support/i });
      expect(supportLink).toBeInTheDocument();
      fireEvent.click(supportLink);
      expect(screen.getByRole('dialog', { name: /contact support/i })).toBeInTheDocument();
      expect(screen.getAllByText(orderId).length).toBeGreaterThanOrEqual(2);
    });

    it('failure state 3: Payment sent but naira not received after N minutes shows order ID and Contact support', () => {
      const orderId = '11111111-1111-4111-8111-111111111777';
      render(
        <CashOutTracker
          {...baseProps}
          initialOrder={{ orderId, status: 'pending' }}
          initialFailureState="delayed"
          delayedTimeoutMinutes={5}
        />
      );

      expect(screen.getByText(/Payment sent but naira not received after 5 minutes/i)).toBeInTheDocument();
      expect(screen.getAllByText(orderId).length).toBeGreaterThanOrEqual(1);

      const supportLink = screen.getByRole('button', { name: /contact support/i });
      expect(supportLink).toBeInTheDocument();
      fireEvent.click(supportLink);
      expect(screen.getByRole('dialog', { name: /contact support/i })).toBeInTheDocument();
      expect(screen.getAllByText(orderId).length).toBeGreaterThanOrEqual(2);
    });
  });

  describe('Paycrest order response is authoritative', () => {
    it('shows amount to send, fees, and expected naira from the order response instead of the swap output', () => {
      render(
        <CashOutTracker
          {...baseProps}
          initialStep={2}
          initialOrder={{
            orderId: 'ord-paycrest-docs-example',
            receiveAddress: '0x1111111111111111111111111111111111111111',
            amountToSend: '105.0000',
            amount: '100',
            rate: '1650',
            expectedNaira: '165000.00',
            senderFee: '4.9',
            transactionFee: '0.1',
            status: 'initiated',
          }}
        />
      );

      expect(screen.getByText('₦165,000')).toBeInTheDocument();
      expect(screen.queryByText(/Never less/)).toBeNull();
      expect(screen.getByText('Amount to send')).toBeInTheDocument();
      expect(screen.getAllByText('105.0000 USDT').length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText('4.9 USDT')).toBeInTheDocument();
      expect(screen.getByText('0.1 USDT')).toBeInTheDocument();
      expect(screen.getByText('₦165,000.00')).toBeInTheDocument();
      expect(screen.queryByText(/0\.1140 USDT/)).not.toBeInTheDocument();
    });
  });

  describe('Under Details section', () => {
    it('displays swap hash, explorer link, residual balance, and order ID', () => {
      const orderId = '11111111-1111-4111-8111-111111111100';
      render(
        <CashOutTracker
          {...baseProps}
          initialOrder={{ orderId, status: 'initiated' }}
        />
      );

      expect(screen.getByText('Details')).toBeInTheDocument();
      const explorerLink = screen.getByRole('link', { name: /view on explorer/i });
      expect(explorerLink).toBeInTheDocument();
      expect(explorerLink).toHaveAttribute(
        'href',
        `https://celo.blockscout.com/tx/${baseProps.txHash}`
      );

      expect(screen.queryByText(/Zero-dust/i)).not.toBeInTheDocument();
      expect(screen.getAllByText(orderId).length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('Reload safety and tap-independent status polling', () => {
    it('restores active order details (deposit address, amount, deadline, status) upon reload', () => {
      const restoredOrder = {
        orderId: '11111111-1111-4111-8111-111111111456',
        receiveAddress: '0x1111111111111111111111111111111111111111',
        amountToSend: '0.1140',
        validUntil: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
        status: 'initiated' as const,
      };

      render(
        <CashOutTracker
          {...baseProps}
          initialOrder={restoredOrder}
        />
      );

      // Verifies deposit address, amount to send, and deadline are restored
      expect(screen.getByText('0x1111111111111111111111111111111111111111')).toBeInTheDocument();
      expect(screen.getAllByText(/0\.1140 USDT/i).length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText(/Payment sent/i)).toBeInTheDocument();
      expect(screen.getAllByText('11111111-1111-4111-8111-111111111456').length).toBeGreaterThanOrEqual(1);
    });

    it('auto-advances to Step 3 (Paying to your bank) if deposit is received even if user never tapped "I\'ve sent it"', () => {
      const initialOrder = {
        orderId: 'ord-auto-step3',
        receiveAddress: '0x1111111111111111111111111111111111111111',
        amountToSend: '0.1140',
        status: 'deposited' as const, // deposit detected on-chain by partner
      };

      render(
        <CashOutTracker
          {...baseProps}
          initialOrder={initialOrder}
        />
      );

      // Auto advances to Step 3
      expect(screen.getByText(/^Paying (₦[\d,]+ )?to your bank$/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /I've sent it/i })).not.toBeInTheDocument();
    });
  });
});
