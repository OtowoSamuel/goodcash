import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { InviteRewards } from './InviteRewards';
import { InviteModal } from './InviteModal';
import { fetchInvite, type Invite } from '../lib/invite';

const W = '0x2222222222222222222222222222222222222222';
const base: Invite = { state: 'open', rewardG: 2000, need: 3, earnedG: 0, done: 0, waiting: 0, verified: true, friends: [] };
const some: Invite = { ...base, earnedG: 4000, done: 2, waiting: 2, friends: [
  { name: 'ada1', avatar: 5, days: 3, done: true, paid: true }, { name: 'bola2', avatar: 3, days: 3, done: true, paid: false },
  { name: 'chi3', avatar: 2, days: 3, done: false, paid: false }, { name: null, avatar: 9, days: 1, done: false, paid: false },
] };
const show = (invite: Invite, open = vi.fn()) => { const r = render(<InviteRewards wallet={W} invite={invite} onClose={() => undefined} open={open} />); return { ...r, open }; };

describe('Invite friends', () => {
  it('first time: the offer, the steps and the WhatsApp link', () => {
    const { open } = show(base);
    expect(screen.getByRole('heading', { name: /Bring a friend.*Get 2,000 G\$/ })).toBeInTheDocument();
    expect(screen.getByText('They claim free G$ for 3 days')).toBeInTheDocument();
    expect(screen.getByText('Free. Invite as many as you like, while rewards last.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Share on WhatsApp' }));
    expect(decodeURIComponent(open.mock.calls[0][0])).toContain(`https://goodcash.xyz/?ref=${W}`);
  });

  it('with friends: what they earned, each step, and a reminder that fits', () => {
    const { open } = show(some);
    expect(screen.getByText('4,000 G$')).toBeInTheDocument();
    expect(screen.getByText('2 friends done, 2 on the way')).toBeInTheDocument();
    expect(screen.getByText('+2,000 G$')).toBeInTheDocument();
    expect(screen.getByText('Processing')).toBeInTheDocument();
    expect(screen.getByText('Now join us and add a bank')).toBeInTheDocument();
    expect(screen.getByText('1 of 3 days claimed')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remind @chi3' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remind your friend' }));
    expect(decodeURIComponent(open.mock.calls[0][0])).toContain('add your bank');
    expect(decodeURIComponent(open.mock.calls[1][0])).toContain('claim your free G$');
  });

  it('when rewards have run out it promises nothing new, and says joined friends still count', () => {
    show({ ...some, state: 'over' });
    expect(screen.getByText('Rewards have run out')).toBeInTheDocument();
    expect(screen.getByText(/Friends who already joined still count/)).toBeInTheDocument();
    expect(screen.queryByText(/while rewards last/)).toBeNull();
    expect(screen.queryByText(/Get 2,000/)).toBeNull();
  });

  it('shows the link to copy by hand when copying is blocked', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: () => Promise.reject(new Error('no')) } });
    show(base);
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    expect(await screen.findByText(`https://goodcash.xyz/?ref=${W}`)).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('is only used when the server says the round is running', async () => {
    const answer = (body: unknown, ok = true) => (async () => ({ ok, json: async () => body })) as unknown as typeof fetch;
    expect(await fetchInvite(W, answer(base))).toEqual(base);
    expect(await fetchInvite(W, answer({ ...base, state: 'off' }))).toBeNull();
    expect(await fetchInvite(W, answer({}, false))).toBeNull();
    expect(await fetchInvite(W, (async () => { throw new Error('down'); }) as unknown as typeof fetch)).toBeNull();
    vi.stubGlobal('fetch', answer({ ...base, state: 'off' }));
    render(<InviteModal wallet={W} onClose={() => undefined} />);
    expect(await screen.findByText('Your link')).toBeInTheDocument();
    expect(screen.queryByText(/Bring a friend/)).toBeNull();
    vi.stubGlobal('fetch', answer(base));
    render(<InviteModal wallet={W.replace(/2$/, '3')} onClose={() => undefined} />);
    expect(await screen.findByText(/Bring a friend/)).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});
