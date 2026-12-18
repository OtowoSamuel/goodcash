import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { SendModal, type SendDeps } from './SendModal';
import { addressProblem, friendlySendError, groupAddress, parseAmountG, readRecent, readSendFee, saveRecent } from '../lib/send';

const ME = '0x4B21a0C93e5f27d1B8E64c0A9F1D3b2E8c5A77C0';
const TO = '0x9f3cA20B5D41e8C7A0f2b6d93E1c04b7A5e1e81A';
const G = '0x62B8B11039FcfE5aB0C56E502b1C372A3d2a9c7A';

const deps = (over: Partial<SendDeps> = {}): SendDeps => ({
  readFee: async () => ({ needCelo: 0.02, haveCelo: 0.2, enough: true }),
  send: async () => '0xabc' as `0x${string}`,
  confirm: async () => undefined,
  isVerified: async () => true,
  ...over,
});

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
});
beforeEach(() => mem.clear());

describe('send helpers', () => {
  it('checks the address: format, own wallet and the G$ token itself', () => {
    expect(addressProblem('', ME)).toBe('empty');
    expect(addressProblem('0x123', ME)).toBe('invalid');
    // wrong capitals: the built-in typo check fails, as in other wallets
    expect(addressProblem('0x9F3cA20b5d41E8c7a0f2b6D93e1C04B7a5e1e81A', ME)).toBe('invalid');
    expect(addressProblem(TO.toLowerCase(), ME)).toBeNull();
    expect(addressProblem(ME.toLowerCase(), ME)).toBe('self');
    expect(addressProblem(G, ME)).toBe('token');
    expect(addressProblem(TO, ME)).toBeNull();
  });

  it('reads typed amounts exactly, with commas and decimals', () => {
    expect(parseAmountG('5,000')).toBe(5000n * 10n ** 18n);
    expect(parseAmountG('0.5')).toBe(5n * 10n ** 17n);
    expect(parseAmountG('0')).toBeNull();
    expect(parseAmountG('abc')).toBeNull();
  });

  it('shows the whole address in groups of 4', () => {
    expect(groupAddress(TO)).toBe('0x9f3c A20B 5D41 e8C7 A0f2 b6d9 3E1c 04b7 A5e1 e81A');
  });

  it('works out the CELO fee with headroom, and says when the wallet is short', async () => {
    const client = { getBalance: async () => 10n ** 16n, getGasPrice: async () => 200n * 10n ** 9n, estimateGas: async () => 60_000n };
    const fee = (await readSendFee(ME, TO, 10n ** 18n, client))!;
    expect(fee.needCelo).toBeCloseTo(0.018, 6);
    expect(fee.enough).toBe(false);
  });

  it('keeps the last 3 different wallets, newest first', () => {
    saveRecent(ME, { to: TO, amountG: 1, at: 1 });
    saveRecent(ME, { to: '0x' + '1'.repeat(40), amountG: 2, at: 2 });
    saveRecent(ME, { to: '0x' + '2'.repeat(40), amountG: 3, at: 3 });
    saveRecent(ME, { to: TO, amountG: 4, at: 4 });
    const list = readRecent(ME);
    expect(list.map((r) => r.amountG)).toEqual([4, 3, 2]);
  });

  it('turns wallet errors into plain words', () => {
    expect(friendlySendError({ code: 4001, message: 'User rejected the request.' })).toBe('You cancelled. Nothing was sent.');
    expect(friendlySendError(new Error('insufficient funds for gas * price + value'))).toMatch(/Not enough CELO/);
    expect(friendlySendError(new Error('RPC 0xdead'))).not.toMatch(/0x|RPC/);
  });
});

