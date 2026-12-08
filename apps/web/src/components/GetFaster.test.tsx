import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { GetFasterModal } from './GetFaster';

const C = { id: 'goodbuild-streak', partner: 'GoodBuild', handle: '@goodbuildit', logo: '/partners/goodbuild.png', title: 'GoodBuild 28-Day Streak', what: 'Build and publish one small app or game each day, in one tap.', reward: '₦250 to ₦500 in G$ a day', note: '28-day streak. GoodDollar-verified people only.', url: 'https://goodbuildit.xyz/home/daily' };
const W = '0xEDb1b4d54a2DcAf42EAb09ABFdDB0C88a0852325';

afterEach(() => vi.unstubAllGlobals());

describe('Get G$ faster', () => {
  it('shows how far to go and the partner campaign (no repeat of the daily claim), and counts a tap on Open', () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    render(<GetFasterModal balanceG={1850} minimumG={6000} campaigns={[C]} wallet={W} onClose={() => {}} />);
    expect(screen.getByText('4,150 G$ more and you can cash out')).toBeInTheDocument();
    expect(screen.getByText('You have 1,850 G$ of the 6,000 G$ needed')).toBeInTheDocument();
    // The daily free G$ is on Home already, so the pop-up does not repeat it
    expect(screen.queryByText('Claim free G$ every day')).not.toBeInTheDocument();
    expect(screen.getByText('GoodBuild 28-Day Streak')).toBeInTheDocument();
    const open = screen.getByRole('link', { name: /open goodbuild/i });
    expect(open).toHaveAttribute('href', 'https://goodbuildit.xyz/home/daily');
    expect(open).toHaveAttribute('rel', 'noopener noreferrer');
    fireEvent.click(open);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/campaigns\/tap$/);
    expect(JSON.parse(String(init.body))).toEqual({ id: 'goodbuild-streak', wallet: W });
    expect(screen.getByText(/You can always cash out without them/)).toBeInTheDocument();
  });

  it('also shows to people who already have enough, without a countdown', () => {
    render(<GetFasterModal balanceG={6959} minimumG={5060} standing="ready" campaigns={[C]} wallet={W} onClose={() => {}} />);
    expect(screen.getByText('You have enough to cash out')).toBeInTheDocument();
    expect(screen.queryByText(/more and you can cash out/)).not.toBeInTheDocument();
    expect(screen.getByText('GoodBuild 28-Day Streak')).toBeInTheDocument();
  });

  it('shows no numbers until the real balance is known', () => {
    render(<GetFasterModal balanceG={0} minimumG={5060} standing="unknown" campaigns={[C]} wallet={W} onClose={() => {}} />);
    expect(screen.queryByText(/more and you can cash out/)).not.toBeInTheDocument();
    expect(screen.queryByText(/You have enough/)).not.toBeInTheDocument();
  });
});
