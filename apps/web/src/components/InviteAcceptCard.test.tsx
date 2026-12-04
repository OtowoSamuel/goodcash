import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { InviteAcceptCard } from './InviteAcceptCard';
import { REF_KEY } from '../lib/referral';

const W = '0x3333333333333333333333333333333333333333';
const A = '0x2222222222222222222222222222222222222222';

describe('InviteAcceptCard', () => {
  beforeEach(() => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
      clear: () => data.clear(),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('shows nothing without a saved invite', () => {
    const { container } = render(<InviteAcceptCard wallet={W} accept={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('asks to accept before verifying, and says it is free', async () => {
    localStorage.setItem(REF_KEY, A);
    const accept = vi.fn(async () => 'joined' as const);
    render(<InviteAcceptCard wallet={W} accept={accept} />);
    expect(screen.getByText(/then verify with GoodDollar and claim your free G\$ in GoodCash/)).toBeInTheDocument();
    expect(screen.getByText(/No money is sent/)).toBeInTheDocument();
    expect(screen.queryByText(/G\$ 1,000/)).toBeNull(); // no welcome gift since 30 Nov 2026
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(await screen.findByText(/Invite accepted/)).toBeInTheDocument();
    expect(screen.queryByText(/G\$ 1,000/)).toBeNull();
    expect(accept).toHaveBeenCalledWith(W);
  });

  it('explains plainly when the invite is not for this person', async () => {
    localStorage.setItem(REF_KEY, A);
    render(<InviteAcceptCard wallet={W} accept={vi.fn(async () => 'not_new' as const)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(await screen.findByText(/for people new to GoodCash/)).toBeInTheDocument();
  });

  it('lets them try again after cancelling in the wallet', async () => {
    localStorage.setItem(REF_KEY, A);
    render(<InviteAcceptCard wallet={W} accept={vi.fn(async () => { throw Object.assign(new Error('User rejected'), { code: 4001 }); })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(await screen.findByText(/You cancelled/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Accept' })).toBeEnabled();
  });

  it('on a phone wallet app, offers a button that opens the wallet while it waits, and says so if the wallet never answers', async () => {
    localStorage.setItem(REF_KEY, A);
    localStorage.setItem('WALLETCONNECT_DEEPLINK_CHOICE', JSON.stringify({ name: 'MetaMask', href: 'metamask://' }));
    let fail: (e: unknown) => void = () => {};
    render(<InviteAcceptCard wallet={W} accept={vi.fn(() => new Promise<never>((_, reject) => { fail = reject; }))} />);
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(await screen.findByRole('button', { name: 'Open MetaMask to sign' })).toBeEnabled();
    fail(Object.assign(new Error('WALLET_TIMEOUT'), { code: 'WALLET_TIMEOUT' }));
    expect(await screen.findByText(/Your wallet did not answer/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Accept' })).toBeEnabled();
  });
});