describe('SendModal', () => {
  const fill = async (to = TO, amount = '5000') => {
    fireEvent.change(screen.getByLabelText('To'), { target: { value: to } });
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: amount } });
  };

  it('sends after a check that shows the whole address and who it is', async () => {
    const send = vi.fn(async () => '0xabc' as `0x${string}`);
    const onSent = vi.fn();
    render(<SendModal wallet={ME} balanceG={6250} ngnPerUsd={1500} onClose={() => undefined} onSent={onSent} deps={deps({ send })} />);
    await fill();
    const review = screen.getByRole('button', { name: 'Review' });
    await waitFor(() => expect(review).toBeEnabled());
    fireEvent.click(review);
    expect(screen.getByTestId('send-to')).toHaveTextContent('0x9f3c A20B 5D41');
    expect(await screen.findByText(/Verified with GoodDollar/)).toBeInTheDocument();
    expect(screen.getByText(/First send to this wallet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send 5,000 G$' }));
    expect(await screen.findByText('5,000 G$ sent')).toBeInTheDocument();
    expect(send).toHaveBeenCalledWith(ME, TO, 5000n * 10n ** 18n);
    expect(onSent).toHaveBeenCalled();
    expect(readRecent(ME)[0].to).toBe(TO);
  });

  it('blocks a bad address, your own wallet and more than you have', async () => {
    render(<SendModal wallet={ME} balanceG={100} ngnPerUsd={null} onClose={() => undefined} deps={deps()} />);
    await fill('0x12', '50');
    expect(screen.getByText(/This address isn't right/)).toBeInTheDocument();
    await fill(ME, '50');
    expect(screen.getByText('This is your own wallet.')).toBeInTheDocument();
    await fill(TO, '500');
    expect(screen.getByText("That's more G$ than you have.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();
  });

  it('with no CELO, offers to add CELO instead of Review', async () => {
    const onAddCelo = vi.fn();
    render(<SendModal wallet={ME} balanceG={6250} ngnPerUsd={null} onClose={() => undefined} onAddCelo={onAddCelo} deps={deps({ readFee: async () => ({ needCelo: 0.02, haveCelo: 0, enough: false }) })} />);
    await fill();
    expect(await screen.findByText(/You need a little CELO for the network fee/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add CELO with naira' }));
    expect(onAddCelo).toHaveBeenCalled();
  });

  it('a cancel in the wallet sends nothing and stays on the check screen', async () => {
    render(<SendModal wallet={ME} balanceG={6250} ngnPerUsd={null} onClose={() => undefined} deps={deps({ send: async () => { throw Object.assign(new Error('User rejected the request'), { code: 4001 }); } })} />);
    await fill();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Review' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send 5,000 G$' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('You cancelled. Nothing was sent.');
    expect(screen.getByRole('button', { name: 'Send 5,000 G$' })).toBeEnabled();
  });

  it('shows recent wallets and fills one with a tap', () => {
    saveRecent(ME, { to: TO, amountG: 1200, at: Date.UTC(2026, 11, 12) });
    render(<SendModal wallet={ME} balanceG={6250} ngnPerUsd={null} onClose={() => undefined} deps={deps()} />);
    fireEvent.click(screen.getByRole('button', { name: /0x9f3c…e81A/ }));
    expect(screen.getByLabelText('To')).toHaveValue(TO);
  });
});

describe('Sends in History', () => {
  it('shows a send as "Sent" with the amount and the wallet, never as a cash out', async () => {
    const { getHistoryTitle, historyPill, getSavedHistoryStatus, hiddenHistoryTitle, getHistoryNaira } = await import('./HistoryCard');
    const item = { id: 'send-1', txHash: '0xabc', timestamp: 1, amountInG: 5000, amountOutUsdt: 0, route: 'Sent to another wallet', kind: 'send' as const, sentTo: TO };
    expect(getHistoryTitle(item)).toBe('5,000 G$ → 0x9f3c…e81A');
    expect(historyPill(item, getSavedHistoryStatus(item))).toBe('Sent');
    expect(hiddenHistoryTitle(item)).toMatch(/^Sent · /);
    expect(getHistoryNaira(item, 1500)).toBeNull();
  });
});

describe('free network fee for a verified sender with no CELO (board send-free-fee)', () => {
  const fill = async (to = TO, amount = '5000') => {
    fireEvent.change(screen.getByLabelText('To'), { target: { value: to } });
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: amount } });
  };
  it('shows Free, gets the fee first, then sends', async () => {
    let celo = 0;
    const order: string[] = [];
    const askFee = vi.fn(async () => { order.push('fee'); celo = 0.09; return 'sent'; });
    const send = vi.fn(async () => { order.push('send'); return '0xabc' as `0x${string}`; });
    render(<SendModal wallet={ME} balanceG={6250} ngnPerUsd={null} onClose={() => undefined} onAddCelo={() => undefined} deps={deps({ askFee, send, readFee: async () => ({ needCelo: 0.065, haveCelo: celo, enough: celo >= 0.065 }) })} />);
    await fill();
    expect(await screen.findByText('Free')).toBeInTheDocument();
    expect(screen.queryByText(/You need a little CELO/)).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Review' }));
    expect(await screen.findByText('Free, paid by GoodCash')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Send / }));
    await waitFor(() => expect(send).toHaveBeenCalled());
    expect(order).toEqual(['fee', 'send']);
  });

  it('when GoodCash cannot give the fee, goes back to Add CELO with naira and sends nothing', async () => {
    const send = vi.fn(async () => '0xabc' as `0x${string}`);
    render(<SendModal wallet={ME} balanceG={6250} ngnPerUsd={null} onClose={() => undefined} onAddCelo={() => undefined} deps={deps({ askFee: async () => 'limit', send, readFee: async () => ({ needCelo: 0.065, haveCelo: 0, enough: false }) })} />);
    await fill();
    expect(await screen.findByText('Free')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Review' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Send / }));
    expect(await screen.findByText(/We couldn't cover the network fee this time/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add CELO with naira' })).toBeInTheDocument();
    expect(send).not.toHaveBeenCalled();
  });

  it('a sender who is not verified sees today\'s Add CELO', async () => {
    render(<SendModal wallet={ME} balanceG={6250} ngnPerUsd={null} onClose={() => undefined} onAddCelo={() => undefined} deps={deps({ askFee: async () => 'sent', isVerified: async () => false, readFee: async () => ({ needCelo: 0.065, haveCelo: 0, enough: false }) })} />);
    await fill();
    expect(await screen.findByText(/You need a little CELO for the network fee/)).toBeInTheDocument();
    expect(screen.queryByText('Free')).toBeNull();
  });
});
