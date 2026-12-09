import { describe, expect, it, vi } from 'vitest';
import { decide } from './telegram';
import { REMIND_TEXT, runReminders, saveReminder, stopReminder, type ChainState } from './telegramRemind';

const E18 = 10n ** 18n;
const W1 = '0x00000000000000000000000000000000000000a1';
const W2 = '0x00000000000000000000000000000000000000a2';
const MORNING = Date.UTC(2026, 11, 10, 8, 30); // 09:30 Lagos

function kv() {
  const m = new Map<string, { v: string; meta?: unknown }>();
  return {
    m,
    ns: {
      get: async (k: string) => m.get(k)?.v ?? null,
      put: async (k: string, v: string, o?: { metadata?: unknown }) => void m.set(k, { v, meta: o?.metadata }),
      delete: async (k: string) => void m.delete(k),
      list: async ({ prefix }: { prefix: string }) => ({ keys: [...m.entries()].filter(([k]) => k.startsWith(prefix)).map(([name, x]) => ({ name, metadata: x.meta })), list_complete: true }),
    } as unknown as KVNamespace,
  };
}
const free = { take: async () => true };
const dm = (text: string) => ({ update_id: 1, message: { message_id: 3, chat: { id: 77, type: 'private' as const }, from: { id: 77 }, text } });
const grp = (text: string) => ({ update_id: 1, message: { message_id: 4, chat: { id: -1, type: 'supergroup' as const }, from: { id: 77 }, text } });

describe('/remind and /stop', () => {
  it('links a wallet in private, explains how when the address is missing or wrong', async () => {
    expect(await decide(dm(`/remind ${W1.toUpperCase().replace('0X', '0x')}`), {}, free)).toEqual([{ kind: 'remind', chatId: 77, wallet: W1 }]);
    expect(await decide(dm('/remind'), {}, free)).toEqual([{ kind: 'send', chatId: 77, text: REMIND_TEXT.how }]);
    expect(await decide(dm('/remind 0x123'), {}, free)).toEqual([{ kind: 'send', chatId: 77, text: REMIND_TEXT.badWallet }]);
    expect(await decide(dm('/start remind'), {}, free)).toEqual([{ kind: 'send', chatId: 77, text: REMIND_TEXT.how }]);
    expect(await decide(dm('/stop'), {}, free)).toEqual([{ kind: 'stop', chatId: 77 }]);
  });
  it('in the group it never takes a wallet, it points to the private chat', async () => {
    expect(await decide(grp(`/remind ${W1}`), {}, free)).toEqual([{ kind: 'send', chatId: -1, text: REMIND_TEXT.groupHow, replyTo: 4 }]);
    expect(await decide(grp('/stop'), {}, free)).toEqual([]);
  });
});

describe('the morning run', () => {
  function chainOf(states: Record<string, ChainState>) {
    return async (ws: string[]) => new Map(ws.map((w) => [w, states[w] ?? { g: 0n, claimReady: false }]));
  }

  it('tells someone once when they can cash out, and nudges others to claim, one message each a day', async () => {
    const k = kv();
    await saveReminder(k.ns, 1, W1);
    await saveReminder(k.ns, 2, W2);
    const sent: Array<[number, string]> = [];
    const deps = {
      chain: chainOf({ [W1]: { g: 6000n * E18, claimReady: true }, [W2]: { g: 200n * E18, claimReady: true } }),
      send: async (c: number, t: string) => { sent.push([c, t]); return 'ok' as const; },
      now: () => MORNING,
    };
    const r = await runReminders(k.ns, deps);
    expect(r).toMatchObject({ checked: 2, cashOut: 1, nudged: 1 });
    expect(sent.find(([c]) => c === 1)?.[1]).toContain('enough to cash out');
    expect(sent.find(([c]) => c === 2)?.[1]).toBe(REMIND_TEXT.nudge);
    // Same day again: nothing
    await runReminders(k.ns, deps);
    expect(sent).toHaveLength(2);
    // Next day: "you can cash out" is never repeated; the claim nudge is
    k.m.delete('tg:remindrun:2026-12-11');
    await runReminders(k.ns, { ...deps, now: () => MORNING + 86400_000 });
    expect(sent.slice(2).map(([c]) => c).sort()).toEqual([1, 2]);
    expect(sent.slice(2).every(([, t]) => t === REMIND_TEXT.nudge)).toBe(true);
  });

  it('waits until 9am, skips people who already claimed, and drops anyone who blocked the bot', async () => {
    const k = kv();
    await saveReminder(k.ns, 1, W1);
    await saveReminder(k.ns, 2, W2);
    const send = vi.fn(async (c: number) => (c === 2 ? ('blocked' as const) : ('ok' as const)));
    expect((await runReminders(k.ns, { chain: chainOf({}), send, now: () => Date.UTC(2026, 11, 10, 6) })).checked).toBe(0);
    const r = await runReminders(k.ns, { chain: chainOf({ [W1]: { g: 0n, claimReady: false }, [W2]: { g: 0n, claimReady: true } }), send, now: () => MORNING });
    expect(r.removed).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(k.m.has('tg:remind:2')).toBe(false);
  });

  it('never says a balance or an amount', () => {
    for (const t of [REMIND_TEXT.ok, REMIND_TEXT.okReady, REMIND_TEXT.nudge, REMIND_TEXT.canCashOut(Date.UTC(2027, 0, 1))]) {
      expect(t).not.toMatch(/\d[\d,]*\s?G\$|₦\s?\d/);
    }
  });

  it('stop removes the reminder', async () => {
    const k = kv();
    await saveReminder(k.ns, 5, W1);
    await stopReminder(k.ns, 5);
    expect(k.m.has('tg:remind:5')).toBe(false);
  });
});
