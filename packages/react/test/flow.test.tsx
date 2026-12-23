import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { buildOneTapTransaction, ROUTER_V2 } from '../../core/src';
import { CashOutButton, CashOutFlow, GoodCashProvider, GOODCASH_CSS } from '../src';

afterEach(cleanup);

const ID = '7d0c3a52-1f7e-4c55-9a51-2b7e0a1d9f00';
const QUOTE = {
  object: 'quote', mode: 'test', amountG: '5000', receive: { naira: 780.5, minimumNaira: 770 }, feePercent: 1.5,
  fees: [
    { type: 'gooddollar_contribution', label: 'GoodDollar contribution (10%)', amountG: '500.00' },
    { type: 'goodcash_fee', label: 'GoodCash fee (1%)', naira: 7.8 },
    { type: 'partner_fee', label: 'Test Game fee (0.5%)', naira: 3.9 },
    { type: 'payout_fee', label: 'Bank payout fee', naira: 30 },
  ],
  minimumG: 4700, enough: true, nairaPerDollar: 1500, expiresAt: '',
};

function fakeApi(status: string[] = ['sent', 'processing', 'paid']) {
  let polls = 0;
  const calls: Array<{ method: string; url: string; body?: unknown }> = [];
  const f = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, url, body });
    const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s });
    if (url.includes('forno')) return json({ jsonrpc: '2.0', id: 1, result: '0x' + (500n * 10n ** 18n + 25n * 10n ** 16n).toString(16).padStart(64, '0') });
    if (url.includes('/v1/quote')) return json({ ...QUOTE, enough: !url.includes('amountG=10&') && !url.endsWith('amountG=10') });
    if (url.endsWith('/v1/banks')) return json({ object: 'list', data: [{ code: 'TESTBANKA', name: 'Test Bank A', popular: true }, { code: 'TESTBANKB', name: 'Test Bank B', popular: true }] });
    if (url.endsWith('/v1/banks/verify')) return json({ accountName: 'TEST ACCOUNT' });
    if (method === 'POST' && url.endsWith('/v1/cashouts')) {
      const validUntil = new Date(Date.now() + 1_800_000).toISOString();
      const tx = buildOneTapTransaction({ router: ROUTER_V2, amountWei: 5000n * 10n ** 18n, route: 0, minOut: 600_000n, deadline: 1n, payTo: '0x000000000000000000000000000000000000dEaD', payAmount: 500_000n, orderId: ID });
      return json({ id: ID, object: 'cashout', mode: 'test', status: 'awaiting_signature', wallet: '0x1', amountG: '5000', receive: QUOTE.receive, feePercent: 1.5, partnerRef: null, txHash: null, expiresAt: validUntil, createdAt: '', updatedAt: '', paidAt: null, fees: QUOTE.fees, transaction: tx, order: { router: ROUTER_V2, payTo: '0x000000000000000000000000000000000000dEaD', payAmount: '500000', amountWei: (5000n * 10n ** 18n).toString(), minOut: '600000', validUntil } }, 201);
    }
    if (url.includes('/simulate')) return json({ id: ID, status: 'sent', receive: QUOTE.receive, txHash: '0x7e57' });
    if (url.endsWith(`/v1/cashouts/${ID}`)) return json({ id: ID, status: status[Math.min(polls++, status.length - 1)], receive: QUOTE.receive });
    throw new Error(`unexpected ${method} ${url}`);
  });
  return { f: f as unknown as typeof fetch, calls };
}

const WALLET = '0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef' as const;
const send = vi.fn(async () => `0x${'ab'.repeat(32)}` as `0x${string}`);

function setup(ui: React.ReactElement, status?: string[], key = 'gc_pk_test_' + 'a'.repeat(32)) {
  const api = fakeApi(status);
  render(
    <GoodCashProvider publishableKey={key} fetch={api.f}>
      {ui}
    </GoodCashProvider>
  );
  return api;
}

