import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { AddGsModal } from './AddGsModal';
import { rememberId, type SecretStore } from '../lib/savedId';

const WALLET = '0x1111111111111111111111111111111111111111';
function mapStore(): SecretStore {
  const map = new Map<string, unknown>();
  return { get: async (k) => map.get(k), set: async (k, v) => void map.set(k, v), del: async (k) => void map.delete(k) };
}

beforeEach(() => {
  const store = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() },
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const u = String(url);
      if (u.includes('/institutions/')) return new Response(JSON.stringify({ institutions: [{ name: 'GTBank', code: 'GTBINGLA', type: 'bank' }] }));
      if (u.includes('/verify-account')) return new Response(JSON.stringify({ accountName: 'ADA OKAFOR' }));
      return new Response(JSON.stringify({ naira: 1000, ngnPerUsd: 1384.5, swapFeeUsd: 0.03, minNaira: 800, validForSeconds: 30, gOut: 30000, gOutMin: 29500, amountOut: 30000, amountOutMin: 29500, asset: 'g' }));
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('Add G$ for a returning customer', () => {
  it('shows the saved bank account and ID on one screen with one tick; Change opens the full form', async () => {
    const s = mapStore();
    await rememberId(WALLET, { idType: 'NIN', idNumber: '12345678901', birthDate: '1990-05-01', bank: { institution: 'GTBINGLA', accountIdentifier: '0123454821' } }, s);
    render(<AddGsModal wallet={WALLET} onClose={() => {}} onArrived={() => {}} idStore={s} />);
    fireEvent.change(screen.getByLabelText('Amount in naira'), { target: { value: '1000' } });
    await screen.findByText(/29,500 G\$/);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    const summary = await screen.findByTestId('saved-details');
    await waitFor(() => expect(summary).toHaveTextContent('ADA OKAFOR'));
    expect(summary).toHaveTextContent('GTBank •••• 4821');
    expect(summary).toHaveTextContent('NIN •••• 8901, born 1990');
    expect(summary).not.toHaveTextContent('12345678901');
    // One screen: one tick, then straight to the bank details
    expect(screen.getByRole('button', { name: 'Get bank details to pay' })).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /I will pay from this account, with my own money/ }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Get bank details to pay' })).toBeEnabled());

    fireEvent.click(screen.getAllByRole('button', { name: 'Change' })[0]);
    expect(screen.getByLabelText('Account number')).toHaveValue('0123454821');
    expect(screen.getByLabelText('ID number')).toHaveValue('12345678901');
  });
});

describe('Add G$: type the amount in G$', () => {
  it('works out the naira from the live price and shows the real quote; the order stays in naira', async () => {
    render(<AddGsModal wallet={WALLET} onClose={() => {}} onArrived={() => {}} idStore={mapStore()} />);
    fireEvent.click(screen.getByRole('button', { name: /type the amount in g\$ instead/i }));
    fireEvent.change(screen.getByLabelText('Amount in G$'), { target: { value: '29,500' } });
    expect(await screen.findByText(/29,500 G\$/)).toBeInTheDocument();
    expect(screen.getByText(/for ₦1,000\. Never less/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled());
    // back to naira keeps the worked-out amount
    fireEvent.click(screen.getByRole('button', { name: /type the amount in naira instead/i }));
    expect(screen.getByLabelText('Amount in naira')).toHaveValue('1,000');
  });

  it('asks for a new price when the asset changes, instead of reusing the G$ price for CELO', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const u = new URL(String(url), 'https://x.test');
      if (u.pathname.includes('/institutions/')) return new Response(JSON.stringify({ institutions: [] }));
      const naira = Number(u.searchParams.get('naira'));
      const out = naira * (u.searchParams.get('asset') === 'celo' ? 0.005 : 29.5);
      return new Response(JSON.stringify({ naira, ngnPerUsd: 1384.5, swapFeeUsd: 0, minNaira: 800, validForSeconds: 30, gOut: out, gOutMin: out, amountOut: out, amountOutMin: out }));
    }));
    render(<AddGsModal wallet={WALLET} onClose={() => {}} onArrived={() => {}} idStore={mapStore()} />);
    fireEvent.click(screen.getByRole('button', { name: /type the amount in g\$ instead/i }));
    fireEvent.change(screen.getByLabelText('Amount in G$'), { target: { value: '59,000' } });
    await screen.findByText(/for ₦2,000\. Never less/);
    fireEvent.click(screen.getByRole('button', { name: /CELO \(for fees\)/ }));
    fireEvent.change(screen.getByLabelText('Amount in CELO'), { target: { value: '10' } });
    expect(await screen.findByText(/for ₦2,000\. Never less/, {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByText('10.00 CELO')).toBeInTheDocument();
  });
});

describe('Add G$: a refunded swap is not replayed', () => {
  it('after a refund, reopening goes straight to "Get my G$" without the old failure message', async () => {
    const order = { orderId: 'o1', status: 'settled', bank: { institution: 'GTB', accountIdentifier: '0123456789', accountName: 'ADA' }, amountToTransfer: '1029', validUntil: '2026-12-06T00:00:00Z' };
    localStorage.setItem('goodcash_addg_order', JSON.stringify({ order, wallet: WALLET, asset: 'g', sent: true, swapRequestId: '0xabc' }));
    const statusCalls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (String(url).includes('/relay/status')) {
        statusCalls.push(String(url));
        return new Response(JSON.stringify({ status: 'refund' }));
      }
      return new Response('{}');
    }));
    const first = render(<AddGsModal wallet={WALLET} onClose={() => {}} onArrived={() => {}} idStore={mapStore()} />);
    expect(await screen.findByText(/That did not go through/)).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem('goodcash_addg_order')!)).toMatchObject({ swapRequestId: '0xabc', swapFailed: true });
    first.unmount();

    const calls = statusCalls.length;
    render(<AddGsModal wallet={WALLET} onClose={() => {}} onArrived={() => {}} idStore={mapStore()} />);
    expect(await screen.findByRole('button', { name: 'Get my G$' })).toBeInTheDocument();
    expect(screen.queryByText(/That did not go through/)).not.toBeInTheDocument();
    expect(statusCalls.length).toBe(calls);
  });
});

describe('Add G$: a top-up finished on another device', () => {
  it('opens fresh with a note instead of asking for "Get my G$" again', async () => {
    const order = { orderId: 'o2', status: 'settled', bank: { institution: 'GTB', accountIdentifier: '0123456789', accountName: 'ADA' }, amountToTransfer: '1029', validUntil: '2026-12-06T00:00:00Z' };
    localStorage.setItem('goodcash_addg_order', JSON.stringify({ order, wallet: WALLET, asset: 'g', sent: true, swapRequestId: '0xabc', swapFailed: true }));
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const u = String(url);
      if (u.includes('/onramp/orders/o2')) return new Response(JSON.stringify({ orderId: 'o2', status: 'settled', stage: 'done', arrived: true }));
      if (u.includes('/relay/status')) return new Response(JSON.stringify({ status: 'refund' }));
      return new Response('{}');
    }));
    render(<AddGsModal wallet={WALLET} onClose={() => {}} onArrived={() => {}} idStore={mapStore()} />);
    expect(await screen.findByText(/Your last top-up is already finished/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Get my G$' })).not.toBeInTheDocument();
    expect(localStorage.getItem('goodcash_addg_order')).toBeNull();
  });
});
