import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ClaimCard, type ClaimDeps } from './ClaimCard';

// The test page has no localStorage of its own
const saved = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v), removeItem: (k: string) => void saved.delete(k), clear: () => saved.clear() });

const W = '0x2222222222222222222222222222222222222222';

function deps(over: Partial<ClaimDeps> = {}): ClaimDeps {
  return {
    readClaim: vi.fn(async () => ({ readyG: 120.87, nextAt: 0 })),
    needsClaimGas: vi.fn(async () => false),
    askClaimGas: vi.fn(async () => 'sent' as const),
    waitForClaimGas: vi.fn(async () => true),
    sendClaim: vi.fn(async () => '0xabc' as const),
    confirmClaim: vi.fn(async () => 120.87),
    reportClaim: vi.fn(async () => true),
    ...over,
  };
}

describe('ClaimCard', () => {
  it('offers the daily G$ to someone not verified yet, and its button opens the one-time step', () => {
    const onVerify = vi.fn();
    render(<ClaimCard wallet={W} verified="not_verified" onVerify={onVerify} deps={deps()} />);
    expect(screen.queryByText(/verify/i)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Claim' }));
    expect(onVerify).toHaveBeenCalled();
  });

  it('shows nothing while verification is still being checked', () => {
    const { container } = render(<ClaimCard wallet={W} verified="checking" onVerify={() => undefined} deps={deps()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('claims in one tap and says what arrived', async () => {
    const d = deps();
    const onClaimed = vi.fn();
    render(<ClaimCard wallet={W} verified="verified" onVerify={() => undefined} onClaimed={onClaimed} deps={d} />);
    expect(await screen.findByText('+120.87 G$')).toBeInTheDocument();
    (d.readClaim as ReturnType<typeof vi.fn>).mockResolvedValue({ readyG: 0, nextAt: Date.now() + 5 * 3600_000 });
    fireEvent.click(screen.getByRole('button', { name: 'Claim' }));
    await waitFor(async () => expect((await screen.findByTestId('claim-card')).textContent).toMatch(/claimed · next in|in your balance/i));
    expect(onClaimed).toHaveBeenCalledWith(120.87);
    expect(d.askClaimGas).not.toHaveBeenCalled();
    expect(d.reportClaim).toHaveBeenCalledWith(W, '0xabc'); // so it counts as a GoodCash claim
    await waitFor(() => expect(screen.getByTestId('claim-card').textContent).toMatch(/next in/));
  });

  it('gets the network fee first when the wallet has none', async () => {
    const d = deps({ needsClaimGas: vi.fn(async () => true) });
    render(<ClaimCard wallet={W} verified="verified" onVerify={() => undefined} deps={d} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Claim' }));
    await waitFor(async () => expect((await screen.findByTestId('claim-card')).textContent).toMatch(/claimed · next in|in your balance/i));
    expect(d.askClaimGas).toHaveBeenCalledWith(W);
    expect(d.sendClaim).toHaveBeenCalled();
  });

  it('still opens the wallet when GoodDollar refuses but the claim cost is there', async () => {
    const d = deps({ needsClaimGas: vi.fn(async () => true), askClaimGas: vi.fn(async () => 'refused' as const), canTryClaim: vi.fn(async () => true) });
    render(<ClaimCard wallet={W} verified="verified" onVerify={() => undefined} deps={d} />);
    fireEvent.click(await screen.findByRole('button', { name: /claim/i }));
    await waitFor(() => expect(d.sendClaim).toHaveBeenCalled());
  });

  it('when the fee cannot be had, says so plainly and offers to add CELO, without asking the wallet', async () => {
    const onAddCelo = vi.fn();
    const d = deps({ needsClaimGas: vi.fn(async () => true), askClaimGas: vi.fn(async () => 'refused' as const) });
    render(<ClaimCard wallet={W} verified="verified" onVerify={() => undefined} onAddCelo={onAddCelo} deps={d} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Claim' }));
    expect(await screen.findByText(/need a little CELO to claim/)).toBeInTheDocument();
    expect(d.sendClaim).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Add a little CELO' }));
    expect(onAddCelo).toHaveBeenCalled();
  });

  it('shows when the next claim opens once today is claimed', async () => {
    const d = deps({ readClaim: vi.fn(async () => ({ readyG: 0, nextAt: Date.now() + 3 * 3600_000 + 5 * 60_000 })) });
    render(<ClaimCard wallet={W} verified="verified" onVerify={() => undefined} deps={d} />);
    expect(await screen.findByText('Claimed', undefined, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByTestId('claim-card').textContent).toMatch(/^Claimed · next in 3h \d+m$/);
  });

  it('a cancel in the wallet leaves the claim ready to try again', async () => {
    const d = deps({ sendClaim: vi.fn(async () => { throw Object.assign(new Error('User rejected'), { code: 4001 }); }) });
    render(<ClaimCard wallet={W} verified="verified" onVerify={() => undefined} deps={d} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Claim' }));
    expect(await screen.findByText(/You cancelled in your wallet/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Claim' })).toBeEnabled();
  });
});

describe('ClaimCard tells Home whether it is on screen', () => {
  it('hidden while verification is being checked, shown for someone not verified yet, shown once today is loaded', async () => {
    const shown = vi.fn();
    const { rerender } = render(<ClaimCard wallet={W} verified="checking" onVerify={() => undefined} deps={deps()} onShownChange={shown} />);
    expect(shown).toHaveBeenLastCalledWith(false);
    rerender(<ClaimCard wallet={W} verified="not_verified" onVerify={() => undefined} deps={deps()} onShownChange={shown} />);
    expect(shown).toHaveBeenLastCalledWith(true);
    rerender(<ClaimCard wallet={W} verified="verified" onVerify={() => undefined} deps={deps()} onShownChange={shown} />);
    await waitFor(() => expect(shown).toHaveBeenLastCalledWith(true));
  });

  it('says claimed as soon as the chain shows it, even while the wallet has not answered yet', async () => {
    let ready = 120.87;
    const d = deps({
      readClaim: vi.fn(async () => ({ readyG: ready, nextAt: ready ? 0 : Date.now() + 5 * 3600_000 })),
      sendClaim: vi.fn(() => new Promise<`0x${string}`>(() => undefined)), // the wallet never hands back
    });
    const onClaimed = vi.fn();
    render(<ClaimCard wallet={W} verified="verified" onVerify={() => undefined} onClaimed={onClaimed} deps={d} watchEveryMs={20} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Claim' }));
    expect(await screen.findByText('Confirm the claim in your wallet')).toBeInTheDocument();
    ready = 0; // the claim lands
    expect(await screen.findByText('+120.87 G$')).toBeInTheDocument();
    await waitFor(async () => expect((await screen.findByTestId('claim-card')).textContent).toMatch(/claimed · next in/i));
    expect(onClaimed).toHaveBeenCalledWith(120.87);
    expect(d.reportClaim).toHaveBeenCalledTimes(1);
    expect(d.reportClaim).toHaveBeenCalledWith(W, null); // still counted: the server finds it
  });

  it('counts a claim that landed while the page was closed, once, even with two cards on the page', async () => {
    localStorage.setItem('gc_claim_pending', JSON.stringify({ w: W, at: Date.now() - 60_000 }));
    const d = deps({ readClaim: vi.fn(async () => ({ readyG: 0, nextAt: Date.now() + 5 * 3600_000 })) });
    render(<><ClaimCard wallet={W} verified="verified" onVerify={() => undefined} deps={d} /><ClaimCard wallet={W} verified="verified" onVerify={() => undefined} deps={d} /></>);
    await waitFor(() => expect(d.reportClaim).toHaveBeenCalledWith(W, null));
    await waitFor(() => expect(localStorage.getItem('gc_claim_pending')).toBeNull());
    expect(d.reportClaim).toHaveBeenCalledTimes(1);
  });

  it('does not report an old claim or one made elsewhere', async () => {
    const d = deps({ readClaim: vi.fn(async () => ({ readyG: 0, nextAt: Date.now() + 5 * 3600_000 })) });
    localStorage.setItem('gc_claim_pending', JSON.stringify({ w: W, at: Date.now() - 20 * 60_000 }));
    render(<ClaimCard wallet={W} verified="verified" onVerify={() => undefined} deps={d} />);
    await waitFor(() => expect(d.readClaim).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 30));
    expect(d.reportClaim).not.toHaveBeenCalled();
    localStorage.clear();
  });

  it('a slow confirmation that times out after the claim landed still shows claimed, not an error', async () => {
    let ready = 120.87;
    const d = deps({
      readClaim: vi.fn(async () => ({ readyG: ready, nextAt: ready ? 0 : Date.now() + 5 * 3600_000 })),
      confirmClaim: vi.fn(async () => { ready = 0; throw new Error('Timed out while waiting for transaction'); }),
    });
    render(<ClaimCard wallet={W} verified="verified" onVerify={() => undefined} deps={d} watchEveryMs={5000} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Claim' }));
    await waitFor(async () => expect((await screen.findByTestId('claim-card')).textContent).toMatch(/claimed · next in/i));
    expect(screen.queryByText(/did not go through/)).toBeNull();
  });
});
