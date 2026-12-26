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
    fireEvent.click(screen.getByRole('button', { name: /save for something/i }));
    expect(edit).toHaveBeenCalled();
  });

  it('progress follows the G$ balance, never the price', () => {
    const goal = { name: 'Rent', g: 30000 };
    const { rerender } = render(<div className="gc"><GoalCard goal={goal} balanceG={18600} ngnPerUsdt={1500} onEdit={() => {}} onCashOut={() => {}} /></div>);
    expect(screen.getByText('18,600 G$')).toBeTruthy();
    expect(screen.getByText('62% there')).toBeTruthy();
    expect(screen.getByText(`Worth ₦${Math.round(worthToday(30000, 1500)!).toLocaleString('en-NG')} today`)).toBeTruthy();
    // The price halves: the same G$, the same progress
    rerender(<div className="gc"><GoalCard goal={goal} balanceG={18600} ngnPerUsdt={750} onEdit={() => {}} onCashOut={() => {}} /></div>);
    expect(screen.getByText('62% there')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cash out' })).toBeNull();
  });

  it('offers Cash out once reached, and shows no naira while the price is unknown', () => {
    const cash = vi.fn();
    render(<div className="gc"><GoalCard goal={{ name: 'Rent', g: 30000 }} balanceG={31000} ngnPerUsdt={null} onEdit={() => {}} onCashOut={cash} /></div>);
    expect(screen.getByText('You reached it')).toBeTruthy();
    expect(screen.getByText('of 30,000 G$')).toBeTruthy();
    expect(screen.queryByText(/today$/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cash out' }));
    expect(cash).toHaveBeenCalled();
  });

  it('the editor checks the name and amount, says the price moves, and can remove the goal', () => {
    const save = vi.fn();
    const { unmount } = render(<GoalModal goal={null} ngnPerUsdt={1500} onSave={save} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start saving' }));
    expect(screen.getByText('Give your goal a name.')).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('What are you saving for?'), { target: { value: 'School fees' } });
    fireEvent.change(screen.getByLabelText('How much'), { target: { value: '15,000' } });
    expect(screen.getByText(/The G\$ price moves, so the naira can change/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Start saving' }));
    expect(save).toHaveBeenCalledWith({ name: 'School fees', g: 15000 });
    unmount();
    render(<GoalModal goal={{ name: 'Rent', g: 30000 }} ngnPerUsdt={1500} onSave={save} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove goal' }));
    expect(save).toHaveBeenLastCalledWith(null);
  });
});
