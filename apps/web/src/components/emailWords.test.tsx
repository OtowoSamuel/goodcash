import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { setActiveProvider } from '../lib/router';
import { ClaimCard } from './ClaimCard';
import { FreeFeeModal } from './CashOutWeek';
import { useFirstBonus } from './FirstBonus';
import type { FirstBonus } from '../lib/firstBonus';

const W = '0x2222222222222222222222222222222222222222';
const never = () => new Promise<never>(() => undefined);
const provider = { request: async () => null } as never;
afterEach(() => setActiveProvider(null));

const claim = async () => {
  render(<ClaimCard wallet={W} verified="verified" onVerify={() => undefined} deps={{ readClaim: async () => ({ readyG: 90, nextAt: 0 }), needsClaimGas: async () => false, askClaimGas: async () => 'sent', waitForClaimGas: async () => true, sendClaim: never, confirmClaim: never }} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Claim' }));
};

describe('people who signed in with email are never sent to a wallet', () => {
  it('claim', async () => {
    setActiveProvider(provider, 'magic');
    await claim();
    expect(await screen.findByText('Claiming your G$…')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/wallet/i);
  });
  it('claim, with a wallet app: unchanged', async () => {
    setActiveProvider(provider);
    await claim();
    expect(await screen.findByText('Confirm the claim in your wallet')).toBeInTheDocument();
  });
  it('free network fee', async () => {
    setActiveProvider(provider, 'magic');
    render(<FreeFeeModal wallet={W} deps={{ ask: never, waitForCelo: never }} onCashOut={() => undefined} onClose={() => undefined} />);
    expect(screen.getByText('Tap once')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Get the network fee' }));
    expect(await screen.findByRole('button', { name: 'Getting the network fee…' })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/in your wallet|sign/i);
  });
});

describe('the bonus row moves by itself', () => {
  it('reads again when the person comes back, and a failed read does not hide it', async () => {
    const answers: FirstBonus[] = [{ state: 'claiming', days: 2, need: 3 }, { state: 'none' }, { state: 'ready', days: 3, need: 3 }];
    const load = vi.fn(async () => answers.shift()!);
    const Row = () => <p>{JSON.stringify(useFirstBonus(W, 0, load))}</p>;
    render(<Row />);
    expect(await screen.findByText(/"days":2/)).toBeInTheDocument();
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(screen.getByText(/"days":2/)).toBeInTheDocument();
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(screen.getByText(/"ready"/)).toBeInTheDocument();
  });
});
