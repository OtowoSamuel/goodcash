import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { SendModal, type SendDeps } from './SendModal';
import { PayPage } from './PayPage';
import { readRecent, saveRecent } from '../lib/send';
import { askLink, cleanAskAmount, cleanNote, nameFromInput, nearName, parseAskPath, type FoundProfile } from '../lib/profile';

const ME = '0x4B21a0C93e5f27d1B8E64c0A9F1D3b2E8c5A77C0';
const TUNDE: FoundProfile = { name: 'tunde', avatar: 3, wallet: '0x8f3a5c21d0e4b7a9c6f1e2d3b4a5968778695a1c' };

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
});
beforeEach(() => mem.clear());

const deps = (over: Partial<SendDeps> = {}): SendDeps => ({
  readFee: async () => ({ needCelo: 0.02, haveCelo: 0.2, enough: true }),
  send: vi.fn(async () => '0xabc' as `0x${string}`),
  confirm: async () => undefined,
  isVerified: async () => true,
  find: vi.fn(async (by) => ('name' in by && by.name === 'tunde' ? TUNDE : 'none')),
  ...over,
});

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('send to @name', () => {
  it('finds @tunde, shows who it is, and sends to the wallet the name points to', async () => {
    const d = deps();
    const onSent = vi.fn();
    render(<SendModal wallet={ME} balanceG={10_000} ngnPerUsd={null} onClose={() => undefined} onSent={onSent} deps={d} />);
    type('To', '@Tunde');
    type('Amount', '500');
    const match = await screen.findByTestId('send-match');
    expect(match).toHaveTextContent('@tunde');
    expect(match).toHaveTextContent('Verified');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Review' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    expect(screen.getByText('@tunde')).toBeInTheDocument();
    expect(screen.getByTestId('send-to')).toHaveAttribute('aria-label', `Wallet ${TUNDE.wallet}`);
    expect(screen.getByRole('note')).toHaveTextContent('First send to @tunde. Check the picture and name.');
    fireEvent.click(screen.getByRole('button', { name: 'Send 500 G$' }));
    await screen.findByText('500 G$ sent');
    expect(d.send).toHaveBeenCalledWith(ME, TUNDE.wallet, 500n * 10n ** 18n);
    expect(screen.getByText(/To @tunde\./)).toBeInTheDocument();
    expect(readRecent(ME)[0]).toMatchObject({ to: TUNDE.wallet, name: 'tunde', avatar: 3 });
  });

  it('a name nobody has says so and cannot be reviewed', async () => {
    render(<SendModal wallet={ME} balanceG={10_000} ngnPerUsd={null} onClose={() => undefined} deps={deps()} />);
    type('To', '@nobody9');
    type('Amount', '5');
    expect(await screen.findByText('No one has the name @nobody9. Check the spelling.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();
  });

  it('your own name says "This is you"', async () => {
    const d = deps({ find: async () => ({ ...TUNDE, wallet: ME.toLowerCase() }) });
    render(<SendModal wallet={ME} balanceG={10_000} ngnPerUsd={null} onClose={() => undefined} deps={d} />);
    type('To', '@tunde');
    type('Amount', '5');
    expect(await screen.findByText('This is you.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();
  });

  it('a name one letter off from someone you paid asks "Did you mean"', async () => {
    saveRecent(ME, { to: TUNDE.wallet, amountG: 5, at: 1, name: 'tunde', avatar: 3 });
    render(<SendModal wallet={ME} balanceG={10_000} ngnPerUsd={null} onClose={() => undefined} deps={deps({ find: async () => 'none' })} />);
    type('To', '@tunde1');
    fireEvent.click(await screen.findByRole('button', { name: 'Did you mean @tunde?' }));
    expect(screen.getByLabelText('To')).toHaveValue('@tunde');
  });

  it('a lookup that fails blocks the send and says to try again', async () => {
    render(<SendModal wallet={ME} balanceG={10_000} ngnPerUsd={null} onClose={() => undefined} deps={deps({ find: async () => null })} />);
    type('To', '@tunde');
    type('Amount', '5');
    expect(await screen.findByText(/Couldn't look up that name/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();
  });

  it('the wallet is fixed when Review is tapped, even if the name moves later', async () => {
    let wallet = TUNDE.wallet;
    const d = deps({ find: async () => ({ ...TUNDE, wallet }) });
    render(<SendModal wallet={ME} balanceG={10_000} ngnPerUsd={null} onClose={() => undefined} deps={d} />);
    type('To', '@tunde');
    type('Amount', '5');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Review' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    wallet = '0x' + '7'.repeat(40);
    fireEvent.click(screen.getByRole('button', { name: 'Send 5 G$' }));
    await screen.findByText('5 G$ sent');
    expect(d.send).toHaveBeenCalledWith(ME, TUNDE.wallet, 5n * 10n ** 18n);
  });
});

describe('ask for money', () => {
  it('makes a goodcash.xyz/@name link with the amount and note, and copies it', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<SendModal wallet={ME} balanceG={0} ngnPerUsd={null} onClose={() => undefined} deps={deps()} me={{ name: 'brightpalm27', avatar: 0 }} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Ask for money' }));
    type('Amount (optional)', '5000');
    type("What's it for? (optional)", 'Rice for Saturday');
    expect(screen.getByText('goodcash.xyz/@brightpalm27/5000')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    await screen.findByText('Link copied.');
    // a link in the note is left out, and it says so
    type("What's it for? (optional)", 'pay at evil.com');
    expect(screen.getByText("Links can't go in the note, so it's left out.")).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith('https://goodcash.xyz/@brightpalm27/5000?note=Rice%20for%20Saturday');
  });
});

describe('link safety', () => {
  it('notes are short plain text; anything like a link is dropped', () => {
    expect(cleanNote('  Rice   for Saturday ')).toBe('Rice for Saturday');
    expect(cleanNote('Pay at https://evil.example')).toBe('');
    expect(cleanNote('visit goodcash-help.com now')).toBe('');
    expect(cleanNote('t.me/scam')).toBe('');
    expect(cleanNote('a‮b\u0000c')).toBe('abc');
    expect(cleanNote('x'.repeat(100))).toHaveLength(40);
  });

  it('amounts in links must be plain numbers', () => {
    expect(cleanAskAmount('5000')).toBe(5000);
    expect(cleanAskAmount('12.5')).toBe(12.5);
    expect(cleanAskAmount('0')).toBeNull();
    expect(cleanAskAmount('1e9')).toBeNull();
    expect(cleanAskAmount('9999999999')).toBeNull();
    expect(cleanAskAmount('1.234')).toBeNull();
  });

  it('reads /@name links and ignores anything else', () => {
    expect(parseAskPath('/@Tunde/500', '?note=Rice')).toEqual({ name: 'tunde', amount: 500, note: 'Rice' });
    expect(parseAskPath('/@tunde', '')).toEqual({ name: 'tunde', amount: null, note: '' });
    expect(parseAskPath('/@tunde/abc', '')).toBeNull();
    expect(parseAskPath('/@a', '')).toBeNull();
    expect(parseAskPath('/stats', '')).toBeNull();
    expect(askLink('tunde', null, '')).toBe('https://goodcash.xyz/@tunde');
  });

  it('names vs addresses, and look-alikes', () => {
    expect(nameFromInput(' @Tunde ')).toBe('tunde');
    expect(nameFromInput('0xabc')).toBeNull();
    expect(nearName('tunde1', ['tunde', 'ada'])).toBe('tunde');
    expect(nearName('tnde', ['tunde'])).toBe('tunde');
    expect(nearName('bisi', ['tunde'])).toBeNull();
  });
});

describe('pay page', () => {
  it('shows who asks, the amount and the note as plain text, and Pay with G$ opens the app filled in', async () => {
    render(<PayPage ask={{ name: 'tunde', amount: 5000, note: '<b>Rice</b>' }} find={async () => TUNDE} isVerified={async () => true} readRate={async () => 1486} />);
    expect(await screen.findByRole('heading', { name: '@tunde' })).toBeInTheDocument();
    expect(screen.getByText('5,000 G$')).toBeInTheDocument();
    expect(screen.getByText('“<b>Rice</b>”')).toBeInTheDocument();
    expect(document.querySelector('.gc-paypage b')).toBeNull();
    expect(screen.getByRole('link', { name: 'Pay with G$' })).toHaveAttribute('href', '/?pay=tunde&amount=5000');
    expect(await screen.findByText(/Verified with GoodDollar/)).toBeInTheDocument();
    expect(screen.queryByText(/naira/i)).toBeNull();
  });

  it('a name nobody has says so', async () => {
    render(<PayPage ask={{ name: 'nobody9', amount: null, note: '' }} find={async () => 'none'} isVerified={async () => false} readRate={async () => 1486} />);
    expect(await screen.findByRole('heading', { name: 'No one has the name @nobody9' })).toBeInTheDocument();
  });
});
