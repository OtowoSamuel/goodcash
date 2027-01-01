import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, renderHook, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { InviteAcceptScreen, useFriendInvite, type InviteAcceptProps } from './InviteAccept';
import { REF_KEY } from '../lib/referral';

const W = '0x3333333333333333333333333333333333333333';
const A = '0x2222222222222222222222222222222222222222';

describe('Accept a friend\'s invite', () => {
  beforeEach(() => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k), clear: () => data.clear() });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"ok":true}')));
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  const show = (over: Partial<InviteAcceptProps> = {}) => {
    const p: InviteAcceptProps = { wallet: W, from: { name: 'kemi33', avatar: 6 }, myAvatar: 7, open: true, need: 3, verified: false, intent: 'claim', voteOpen: false, onVote: vi.fn(), onAccepted: vi.fn(), onClose: vi.fn(), onClaim: null, accept: vi.fn(async () => 'joined_bonus' as const), verify: vi.fn(async () => undefined), ballotOf: vi.fn(async () => ({ active: true, mine: 0 })) as never, email: true, ...over };
    return { p, ...render(<InviteAcceptScreen {...p} />) };
  };
  const btn = (name: string) => screen.getByRole('button', { name });
  const never = () => new Promise<never>(() => undefined);

  it('names the friend and what they get', () => {
    show();
    expect(screen.getByText('@kemi33 invited you')).toBeInTheDocument();
    expect(screen.getByRole('heading')).toHaveTextContent('Claim G$ for 3 days.Get a bonus.');
  });

  it('with email: one tap, no word about a wallet, then straight to verifying', async () => {
    const { p, container } = show();
    expect(container.textContent).not.toMatch(/wallet/i);
    fireEvent.click(btn('Accept'));
    expect(btn('Accepting…')).toBeDisabled();
    expect(container.textContent).not.toMatch(/wallet/i);
    fireEvent.click(await screen.findByRole('button', { name: 'Verify with GoodDollar' }));
    expect(container.textContent).not.toMatch(/wallet/i);
    expect(p.onAccepted).toHaveBeenCalledTimes(1);
    expect(p.verify).toHaveBeenCalledWith(W, 'claim');
  });

  it('with email: no answer in 30 seconds offers another go, and that one works', async () => {
    vi.useFakeTimers();
    const accept = vi.fn().mockImplementationOnce(never).mockResolvedValueOnce('joined');
    show({ accept });
    fireEvent.click(btn('Accept'));
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(screen.getByRole('alert')).toHaveTextContent('Check your internet');
    fireEvent.click(btn('Try again'));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByText('Invite accepted')).toBeInTheDocument();
  });

  it('with a wallet: Open and Try again are there at once, and a late yes to the first try still counts', async () => {
    localStorage.setItem('WALLETCONNECT_DEEPLINK_CHOICE', JSON.stringify({ name: 'MetaMask', href: 'metamask://' }));
    let yes: (v: 'joined') => void = () => {};
    const accept = vi.fn().mockImplementationOnce(() => new Promise((r) => { yes = r; })).mockImplementation(never);
    const { p } = show({ email: false, accept });
    fireEvent.click(btn('Accept'));
    expect(btn('Open MetaMask')).toBeEnabled();
    fireEvent.click(btn('Try again'));
    expect(accept).toHaveBeenCalledTimes(2);
    await act(async () => yes('joined'));
    expect(screen.getByText('Invite accepted')).toBeInTheDocument();
    expect(p.onAccepted).toHaveBeenCalledTimes(1);
  });

  it('says so when they cancel, and when the invite is not for them', async () => {
    const { unmount } = show({ email: false, accept: vi.fn(async () => { throw Object.assign(new Error('no'), { code: 4001 }); }) });
    fireEvent.click(btn('Accept'));
    expect(await screen.findByRole('alert')).toHaveTextContent('You cancelled');
    unmount();
    const { p } = show({ accept: vi.fn(async () => 'not_new' as const) });
    fireEvent.click(btn('Accept'));
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
    expect(p.onClose).toHaveBeenCalled();
  });

  it('someone already verified goes on to claim', async () => {
    const onClaim = vi.fn();
    show({ verified: true, onClaim });
    fireEvent.click(btn('Accept'));
    fireEvent.click(await screen.findByRole('button', { name: 'Claim free G$' }));
    expect(onClaim).toHaveBeenCalled();
    expect(screen.queryByText('Verify with GoodDollar')).toBeNull();
  });

  it('promises no bonus once rewards have ended', () => {
    const { container } = show({ open: false });
    expect(container.textContent).not.toMatch(/bonus|reward/i);
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
  });

  it('waits for the server to say invites are open, and is gone once accepted', async () => {
    const wallet = '0x' + '4'.repeat(40);
    vi.stubGlobal('fetch', vi.fn(async (u: string) => new Response(JSON.stringify(String(u).includes('/invite/me') ? { state: 'open', rewardG: 2000, need: 3, friends: [] } : { ok: true }))));
    const find = vi.fn(async () => ({ name: 'kemi33', avatar: 6 }));
    expect(renderHook(() => useFriendInvite(wallet, find)).result.current).toBeNull(); // no link opened
    localStorage.setItem(REF_KEY, A);
    const { result } = renderHook(() => useFriendInvite(wallet, find));
    await waitFor(() => expect(result.current).toMatchObject({ open: true, need: 3, from: { name: 'kemi33' } }));
    act(() => result.current!.done());
    expect(result.current).toBeNull();
  });
});
