import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ShareCashOut, shareDate } from './ShareCashOut';

describe('Share your cash out', () => {
  it('shares with the amount by default and without it when switched off', async () => {
    const share = vi.fn(async () => 'shared' as const);
    render(<div className="gc"><ShareCashOut naira={2410} timestamp={1798300000000} share={share} /></div>);
    expect(screen.getByText('₦2,410')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Share it' }));
    await waitFor(() => expect(share).toHaveBeenCalledWith(2410, 1798300000000, 'share'));
    fireEvent.click(screen.getByLabelText('Show the amount'));
    expect(screen.getByText('with GoodCash')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save picture' }));
    await waitFor(() => expect(share).toHaveBeenLastCalledWith(null, 1798300000000, 'save'));
  });

  it('says when the picture was saved, and when it failed', async () => {
    const share = vi.fn().mockResolvedValueOnce('saved').mockRejectedValueOnce(new Error('x'));
    render(<div className="gc"><ShareCashOut naira={null} timestamp={0} share={share} /></div>);
    expect(screen.queryByLabelText('Show the amount')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save picture' }));
    expect(await screen.findByText('Picture saved.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Share it' }));
    expect(await screen.findByText("Couldn't make the picture. Try again.")).toBeTruthy();
  });

  it('a cancelled share says nothing', async () => {
    const share = vi.fn(async () => { throw Object.assign(new Error('no'), { name: 'AbortError' }); });
    render(<div className="gc"><ShareCashOut naira={100} timestamp={0} share={share} /></div>);
    fireEvent.click(screen.getByRole('button', { name: 'Share it' }));
    await waitFor(() => expect(share).toHaveBeenCalled());
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('dates use short month names', () => {
    expect(shareDate(new Date(2026, 8, 14, 12).getTime())).toBe('14 Sept 2026');
  });
});
