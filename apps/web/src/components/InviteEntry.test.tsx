import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { HomeLinks } from './HomeLinks';
import { InviteModal } from './InviteModal';

// What the server knows is kept for each wallet, so every test uses its own
let n = 0;
const wallet = () => `0x${String(++n).padStart(40, '7')}`;
const open = { state: 'open', rewardG: 2000, need: 3, earnedG: 0, done: 0, waiting: 0, verified: true, friends: [] };
const answer = (body: unknown, ok = true) => vi.stubGlobal('fetch', vi.fn(async (url: string) => (String(url).includes('/invite/me') ? { ok, json: async () => body } : { ok: false, json: async () => ({}) })));
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
afterEach(() => vi.unstubAllGlobals());

describe('the way in to Invite friends', () => {
  it('says what 2 friends bring while rewards are open, on the laptop card and the phone row', async () => {
    answer(open);
    const w = wallet();
    render(<HomeLinks language="en" wallet={w} part="deskInvite" />);
    expect(await screen.findByRole('button', { name: 'Invite friends. Bring 2 friends. Get 4,000 G$.' })).toBeInTheDocument();
    render(<HomeLinks language="en" wallet={w} part="phoneInvite" />);
    fireEvent.click(screen.getByTestId('invite-row'));
    expect(screen.getByRole('dialog')).toHaveTextContent('Send on WhatsApp'); // at once, with no other screen first
    await settle();
  });

  it.each([['off', { ...open, state: 'off' }, true], ['run out', { ...open, state: 'over' }, true], ['not answering', {}, false]])('looks as it does today when rewards are %s', async (_, body, ok) => {
    answer(body, ok);
    const w = wallet();
    const { container } = render(<HomeLinks language="en" wallet={w} part="phoneInvite" />);
    await settle();
    expect(container).toBeEmptyDOMElement();
    render(<HomeLinks language="en" wallet={w} part="deskInvite" />);
    await settle();
    expect(screen.getByRole('button', { name: 'Invite friends. Share your link with people you know' })).toHaveTextContent('Invite friends');
  });

  it('waits for the answer, so the old screen never shows first', async () => {
    let reply: (v: unknown) => void = () => undefined;
    vi.stubGlobal('fetch', vi.fn(() => new Promise((r) => { reply = r; })));
    render(<InviteModal wallet={wallet()} onClose={() => undefined} />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading…');
    expect(screen.queryByText('Your link')).toBeNull();
    await act(async () => reply({ ok: true, json: async () => open }));
    expect(await screen.findByText('Send on WhatsApp')).toBeInTheDocument();
  });

  it('still gives the link when the server does not answer', async () => {
    answer({}, false);
    render(<InviteModal wallet={wallet()} onClose={() => undefined} />);
    expect(await screen.findByText('Your link')).toBeInTheDocument();
  });
});