describe('CashOutFlow', () => {
  it('shows the wallet balance and will not go on with more G$ than the wallet holds (live key)', async () => {
    const user = userEvent.setup();
    setup(<CashOutFlow signer={send} wallet={WALLET} />, undefined, 'gc_pk_live_' + 'a'.repeat(32));
    await screen.findByText('You have 500.25 G$');
    await user.type(screen.getByLabelText('How much G$?'), '5000');
    await screen.findByText("That's more G$ than your wallet holds. You have 500.25 G$.");
    await screen.findByText('₦781');
    expect(screen.getByRole('button', { name: 'Next' })).toHaveProperty('disabled', true);
    await user.click(screen.getByRole('button', { name: 'Use all' }));
    expect(screen.getByLabelText('How much G$?')).toHaveProperty('value', '500.25');
    await waitFor(() => expect(screen.queryByText(/more G\$ than your wallet holds/)).toBeNull());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next' })).toHaveProperty('disabled', false));
  });


  it('walks amount -> bank -> review -> paid, showing every fee in plain words', async () => {
    const user = userEvent.setup();
    const events: string[] = [];
    const api = setup(<CashOutFlow signer={send} wallet={WALLET} partnerRef="player-42" onEvent={(e) => events.push(e.type)} />);

    await user.type(screen.getByLabelText('How much G$?'), '5000');
    await screen.findByText('₦781');
    await user.click(screen.getByRole('button', { name: 'Next' }));

    await user.click(await screen.findByRole('option', { name: 'Test Bank A' }));
    await user.type(screen.getByLabelText('Account number'), '0123456789');
    await screen.findByText('TEST ACCOUNT');
    await user.click(screen.getByRole('button', { name: 'Review' }));

    for (const label of ['GoodDollar contribution (10%)', 'GoodCash fee (1%)', 'Test Game fee (0.5%)', 'Bank payout fee', 'Network fee']) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(screen.getByText(/••••6789/)).toBeTruthy();
    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/swap|slippage|usdt|paycrest|relay|quote/i);

    await user.click(screen.getByRole('button', { name: 'Confirm cash out' }));
    await screen.findByText(/is in your bank account/, {}, { timeout: 15_000 });
    const create = api.calls.find((c) => c.method === 'POST' && c.url.endsWith('/v1/cashouts'))!;
    expect(create.body).toMatchObject({ wallet: WALLET, amountG: '5000', feePercentShown: 1.5, partnerRef: 'player-42', recipient: { bankCode: 'TESTBANKA', accountNumber: '0123456789', accountName: 'TEST ACCOUNT' } });
    expect(events).toEqual(['cashout.created', 'cashout.sent', 'cashout.paid']);
  }, 30_000);

  it('blocks amounts below the minimum with a plain note', async () => {
    const user = userEvent.setup();
    setup(<CashOutFlow signer={send} wallet={WALLET} />);
    await user.type(screen.getByLabelText('How much G$?'), '10');
    await screen.findByText(/smallest cash out is 4,700 G\$/);
    expect((screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('CashOutButton dialog', () => {
  it('opens a labelled modal dialog, traps focus, closes on Escape and gives focus back', async () => {
    const user = userEvent.setup();
    const events: string[] = [];
    setup(<CashOutButton signer={send} wallet={WALLET} onEvent={(e) => events.push(e.type)} />);
    const opener = screen.getByRole('button', { name: 'Cash out to bank' });
    await user.click(opener);
    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-labelledby')).toBeTruthy();
    expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent).toBe('Cash out to your bank');
    expect(dialog.contains(document.activeElement)).toBe(true);
    for (let i = 0; i < 6; i++) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(opener));
    expect(events).toEqual(['closed']);
  });

  it('styles are scoped (every class starts with gcw)', () => {
    const classes = GOODCASH_CSS.match(/\.[a-zA-Z][\w-]*/g) ?? [];
    expect(classes.length).toBeGreaterThan(10);
    expect(classes.every((c) => c.startsWith('.gcw'))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Send to your bank again (board https://claude.ai/artifact/2ZQTiB3LcSKPQvLvTUPdHK)
// ---------------------------------------------------------------------------
const ROOT = '04d8c11d-67ec-4375-ba36-3f57fe5f6c8b';
const AGAIN = '9a53b980-11bd-4d9b-8ad8-9c40a6a5fb0e';
const BANK = { institution: 'OPAYNGPC', institutionName: 'OPay', last4: '4821', accountName: 'ADA O.' };

function againApi(opts: { cameBack?: boolean; status?: string[] } = {}) {
  const base = fakeApi(opts.status);
  let againPolls = 0;
  const calls = base.calls;
  const f = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s });
    if (url.includes('/v1/cashouts/came-back')) {
      calls.push({ method, url });
      return json({ object: 'list', data: opts.cameBack === false ? [] : [{ id: opts.status ? ID : ROOT, object: 'came_back', naira: 7983.38, amountG: '50589', createdAt: '', canResend: true, bank: BANK }] });
    }
    if (method === 'POST' && url.endsWith('/resend')) {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, url, body });
      return json({ id: AGAIN, object: 'cashout', mode: 'test', status: 'awaiting_signature', wallet: WALLET, amountG: '0', receive: { naira: 7950, minimumNaira: 7950 }, feePercent: 1, partnerRef: null, txHash: null, expiresAt: '', createdAt: '', updatedAt: '', paidAt: null, resendOf: ROOT, bank: body?.recipient ? { ...BANK, institutionName: 'Test Bank B', last4: '9999', accountName: 'TEST A.' } : BANK, fees: [], transaction: { chainId: 42220, to: '0x0', data: '0x', value: '0x0' }, order: { token: '0x0', payTo: '0x0', payAmount: '1', maxAmount: '1', validUntil: '' } }, 201);
    }
    if (url.endsWith(`/v1/test/cashouts/${AGAIN}/simulate`)) return json({ id: AGAIN, status: 'sent', receive: { naira: 7950, minimumNaira: 7950 }, txHash: '0x7e57', resendOf: ROOT });
    if (url.endsWith(`/v1/cashouts/${AGAIN}`)) return json({ id: AGAIN, status: againPolls++ ? 'paid' : 'processing', receive: { naira: 7950, minimumNaira: 7950 }, resendOf: ROOT });
    return (base.f as unknown as (u: string, i?: RequestInit) => Promise<Response>)(url, init);
  });
  return { f: f as unknown as typeof fetch, calls };
}

function setupAgain(ui: React.ReactElement, opts: { cameBack?: boolean; status?: string[] } = {}) {
  const api = againApi(opts);
  render(
    <GoodCashProvider publishableKey={'gc_pk_test_' + 'a'.repeat(32)} fetch={api.f}>
      {ui}
    </GoodCashProvider>
  );
  return api;
}

describe('CashOutFlow: send to your bank again', () => {
  it('offers money that came back when cash out opens, to the same bank, then shows it paid', async () => {
    const user = userEvent.setup();
    const api = setupAgain(<CashOutFlow signer={send} wallet={WALLET} />);
    expect(await screen.findByText("Your ₦7,983 cash out wasn't paid")).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Send to my bank again' }));

    expect(await screen.findByText('₦7,950')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Send to your bank again' })).toBeTruthy();
    expect(screen.getByText('ADA O.')).toBeTruthy();
    expect(screen.getByText(/OPay ••••4821/)).toBeTruthy();
    expect(screen.getByText(/Last time this bank couldn't be paid/)).toBeTruthy();
    expect(screen.getByText('GoodCash fee')).toBeTruthy();
    expect(screen.getByText('Free')).toBeTruthy();
    expect(document.body.textContent ?? '').not.toMatch(/usdt|paycrest|refund|about/i);
    const made = api.calls.find((c) => c.method === 'POST' && c.url.endsWith(`/v1/cashouts/${ROOT}/resend`))!;
    expect(made.body).toEqual({ wallet: WALLET });

    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await screen.findByText(/is in your bank account/, {}, { timeout: 15_000 });
  }, 30_000);

  it('can send it to another bank instead', async () => {
    const user = userEvent.setup();
    const api = setupAgain(<CashOutFlow signer={send} wallet={WALLET} />);
    await user.click(await screen.findByRole('button', { name: 'Send to my bank again' }));
    await user.click(await screen.findByRole('button', { name: 'Change bank' }));
    await user.click(await screen.findByRole('option', { name: 'Test Bank B' }));
    await user.type(screen.getByLabelText('Account number'), '0123459999');
    await screen.findByText('TEST ACCOUNT');
    await user.click(screen.getByRole('button', { name: 'Review' }));
    expect(await screen.findByText(/Test Bank B ••••9999/)).toBeTruthy();
    expect(screen.queryByText(/Last time this bank couldn't be paid/)).toBeNull();
    const made = api.calls.filter((c) => c.method === 'POST' && c.url.endsWith('/resend')).pop()!;
    expect(made.body).toEqual({ wallet: WALLET, recipient: { bankCode: 'TESTBANKB', accountNumber: '0123459999', accountName: 'TEST ACCOUNT' } });
  }, 30_000);

  it('says nothing when no money came back', async () => {
    setupAgain(<CashOutFlow signer={send} wallet={WALLET} />, { cameBack: false });
    await screen.findByLabelText('How much G$?');
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText(/wasn't paid/)).toBeNull();
  });

  it('right after a cash out is sent back, offers to send it again', async () => {
    const user = userEvent.setup();
    setupAgain(<CashOutFlow signer={send} wallet={WALLET} />, { status: ['sent', 'refunded'] });
    await user.type(screen.getByLabelText('How much G$?'), '5000');
    await screen.findByText('₦781');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(await screen.findByRole('option', { name: 'Test Bank A' }));
    await user.type(screen.getByLabelText('Account number'), '0123456789');
    await screen.findByText('TEST ACCOUNT');
    await user.click(screen.getByRole('button', { name: 'Review' }));
    await user.click(screen.getByRole('button', { name: 'Confirm cash out' }));
    expect(await screen.findByText("Your bank couldn't be paid", {}, { timeout: 15_000 })).toBeTruthy();
    expect(await screen.findByText("Your money came back to your wallet. It's safe there.")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send to my bank again' })).toBeTruthy();
  }, 30_000);
});
