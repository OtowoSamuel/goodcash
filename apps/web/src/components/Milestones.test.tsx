import React from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MilestonesRow } from './Milestones';
import { markMilestonesSeen, newMilestones, type MilestoneCounts } from '../lib/milestones';

const mem = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k), clear: () => mem.clear() },
});

const c: MilestoneCounts = { cashOuts: 7, bestRun: 2, sends: 1, topUps: 0, reached: ['first', 'five', 'firstSend'] };

describe('Milestones', () => {
  it('old badges are not "New" the first time; a badge reached later is', () => {
    const w = '0x6666666666666666666666666666666666666666';
    expect(newMilestones(w, ['first', 'five'])).toEqual([]);
    expect(newMilestones(w, ['first', 'five', 'ten'])).toEqual(['ten']);
    markMilestonesSeen(w, ['first', 'five', 'ten']);
    expect(newMilestones(w, ['first', 'five', 'ten'])).toEqual([]);
  });

  it('the row shows the count and opens the badges with progress', async () => {
    render(<div className="gc"><MilestonesRow wallet="0x7777777777777777777777777777777777777777" load={async () => c} /></div>);
    expect(await screen.findByText('3 of 7 reached')).toBeTruthy();
    fireEvent.click(screen.getByTestId('milestones-row'));
    expect(screen.getByRole('dialog', { name: 'Your milestones' })).toBeTruthy();
    expect(screen.getAllByText('7 of 10').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Reached').length).toBe(3);
  });

  it('shows nothing when the counts cannot be read', async () => {
    const { container } = render(<div className="gc"><MilestonesRow wallet="0x8888888888888888888888888888888888888888" load={async () => null} /></div>);
    await new Promise((r) => setTimeout(r, 0));
    expect(container.querySelector('[data-testid="milestones-row"]')).toBeNull();
  });
});
