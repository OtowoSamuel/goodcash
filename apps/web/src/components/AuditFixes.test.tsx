import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ReadinessCard } from './ReadinessCard';
import { RecentActivity } from './RecentActivity';
import { WelcomeScreen } from './WelcomeScreen';
import { MobileCashOut } from './MobileCashOut';
import { MobileReviewView } from './MobileReviewView';
import { MobileSuccessView } from './MobileSuccessView';
import type { SwapHistoryItem } from './HistoryCard';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Money words say only what is true', () => {
  it('Cash out does not promise a floor it cannot guarantee', () => {
    render(<MobileCashOut balanceG={20000} ngnPerUsdt={1500} onClose={vi.fn()} onReview={vi.fn()} />);
    expect(document.body.textContent).not.toMatch(/Never less than/);
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(screen.getByText(/Final amount on the next screen/)).toBeInTheDocument();
    expect(screen.getByText('You cash out')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/about/);
  });

  it('Review makes no dollar floor promise and has no Price protection row', () => {
    render(
      <MobileReviewView amountG={8000} nairaEstimate={1302} usdtEstimate={0.9} usdtMin={0.89} onBack={vi.fn()} onConfirm={vi.fn()} />
    );
    expect(screen.getByText('You get')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/never less than/i);
    expect(document.body.textContent).not.toMatch(/\$\s?\d/);
    expect(document.body.textContent).not.toMatch(/Price protection/);
  });

  it('Welcome states the 10% GoodDollar reserve cost, never a lone "1% fee"', () => {
    render(<WelcomeScreen variant="desk" onWalletApp={vi.fn()} onEmail={vi.fn()} />);
    expect(screen.getByText(/10% goes to GoodDollar/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/A 1% GoodCash fee/);
  });

  it('the Paid screen says when payment was confirmed', () => {
    render(<MobileSuccessView nairaEstimate={1302} onClose={vi.fn()} onViewTransaction={vi.fn()} />);
    expect(screen.getByText('Paid to your bank')).toBeInTheDocument();
    expect(screen.getByText(/^Confirmed /)).toBeInTheDocument();
  });
});

describe('Welcome buttons each do their own thing', () => {
  it('"Use my wallet app" and "Sign in with email or passkey" call different handlers', () => {
    const onWalletApp = vi.fn();
    const onEmail = vi.fn();
    render(<WelcomeScreen variant="phone" onWalletApp={onWalletApp} onEmail={onEmail} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with email or passkey' }));
    expect(onEmail).toHaveBeenCalledTimes(1);
    expect(onWalletApp).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Use my wallet app' }));
    expect(onWalletApp).toHaveBeenCalledTimes(1);
  });

  it('shows why connecting could not start instead of a button that seems dead', () => {
    render(<WelcomeScreen variant="phone" onWalletApp={vi.fn()} onEmail={vi.fn()} connectMessage="Wallet connection is not set up in this build yet." />);
    expect(screen.getByRole('alert')).toHaveTextContent('not set up');
  });
});

describe('Hidden balance stays hidden', () => {
  it('hiding the balance also hides "Get X G$ more", which would give the balance away', () => {
    render(<ReadinessCard variant="phoneHero" balanceG={1240} language="en" ngnPerUsdt={1500} onCashOutClick={vi.fn()} />);
    expect(document.body.textContent).toMatch(/more to cash out/);
    fireEvent.click(screen.getByRole('button', { name: 'Hide balance' }));
    expect(document.body.textContent).not.toMatch(/more to cash out/);
    expect(document.body.textContent).not.toMatch(/1,240/);
    fireEvent.click(screen.getByRole('button', { name: 'Show balance' }));
  });
});

describe('Recent uses the live status', () => {
  it('a cash out the partner has paid shows Paid on Home even if this device saved it as processing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'fulfilled' }) }));
    const item = {
      id: 'x1',
      orderId: 'ord-1',
      timestamp: Date.now(),
      amountInG: 8000,
      amountOutUsdt: 0.9,
      txHash: '0xabc',
      nairaAmount: 1302,
      steps: { swapped: 'completed', sentToPartner: 'completed', paidInNaira: 'processing' },
    } as unknown as SwapHistoryItem;
    render(<RecentActivity history={[item]} ngnPerUsdt={1500} onSeeAll={vi.fn()} />);
    await waitFor(() => expect(screen.getByText('Paid')).toBeInTheDocument());
  });
});

describe('The bank on the Review screen', () => {
  it('asks for a bank first, and the button waits for it', () => {
    render(<MobileReviewView amountG={8000} nairaEstimate={1247} usdtEstimate={0.87} usdtMin={0.86} onBack={vi.fn()} onConfirm={vi.fn()} />);
    expect(screen.getByText('Your bank account')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add bank to continue' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Add bank' }));
    expect(screen.getByRole('dialog', { name: 'Bank details' })).toBeInTheDocument();
  });
});
