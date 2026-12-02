import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { AddGsModal } from './AddGsModal';
import { rememberId, type SecretStore } from '../lib/savedId';

const WALLET = '0x1111111111111111111111111111111111111111';

function mapStore(): SecretStore & { map: Map<string, unknown> } {
  const map = new Map<string, unknown>();
  return { map, get: async (k) => map.get(k), set: async (k, v) => void map.set(k, v), del: async (k) => void map.delete(k) };
}

async function openDetails() {
  fireEvent.change(screen.getByLabelText('Amount in naira'), { target: { value: '1000' } });
  await screen.findByText(/29,500 G\$/);
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  await screen.findByLabelText('ID number');
}

describe('Add G$: remember my details on this device', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).includes('/institutions/')) return new Response(JSON.stringify({ institutions: [] }));
        return new Response(JSON.stringify({ naira: 1000, ngnPerUsd: 1384.5, swapFeeUsd: 0.03, minNaira: 800, validForSeconds: 30, gOut: 30000, gOutMin: 29500, amountOut: 30000, amountOutMin: 29500, asset: 'g' }));
      })
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('is off until ticked, and says plainly where the details are kept', async () => {
    render(<AddGsModal wallet={WALLET} onClose={() => {}} onArrived={() => {}} idStore={mapStore()} />);
    await openDetails();
    const box = screen.getByRole('checkbox', { name: /remember my bank account, date of birth and bvn on this device/i });
    expect(box).not.toBeChecked();
    const note = screen.getByTestId('remember-id').textContent ?? '';
    expect(note).toContain('Saved only on this device');
    expect(note).toContain('GoodCash never gets a copy');
    expect(note).toMatch(/other people use/);
    expect(note).not.toMatch(/partner|KYC|token|encrypt/i);
  });

  it('fills in remembered details for the same wallet, and Forget my details clears them', async () => {
    const s = mapStore();
    await rememberId(WALLET, { idType: 'NIN', idNumber: '12345678901', birthDate: '1990-05-01' }, s);
    render(<AddGsModal wallet={WALLET} onClose={() => {}} onArrived={() => {}} idStore={s} />);
    await openDetails();
    await waitFor(() => expect(screen.getByLabelText('ID number')).toHaveValue('12345678901'));
    expect(screen.getByLabelText('Date of birth')).toHaveValue('1990-05-01');
    expect(screen.getByText('Filled in from this device.')).toBeInTheDocument();
    // saved before the bank account was included: not ticked until they agree to the new wording
    expect(screen.getByRole('checkbox', { name: /remember my bank account, date of birth and nin/i })).not.toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: 'Forget my details' }));
    await waitFor(() => expect(screen.getByLabelText('ID number')).toHaveValue(''));
    expect(screen.getByLabelText('Date of birth')).toHaveValue('');
    expect(s.map.has(`id:${WALLET}`)).toBe(false);
    expect(screen.queryByText('Filled in from this device.')).not.toBeInTheDocument();
  });

  it('is not offered when the browser cannot lock the details', async () => {
    render(<AddGsModal wallet={WALLET} onClose={() => {}} onArrived={() => {}} idStore={null} />);
    await openDetails();
    expect(screen.queryByTestId('remember-id')).not.toBeInTheDocument();
  });
});
