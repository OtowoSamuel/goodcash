import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WrappedHomeCard, WrappedStory } from './Wrapped';
import type { WrappedYear } from '../lib/wrapped';

const y: WrappedYear = {
  year: 2026, cashOuts: 12, months: [0, 0, 0, 0, 0, 0, 0, 0, 2, 3, 4, 3], first: { at: 1789380000, naira: 2410 },
  biggest: { at: 1795000000, naira: 9120 }, totalNaira: 38560, nairaComplete: true, people: 3, names: ['ada', 'tunde'], style: 'steady', complete: true,
};

const story = (over: Partial<React.ComponentProps<typeof WrappedStory>> = {}) =>
  render(<div className="gc"><WrappedStory wallet="0x1111111111111111111111111111111111111111" name="brightpalm27" avatar={3} onClose={() => {}} onCashOut={() => {}} load={async () => y} {...over} /></div>);

describe('Wrapped', () => {
  it('Home card opens the story and can be hidden', () => {
    const open = vi.fn();
    const hide = vi.fn();
    render(<WrappedHomeCard onOpen={open} onHide={hide} />);
    fireEvent.click(screen.getByRole('button', { name: /your 2026 is ready/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Hide your 2026' }));
    expect(open).toHaveBeenCalled();
    expect(hide).toHaveBeenCalled();
  });

  it('asks the server once when used the way the app uses it, and stays open when Home redraws', async () => {
    const ask = vi.fn(async () => new Response(JSON.stringify(y), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', ask);
    try {
      const el = () => <div className="gc"><WrappedStory wallet="0x1111111111111111111111111111111111111111" name={null} avatar={null} onClose={() => {}} onCashOut={() => {}} /></div>;
      const { rerender } = render(el());
      await screen.findByText(/Your year with GoodCash/);
      rerender(el());
      await new Promise((r) => setTimeout(r, 50));
      expect(screen.getByText(/Your year with GoodCash/)).toBeTruthy();
      expect(ask).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('walks through the cards with Next and Previous and the arrow keys', async () => {
    story();
    await screen.findByText(/Your year with GoodCash, @brightpalm27/);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Your first cash out reached your bank on')).toBeTruthy();
    expect(screen.getByText('₦2,410')).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowRight' });
    expect(screen.getByText('times this year')).toBeTruthy();
    expect(screen.getByText('₦38,560 in total. Only you see this.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    expect(screen.getByText('Your first cash out reached your bank on')).toBeTruthy();
  });

  it('the share card shares counts by default and naira only when switched on', async () => {
    const share = vi.fn(async () => {});
    story({ share });
    await screen.findByText(/Your year with GoodCash/);
    for (let n = 0; n < 6; n++) fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowRight' });
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Share my year' }));
    await waitFor(() => expect(share).toHaveBeenCalledWith(y, { name: 'brightpalm27', avatar: 3, showNaira: false }, 'share'));
    fireEvent.click(screen.getByLabelText('Show naira amounts'));
    fireEvent.click(screen.getByRole('button', { name: 'Save picture' }));
    await waitFor(() => expect(share).toHaveBeenLastCalledWith(y, { name: 'brightpalm27', avatar: 3, showNaira: true }, 'save'));
    expect(await screen.findByText('Picture saved.')).toBeTruthy();
  });

  it('a year with no cash outs offers Cash out now', async () => {
    const cash = vi.fn();
    story({ load: async () => ({ ...y, cashOuts: 0, months: Array(12).fill(0), first: null, biggest: null, people: 0, names: [] }), onCashOut: cash });
    fireEvent.click(await screen.findByRole('button', { name: 'Cash out now' }));
    expect(cash).toHaveBeenCalled();
  });

  it('says so when the year cannot be read, and Escape closes', async () => {
    const close = vi.fn();
    story({ load: async () => null, onClose: close });
    expect(await screen.findByText("We couldn't get your year right now.")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(close).toHaveBeenCalled();
  });
});

describe('still counting', () => {
  it('says so and offers to try again', async () => {
    const load = vi.fn(async () => 'counting' as const);
    render(<WrappedStory wallet="0x9999999999999999999999999999999999999999" name={null} avatar={null} onClose={() => {}} onCashOut={() => {}} load={load} />);
    expect(await screen.findByText("We're still counting your year.")).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  });
});
