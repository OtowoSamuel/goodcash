import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { RecentActivity } from './RecentActivity';

describe('Recent activity names', () => {
  it('turns a sent-to address into @name once the lookup answers', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ name: 'ogli', avatar: 3, wallet: '0xfd29a3294968658613cdf4badd0978ef86ee2e95' }), { status: 200 })));
    const item = { id: 's1', txHash: '0xabc', timestamp: Date.now(), amountInG: 500, amountOutUsdt: 0, route: 'Sent to another wallet', kind: 'send' as const, sentTo: '0xFd29A3294968658613CDf4BADD0978eF86eE2e95' };
    render(<RecentActivity history={[item]} ngnPerUsdt={1500} limit={4} onSeeAll={() => {}} />);
    expect(await screen.findByText('Sent to @ogli')).toBeInTheDocument();
  });
});
