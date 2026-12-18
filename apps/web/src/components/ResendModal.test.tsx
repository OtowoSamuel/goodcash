import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

const sent: Array<Record<string, unknown>> = [];
vi.mock('../lib/router', async (orig) => {
  const real = await orig<typeof import('../lib/router')>();
  return {
    ...real,
    sendUsdtDeposit: vi.fn(async (a: Record<string, unknown>) => {
      sent.push(a);
      return '0x' + 'ab'.repeat(32);
    }),
  };
});

import { ResendModal } from './ResendModal';
import { mergeServerHistory } from '../lib/historySync';

const WALLET = '0x6669f2fadac4f46f1fc0fca98456fd067c6c5b85';
const ROOT = '9cab190a-13e7-4c2a-9f8d-18b55dad7337';
const NEW = '11111111-2222-4333-8444-555555555555';
const BANK = { institution: 'GTBINGLA', institutionName: 'GTBank', last4: '4821', accountName: 'ADA OKAFOR' };

let info: Record<string, unknown>;
let posts: Array<{ url: string; body: Record<string, unknown> }>;
let newStatus: string;

beforeEach(() => {
  sent.length = 0;
  posts = [];
  newStatus = 'initiated';
  info = { canResend: true, cameBack: '0.767600', available: '0.767600', bank: BANK };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.includes('/institutions/')) return Response.json({ institutions: [] });
      if (u.includes(`/orders/${ROOT}/resend`) && init?.method === 'POST') {
        posts.push({ url: u, body: JSON.parse(String(init.body)) });
        return Response.json(
          { orderId: NEW, receiveAddress: '0x' + '7'.repeat(40), amountToSend: '0.765000', amount: '0.750000', senderFee: '0.007500', rate: '1430', expectedNaira: '1072.50', transactionFee: '0.0075', validUntil: new Date(Date.now() + 1_800_000).toISOString(), status: 'initiated', currency: 'USDT', network: 'celo', payAmountAtomic: '765000', bank: BANK, resendOf: ROOT },
          { status: 201 }
        );
      }
      if (u.includes(`/orders/${ROOT}/resend`)) return Response.json(info);
      if (u.includes(`/orders/${NEW}`)) return Response.json({ orderId: NEW, status: newStatus });
      return Response.json({});
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('send a refunded cash out to the bank again', () => {
  it('shows the naira, the same bank (masked) and the fee, then sends the dollars once and follows it to Paid', async () => {
    render(<ResendModal orderId={ROOT} wallet={WALLET} onClose={() => {}} />);
    expect(await screen.findByText(/To GTBank •••• 4821, ADA OKAFOR/)).toBeInTheDocument();
    expect(screen.getAllByText('₦1,073').length).toBeGreaterThan(0);
    expect(screen.getByText('$0.77')).toBeInTheDocument();
    expect(posts[0].body).toMatchObject({ wallet: WALLET });
    expect(posts[0].body).not.toHaveProperty('recipient');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ from: WALLET, to: '0x' + '7'.repeat(40), amount: '0.765000', orderId: NEW, maxAmount: 0.7676 });
    expect(await screen.findByText(/Your bank is being paid now/)).toBeInTheDocument();
    newStatus = 'settled';
    expect(await screen.findByText(/sent to your bank\./, undefined, { timeout: 8000 })).toBeInTheDocument();
  }, 12_000);

  it('says plainly when it cannot go, and offers nothing to send', async () => {
    info = { canResend: false, reason: 'too_small' };
    render(<ResendModal orderId={ROOT} wallet={WALLET} onClose={() => {}} />);
    expect(await screen.findByText(/too small to send to a bank\. It stays in your wallet as dollars/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument();
    expect(posts).toHaveLength(0);
  });
});

describe('History knows a payout came back', () => {
  const H = '0x' + 'cd'.repeat(32);
  const sw = (over: Record<string, unknown>) => ({ txHash: H, amountG: 770, usdtReceived: 0.77, at: 1_797_000_000, orderId: ROOT, ...over });
  it('marks a refunded payout, and a refund sent again and paid as paid', () => {
    expect(mergeServerHistory([], [sw({ status: 'refunded' })])[0]).toMatchObject({ payoutRefunded: true });
    const paid = mergeServerHistory([], [sw({ status: 'refunded', resent: { orderId: NEW, status: 'settled' } })])[0];
    expect(paid.payoutRefunded).toBeFalsy();
    expect(paid.steps?.paidInNaira).toBe('completed');
  });
});
