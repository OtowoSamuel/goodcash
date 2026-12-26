import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { GoalCard, GoalModal } from './GoalCard';
import { goalAmount, goalPercent, readGoal, saveGoal } from '../lib/goal';

// An in-memory stand-in for the browser's storage, as the other tests use
const mem = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k), clear: () => mem.clear() },
});

const W = '0x3333333333333333333333333333333333333333';

describe('Save for something', () => {
  it('reads amounts and keeps the goal per wallet', () => {
    expect(goalAmount('20,000')).toBe(20000);
    expect(goalAmount('₦ 1,500')).toBe(1500);
    expect(goalAmount('499')).toBeNull();
    expect(goalAmount('12.5')).toBeNull();
    saveGoal(W, { name: '  Rent  ', naira: 20000 });
    expect(readGoal(W)).toEqual({ name: 'Rent', naira: 20000 });
    expect(readGoal('0x4444444444444444444444444444444444444444')).toBeNull();
    saveGoal(W, null);
    expect(readGoal(W)).toBeNull();
    expect(goalPercent(12400, { name: 'Rent', naira: 20000 })).toBe(62);
    expect(goalPercent(30000, { name: 'Rent', naira: 20000 })).toBe(100);
  });

  it('with no goal, offers to start one', () => {
    const edit = vi.fn();
    render(<div className="gc"><GoalCard goal={null} haveNaira={100} onEdit={edit} onCashOut={() => {}} /></div>);
    fireEvent.click(screen.getByRole('button', { name: /save for something/i }));
    expect(edit).toHaveBeenCalled();
  });

  it('shows progress, and Cash out once it is reached', () => {
    const cash = vi.fn();
    const { rerender } = render(<div className="gc"><GoalCard goal={{ name: 'Rent', naira: 20000 }} haveNaira={12400} onEdit={() => {}} onCashOut={cash} /></div>);
    expect(screen.getByText('₦12,400')).toBeTruthy();
    expect(screen.getByText('62% there')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cash out' })).toBeNull();
    rerender(<div className="gc"><GoalCard goal={{ name: 'Rent', naira: 20000 }} haveNaira={25000} onEdit={() => {}} onCashOut={cash} /></div>);
    expect(screen.getByText('You reached it')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cash out' }));
    expect(cash).toHaveBeenCalled();
  });

  it('the editor checks the name and amount, and can remove the goal', () => {
    const save = vi.fn();
    const { unmount } = render(<GoalModal goal={null} onSave={save} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start saving' }));
    expect(screen.getByText('Give your goal a name.')).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('What are you saving for?'), { target: { value: 'School fees' } });
    fireEvent.change(screen.getByLabelText('How much'), { target: { value: '15,000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start saving' }));
    expect(save).toHaveBeenCalledWith({ name: 'School fees', naira: 15000 });
    unmount();
    render(<GoalModal goal={{ name: 'Rent', naira: 20000 }} onSave={save} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove goal' }));
    expect(save).toHaveBeenLastCalledWith(null);
  });
});
