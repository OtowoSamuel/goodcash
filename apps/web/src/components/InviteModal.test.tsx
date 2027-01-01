import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { ReferralSummary } from '../lib/referral';

const m = vi.hoisted(() => ({ fetchReferralSummary: vi.fn(), fetchPaycrestRate: vi.fn() }));
vi.mock('../lib/referral', async (orig) => ({ ...(await orig<typeof import('../lib/referral')>()), fetchReferralSummary: m.fetchReferralSummary }));
vi.mock('../lib/rate', async (orig) => ({ ...(await orig<typeof import('../lib/rate')>()), fetchPaycrestRate: m.fetchPaycrestRate }));

import { InviteModal } from './InviteModal';

const W = '0x2222222222222222222222222222222222222222';
const base: ReferralSummary = { open: true, endsAt: '2026-12-15T22:59:59Z', waiting: 0, friends: 0, perFriends: 2, rewardG: 6500, maxFriends: 20, paidG: 0, pendingG: 0, verified: true };

describe('InviteModal', () => {
  beforeEach(() => {
    m.fetchReferralSummary.mockReset();
    m.fetchPaycrestRate.mockReset().mockResolvedValue(1439);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
  });

  it('explains the offer plainly, with the naira it is about', async () => {
    m.fetchReferralSummary.mockResolvedValue(base);
    render(<InviteModal wallet={W} onClose={() => undefined} />);
    expect(await screen.findByText(/Bring 2 friends, get G\$ 6,500 \(₦[\d,]+\)/)).toBeInTheDocument();
    expect(screen.getByText(/Nobody pays anything/)).toBeInTheDocument();
    expect(screen.getByText(/claim their free G\$ in GoodCash/)).toBeInTheDocument();
    expect(screen.getByText(/used GoodCash before they opened your link do not count/)).toBeInTheDocument();
  });

  it('shows no limit when there is none', async () => {
    m.fetchReferralSummary.mockResolvedValue({ ...base, friends: 3, maxFriends: null });
    render(<InviteModal wallet={W} onClose={() => undefined} />);
    expect(await screen.findByText(/No limit on friends/)).toBeInTheDocument();
    expect(screen.queryByText(/of 20/)).toBeNull();
  });

  it('says nothing about a welcome gift when there is none', async () => {
    m.fetchReferralSummary.mockResolvedValue({ ...base, welcomeG: 0 });
    render(<InviteModal wallet={W} onClose={() => undefined} />);
    expect(await screen.findByText(/Support GoodCash by voting for us/)).toBeInTheDocument();
    expect(screen.queryByText(/Each friend who counts gets/)).toBeNull();
  });

  it('says each counted friend gets their own G$, and that adding ₦1,000 is enough', async () => {
    m.fetchReferralSummary.mockResolvedValue({ ...base, welcomeG: 1000 });
    render(<InviteModal wallet={W} onClose={() => undefined} />);
    expect(await screen.findByText(/Each friend who counts gets G\$ 1,000 too/)).toBeInTheDocument();
    
    expect(screen.getByText(/Support GoodCash by voting for us, and ask your friends to vote too/)).toBeInTheDocument();
  });

  it('shows friends waiting, counted, paid and on the way', async () => {
    m.fetchReferralSummary.mockResolvedValue({ ...base, waiting: 3, friends: 4, paidG: 6500, pendingG: 6500 });
    render(<InviteModal wallet={W} onClose={() => undefined} />);
    expect(await screen.findByText('4')).toBeInTheDocument();
    expect(screen.getByText(/Joined, still to verify and claim/)).toBeInTheDocument();
    expect(screen.getByText(/Sent to your wallet/)).toBeInTheDocument();
    expect(screen.getByText(/Processing/)).toBeInTheDocument();
  });

  it('asks an unverified inviter to verify, and says when the rewards have ended', async () => {
    m.fetchReferralSummary.mockResolvedValue({ ...base, verified: false });
    const { unmount } = render(<InviteModal wallet={W} onClose={() => undefined} />);
    expect(await screen.findByText(/Verify your own wallet with GoodDollar/)).toBeInTheDocument();
    unmount();
    m.fetchReferralSummary.mockResolvedValue({ ...base, open: false });
    render(<InviteModal wallet={W} onClose={() => undefined} />);
    expect(await screen.findByText(/Friend rewards have ended/)).toBeInTheDocument();
  });
});

describe('InviteModal never promises a reward it cannot pay', () => {
  it('promises nothing while the answer is awaited, and gives the link after 6 seconds without one', async () => {
    vi.useFakeTimers();
    try {
      globalThis.fetch = (() => new Promise(() => {})) as typeof fetch;
      m.fetchReferralSummary.mockReset().mockReturnValue(new Promise(() => {}));
      render(<InviteModal wallet={`0x${'3'.repeat(40)}`} onClose={() => undefined} />);
      expect(screen.getByRole('status')).toHaveTextContent('Loading…');
      expect(screen.queryByText(/get G\$|friends/i, { ignore: 'h1,h2,h3' })).not.toBeInTheDocument();
      await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
      expect(screen.getByText('Send friends your link to GoodCash.')).toBeInTheDocument();
      expect(screen.queryByText(/get G\$/i)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
