import React from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MilestonesModal, MilestonesRow } from './Milestones';
import { MILESTONES, markMilestonesSeen, newMilestones, nextMilestone, type MilestoneCounts } from '../lib/milestones';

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
    expect(await screen.findByText('3 of 7')).toBeTruthy();
    fireEvent.click(screen.getByTestId('milestones-row'));
    expect(screen.getByRole('dialog', { name: 'Your badges' })).toBeTruthy();
    // The closest one sits on top, and is not repeated among the other six
    expect(screen.getByTestId('next-badge').textContent).toBe('Next badge10 cash outs3 more to go');
    expect(screen.getAllByText('10 cash outs').length).toBe(1);
    expect(screen.getAllByRole('listitem').length).toBe(6);
    expect(screen.getByText('7 of 25')).toBeTruthy();
    expect(screen.getByText('2 of 3')).toBeTruthy();
    expect(screen.getByText('Not yet')).toBeTruthy();
    expect(screen.getAllByText('Done', { selector: '.gc-ms__state' }).length).toBe(3);
  });

  it('puts the closest badge next: the first cash out for a new person, none when all are reached', () => {
    const none: MilestoneCounts = { cashOuts: 0, bestRun: 0, sends: 0, topUps: 0, reached: [] };
    expect(nextMilestone(none)?.id).toBe('first');
    expect(nextMilestone(c)?.id).toBe('ten');
    expect(nextMilestone({ ...c, bestRun: 0, cashOuts: 30, topUps: 1, reached: ['first', 'five', 'ten', 'twentyFive', 'firstSend', 'firstTopUp'] })?.id).toBe('threeMonths');
    expect(nextMilestone({ ...none, reached: MILESTONES.map((m) => m.id) })).toBeNull();
  });

  it('with every badge reached, one sits on top and six stay below', () => {
    render(<div className="gc"><MilestonesModal counts={{ cashOuts: 30, bestRun: 4, sends: 2, topUps: 1, reached: MILESTONES.map((m) => m.id) }} fresh={[]} onClose={() => {}} /></div>);
    expect(screen.getByText('You have every badge')).toBeTruthy();
    expect(screen.getAllByRole('listitem').length).toBe(6);
  });

  it('shows nothing when the counts cannot be read', async () => {
    const { container } = render(<div className="gc"><MilestonesRow wallet="0x8888888888888888888888888888888888888888" load={async () => null} /></div>);
    await new Promise((r) => setTimeout(r, 0));
    expect(container.querySelector('[data-testid="milestones-row"]')).toBeNull();
  });
});
