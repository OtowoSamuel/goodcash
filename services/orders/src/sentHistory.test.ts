import { describe, it, expect } from 'vitest';
import { recordSend, listSends, G_DOLLAR, type SentDeps } from './sentHistory';

const W = '0x' + 'aa'.repeat(20);
const TO = '0x' + 'bb'.repeat(20);
const H = '0x' + '11'.repeat(32);
const TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const pad = (a: string) => '0x' + a.slice(2).padStart(64, '0');
const amt = (g: bigint) => '0x' + (g * 10n ** 18n).toString(16);

function deps(receipt: unknown, ts = '0x6760a000') {
  const m = new Map<string, string>();
  const d: SentDeps & { m: Map<string, string>; calls: number } = {
    m,
    calls: 0,
    rpc: async (method) => {
      d.calls++;
      if (method === 'eth_getTransactionReceipt') return receipt;
      if (method === 'eth_getBlockByNumber') return { timestamp: ts };
      return null;
    },
    store: {
      get: async (k) => m.get(k) ?? null,
      put: async (k, v) => void m.set(k, v),
      list: async ({ prefix }) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }),
    },
  };
  return d;
}

const good = (over: Record<string, unknown> = {}) => ({
  status: '0x1',
  from: W,
  blockNumber: '0x10',
  logs: [{ address: G_DOLLAR, topics: [TOPIC, pad(W), pad(TO)], data: amt(1500n) }],
  ...over,
});

describe('recordSend', () => {
  it('keeps a real G$ send, with the amount and recipient read from the chain', async () => {
    const d = deps(good());
    const r = await recordSend(W, H, d);
    expect(r).toEqual({ ok: true, row: { txHash: H, to: TO, amountG: '1500', at: 0x6760a000 } });
    expect(await listSends(W.toUpperCase().replace('0X', '0x'), d)).toHaveLength(1);
  });

  it('refuses a transaction sent by another wallet', async () => {
    expect(await recordSend(W, H, deps(good({ from: TO })))).toMatchObject({ ok: false, status: 422 });
  });

  it('refuses a failed transaction, and says when it is not mined yet', async () => {
    expect(await recordSend(W, H, deps(good({ status: '0x0' })))).toMatchObject({ ok: false, status: 422 });
    expect(await recordSend(W, H, deps(null))).toMatchObject({ ok: false, status: 404 });
  });

  it('refuses a transaction with no G$ transfer out of the wallet, or another token', async () => {
    expect(await recordSend(W, H, deps(good({ logs: [] })))).toMatchObject({ ok: false, status: 422 });
    const other = good({ logs: [{ address: '0x' + 'cc'.repeat(20), topics: [TOPIC, pad(W), pad(TO)], data: amt(5n) }] });
    expect(await recordSend(W, H, deps(other))).toMatchObject({ ok: false, status: 422 });
    const incoming = good({ logs: [{ address: G_DOLLAR, topics: [TOPIC, pad(TO), pad(W)], data: amt(5n) }] });
    expect(await recordSend(W, H, deps(incoming))).toMatchObject({ ok: false, status: 422 });
  });

  it('refuses bad input before reading the chain', async () => {
    const d = deps(good());
    expect(await recordSend('nope', H, d)).toMatchObject({ ok: false, status: 400 });
    expect(await recordSend(W, '0x12', d)).toMatchObject({ ok: false, status: 400 });
    expect(d.calls).toBe(0);
  });

  it('a second report of the same send reads nothing again', async () => {
    const d = deps(good());
    await recordSend(W, H, d);
    const before = d.calls;
    expect(await recordSend(W, H, d)).toMatchObject({ ok: true });
    expect(d.calls).toBe(before);
  });

  it('keeps decimals exactly', async () => {
    const d = deps(good({ logs: [{ address: G_DOLLAR, topics: [TOPIC, pad(W), pad(TO)], data: '0x' + (1234567n * 10n ** 15n).toString(16) }] }));
    expect(await recordSend(W, H, d)).toMatchObject({ ok: true, row: { amountG: '1234.567' } });
  });
});
