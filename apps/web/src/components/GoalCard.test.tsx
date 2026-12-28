import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { GoalCard, GoalModal, worthToday } from './GoalCard';
import { goalAmount, goalPercent, readGoal, saveGoal } from '../lib/goal';

// An in-memory stand-in for the browser's storage, as the other tests use
const mem = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k), clear: () => mem.clear() },
});

const W = '0x3333333333333333333333333333333333333333';

describe('Save for something', () => {
  it('reads G$ amounts and keeps the goal per wallet', () => {
    expect(goalAmount('30,000')).toBe(30000);
    expect(goalAmount('1500 G$')).toBe(1500);
    expect(goalAmount('99')).toBeNull();
    expect(goalAmount('12.5')).toBeNull();
    saveGoal(W, { name: '  Rent  ', g: 30000 });
    expect(readGoal(W)).toEqual({ name: 'Rent', g: 30000 });
    expect(readGoal('0x4444444444444444444444444444444444444444')).toBeNull();
    saveGoal(W, null);
    expect(readGoal(W)).toBeNull();
    expect(goalPercent(18600, { name: 'Rent', g: 30000 })).toBe(62);
    expect(goalPercent(40000, { name: 'Rent', g: 30000 })).toBe(100);
  });

  it('with no goal, offers to start one', () => {
    const edit = vi.fn();
    render(<div className="gc"><GoalCard goal={null} balanceG={100} ngnPerUsdt={1500} onEdit={edit} onCashOut={() => {}} /></div>);
    fireEvent.click(screen.getByRole('button', { name: /savings target/i }));
    expect(edit).toHaveBeenCalled();
  });

  it('a slim row: progress follows the G$ balance, never the price', () => {
    const goal = { name: 'Rent', g: 30000 };
    const { rerender } = render(<div className="gc"><GoalCard goal={goal} balanceG={18600} ngnPerUsdt={1500} onEdit={() => {}} /></div>);
    expect(screen.getByText('18,600 of 30,000 G$')).toBeTruthy();
    expect(screen.getByText('62%')).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('62');
    expect(screen.queryByText(/today$/)).toBeNull();
    // The price halves: the same G$, the same progress
    rerender(<div className="gc"><GoalCard goal={goal} balanceG={18600} ngnPerUsdt={750} onEdit={() => {}} /></div>);
    expect(screen.getByText('62%')).toBeTruthy();
  });

  it('once reached it says Reached, has no second Cash out, and tapping it opens the form', () => {
    const edit = vi.fn();
    render(<div className="gc"><GoalCard goal={{ name: 'Rent', g: 30000 }} balanceG={31000} ngnPerUsdt={null} onEdit={edit} /></div>);
    expect(screen.getByText('Reached')).toBeTruthy();
    expect(screen.getByText('30,000 of 30,000 G$')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cash out' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Rent: reached\. Change target/ }));
    expect(edit).toHaveBeenCalled();
  });

  it('the editor checks the name and amount, says the naira value can change, and can remove the goal', () => {
    const save = vi.fn();
    const { unmount } = render(<GoalModal goal={null} ngnPerUsdt={1500} onSave={save} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start saving' }));
    expect(screen.getByText('Add a name.')).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('For what?'), { target: { value: 'School fees' } });
    fireEvent.change(screen.getByLabelText('How much G$'), { target: { value: '15,000' } });
    expect(screen.getByText(/Its naira value can change/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Start saving' }));
    expect(save).toHaveBeenCalledWith({ name: 'School fees', g: 15000 });
    unmount();
    render(<GoalModal goal={{ name: 'Rent', g: 30000 }} ngnPerUsdt={1500} onSave={save} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(save).toHaveBeenLastCalledWith(null);
  });
});
