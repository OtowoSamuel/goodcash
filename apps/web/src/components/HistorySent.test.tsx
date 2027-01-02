import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { HistoryCard, inHistoryFilter, isCashOut, sendWorth, type SwapHistoryItem } from './HistoryCard';
import { MobileHistoryView } from './MobileHistoryView';

const send: SwapHistoryItem = { id: 's', txHash: `0x${'1'.repeat(64)}`, timestamp: 1, amountInG: 1000, amountOutUsdt: 0, route: 'send', kind: 'send', sentTo: `0x${'3'.repeat(40)}` };
const paid: SwapHistoryItem = { id: 'p', txHash: `0x${'2'.repeat(64)}`, timestamp: 1, amountInG: 6500, amountOutUsdt: 0.7, route: 'x', nairaAmount: 1050, steps: { swapped: 'completed', sentToPartner: 'completed', paidInNaira: 'completed' } };

describe('Sends in History', () => {
  it('sit under Sent, never under Paid or Processing', () => {
    expect(inHistoryFilter(send, 'paid', 'sent')).toBe(true);
    expect(inHistoryFilter(send, 'paid', 'paid')).toBe(false);
    expect(inHistoryFilter(send, 'paid', 'onItsWay')).toBe(false);
    expect(inHistoryFilter(paid, 'paid', 'paid')).toBe(true);
    expect(inHistoryFilter(paid, 'paid', 'sent')).toBe(false);
  });
  it('are not counted as cash outs', () => {
    expect([send, paid].filter(isCashOut)).toEqual([paid]);
  });
  it('show what they are worth, and nothing without a price', () => {
    expect(sendWorth(send, 1450)).toMatch(/^Worth ₦\d+ today$/);
    expect(sendWorth(send, null)).toBeNull();
    expect(sendWorth(paid, 1450)).toBeNull();
  });
  it('the Sent filter shows only sends, on laptop and phone', () => {
    const laptop = render(<HistoryCard history={[send, paid]} onCashOutClick={() => {}} language="en" ngnPerUsdt={1450} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sent' }));
    expect(screen.getByText(/1,000 G\$/)).toBeInTheDocument();
    expect(screen.queryByText(/6,500 G\$/)).toBeNull();
    laptop.unmount();
    render(<MobileHistoryView history={[send, paid]} onClose={() => {}} ngnPerUsdt={1450} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sent' }));
    expect(screen.getByText(/^1,000 G\$/)).toBeInTheDocument();
    expect(screen.queryByText(/₦1,050$/, { selector: '.gc-big' })).toBeNull();
  });
});
