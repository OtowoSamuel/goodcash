import { describe, it, expect, vi } from 'vitest';

const store: Record<string, string> = {};
vi.stubGlobal('localStorage', { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } });
import { rememberSentName, sentName, shortWallet } from './sentNames';
import { getHistoryTitle } from '../components/HistoryCard';

const W = '0xfd00000000000000000000000000000000002e95';

describe('names of wallets G$ was sent to', () => {
  it('shows the short address until a name is known, then @name', () => {
    const item = { id: 's', txHash: '0x1', timestamp: 0, amountInG: 500, amountOutUsdt: 0, route: 'Sent to another wallet', kind: 'send' as const, sentTo: '0x030000000000000000000000000000000000c20c' };
    expect(getHistoryTitle(item)).toMatch(/500 G\$ → 0x0300…/);
    rememberSentName(W, 'tunde');
    expect(sentName(W.toUpperCase().replace('0X', '0x'))).toBe('tunde');
    expect(getHistoryTitle({ ...item, sentTo: W })).toBe('500 G$ → @tunde');
    expect(shortWallet(W)).toBe('0xfd…2e95');
  });
});
