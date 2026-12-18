import { describe, expect, it, vi, beforeEach } from 'vitest';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
});
const reports: string[] = [];
vi.mock('./diag', () => ({ reportIssue: (_k: string, e: Error) => reports.push(e.message) }));

import { readLastKind, restoreInOrder, restoreOrder } from './walletRestore';

beforeEach(() => {
  mem.clear();
  reports.length = 0;
});

describe('Reopening a saved wallet', () => {
  it('tries the kind used last time first (GoodWallet skips the email-login download)', () => {
    const r = { magic: async () => 'm', wc: async () => 'w', okx: async () => 'o' };
    expect(restoreOrder('wc', r)[0]).toBe(r.wc);
    expect(restoreOrder('okx', r)[0]).toBe(r.okx);
    expect(restoreOrder('magic', r)[0]).toBe(r.magic);
    expect(restoreOrder(null, r).map((f) => f === r.magic)).toEqual([true, false, false]);
  });

  it('stops at the first wallet that opens, and logs how long it took', async () => {
    mem.set('goodcash_last_kind', 'wc');
    const magic = vi.fn(async () => null);
    let t = 1000;
    const acct = await restoreInOrder(() => undefined, { magic, wc: async () => { t += 850; return '0xabc'; }, okx: async () => null }, () => t);
    expect(acct).toBe('0xabc');
    expect(magic).not.toHaveBeenCalled();
    expect(reports[0]).toMatch(/^ms=850 first=wc got=/);
  });

  it('keeps going when one kind fails, and logs a miss', async () => {
    const acct = await restoreInOrder(() => undefined, { magic: async () => { throw new Error('x'); }, wc: async () => null, okx: async () => null });
    expect(acct).toBeNull();
    expect(reports[0]).toMatch(/first=none got=none$/);
  });

  it('ignores a stored kind it does not know', () => {
    mem.set('goodcash_last_kind', 'banana');
    expect(readLastKind()).toBeNull();
  });
});
