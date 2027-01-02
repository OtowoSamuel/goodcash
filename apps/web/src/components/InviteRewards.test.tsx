import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
    expect(screen.getByRole('heading', { name: /Bring 2 friends.*Get 4,000 G\$/ })).toBeInTheDocument();
    expect(screen.getByText('They claim free G$ for 3 days')).toBeInTheDocument();
    expect(screen.getAllByRole('list')[0]).toHaveTextContent('4,000 G$ 2 friends8,000 G$ 4 friends12,000 G$ 6 friends');
    expect(screen.getByText('You get 2,000 G$ for each friend')).toBeInTheDocument();
    expect(screen.getByText('New friends only. While rewards last.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send on WhatsApp' }));
    expect(decodeURIComponent(open.mock.calls[0][0])).toContain(`https://goodcash.xyz/?ref=${W}`);
  });

  it('with friends: what they earned, each step, and a reminder that fits', () => {
    const { open } = show(some);
    // One of the two rewards is still on its way, so it says earned, not got
    expect(screen.getByRole('heading', { name: /You earned 4,000 G\$.*Now bring 2 more/ })).toBeInTheDocument();
    expect(screen.getByText('+2,000 G$')).toBeInTheDocument();
    expect(screen.getByText('Processing')).toBeInTheDocument();
    expect(screen.getByText('Now join us and add a bank')).toBeInTheDocument();
    expect(screen.getByText('1 of 3 days claimed')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remind @chi3' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remind your friend' }));
    expect(decodeURIComponent(open.mock.calls[0][0])).toContain('add your bank');
    expect(decodeURIComponent(open.mock.calls[1][0])).toContain('claim your free G$');
  });

  it('a friend without the face check is shown and reminded about that, not about claiming', () => {
    const { open } = show({ ...base, waiting: 1, friends: [{ name: 'dayo4', avatar: 1, days: 0, done: false, paid: false, check: true }] });
    expect(screen.getByText('Needs a face check')).toBeInTheDocument();
    expect(screen.queryByText('0 of 3 days claimed')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Remind @dayo4' }));
    expect(decodeURIComponent(open.mock.calls[0][0])).toContain('You don almost start. Do the quick face check on GoodCash');
  });

  it('a friend whose first face check ran out is asked to do it once more', () => {
    const { open } = show({ ...base, waiting: 1, friends: [{ name: 'dayo4', avatar: 1, days: 2, done: false, paid: false, check: true }] });
    fireEvent.click(screen.getByRole('button', { name: 'Remind @dayo4' }));
    expect(decodeURIComponent(open.mock.calls[0][0])).toContain('Do it once more');
  });

  it('after one friend it says what they got and asks for one more; after six the stairs go on', () => {
    const one = { ...base, earnedG: 2000, done: 1, waiting: 1, friends: [some.friends[3], some.friends[0]] };
    const { unmount, container } = show(one);
    expect(screen.getByRole('heading', { name: /You got 2,000 G\$.*Now bring 1 more/ })).toBeInTheDocument();
    const first = container.querySelectorAll('.gc-inv__stairs li:first-child img');
    expect([...first].map((i) => i.className)).toEqual(['', 'is-open']);
    unmount();
    show({ ...one, earnedG: 12000, done: 6 });
    expect(screen.getAllByRole('list')[0]).toHaveTextContent('16,000 G$ 8 friends20,000 G$ 10 friends24,000 G$ 12 friends');
  });

  it('with friends on the way but none done, the offer stays', () => {
    show({ ...base, waiting: 1, friends: [some.friends[3]] });
    expect(screen.getByRole('heading', { name: /Bring 2 friends.*Get 4,000 G\$/ })).toBeInTheDocument();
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
    expect(await fetchInvite(W, answer({}, false))).toBeUndefined();
    expect(await fetchInvite(W, (async () => { throw new Error('down'); }) as unknown as typeof fetch)).toBeUndefined();
    vi.stubGlobal('fetch', answer({ ...base, state: 'off' }));
    render(<InviteModal wallet={W} onClose={() => undefined} />);
    expect(await screen.findByText('Your link')).toBeInTheDocument();
    expect(screen.queryByText(/Bring 2 friends/)).toBeNull();
    vi.stubGlobal('fetch', answer(base));
    render(<InviteModal wallet={W.replace(/2$/, '3')} onClose={() => undefined} />);
    expect(await screen.findByText(/Bring 2 friends/)).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('lists voting with the steps, as optional, and opens it', async () => {
    const onVote = vi.fn();
    const ballotOf = vi.fn(async () => ({ active: true, mine: 0 }) as never);
    render(<InviteRewards wallet={W} invite={base} onClose={() => undefined} onVote={onVote} ballotOf={ballotOf} />);
    expect(screen.getByText('Support GoodCash by voting').closest('ol')).not.toBeNull();
    expect(screen.getByText('Optional')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Vote' }));
    expect(onVote).toHaveBeenCalledTimes(1);
  });
  it.each([[{ active: true, mine: 5 }, true], [{ active: false, mine: 0 }, false]])('no Vote button once voted or when voting is closed', async (b, thanks) => {
    render(<InviteRewards wallet={W} invite={base} onClose={() => undefined} onVote={vi.fn()} ballotOf={vi.fn(async () => b as never)} />);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Vote' })).toBeNull());
    expect(!!screen.queryByText('Thank you')).toBe(thanks);
  });
});
