import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { recoverMessageAddress } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import type { Ballot } from '../lib/vote';

vi.mock('./BankDetailsModal', () => ({
  BankDetailsModal: ({ onSave, onClose }: { onSave: (b: unknown) => void; onClose: () => void }) => (
    <><button onClick={() => { onSave({ bankName: 'GTBank', bankCode: 'GTBINGLA', accountNumber: '0123456789', accountName: 'ADA' }); onClose(); }}>Save bank</button><button onClick={onClose}>Cancel bank</button></>
  ),
}));
vi.mock('../lib/router', async () => ({ ...(await vi.importActual<object>('../lib/router')), ensureCeloChain: async () => undefined }));
import { FirstBonusFlow, FirstBonusRow } from './FirstBonus';
import { askFirstBonus, buildFirstBonusMessage, cleanX, fetchFirstBonus, reportBonusStep, type FirstBonusAnswer } from '../lib/firstBonus';

const W = '0xDeaDbeefdEAdbeefdEadbEEFdeadbeEFdEaDbeeF';
const ballot = (o: Partial<Ballot> = {}): Ballot => ({ registered: true, power: 10, allocated: 0, mine: 0, others: [], partnerActive: true, available: 10, active: true, spread: 0, projects: 0, ...o });
const mem = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) }, configurable: true });
beforeEach(() => mem.clear());

describe('FirstBonusRow', () => {
  const row = (bonus: Parameters<typeof FirstBonusRow>[0]['bonus']) => {
    const onOpen = vi.fn(), onCashOut = vi.fn();
    const r = render(<FirstBonusRow bonus={bonus} onOpen={onOpen} onCashOut={onCashOut} />);
    return { ...r, onOpen, onCashOut };
  };
  it('shows each state', () => {
    const a = row({ state: 'claiming', days: 0, need: 3 });
    expect(screen.getByText('Claim 3 days, get a bonus')).toBeInTheDocument();
    a.unmount();
    const b = row({ state: 'claiming', days: 2, need: 3 });
    expect(screen.getByText('2 of 3 days claimed')).toBeInTheDocument();
    expect(b.container.querySelectorAll('.gc-fb__days i.on')).toHaveLength(2);
    b.unmount();
    const c = row({ state: 'ready', days: 3, need: 3 });
    fireEvent.click(screen.getByText('Get it'));
    expect(c.onOpen).toHaveBeenCalled();
    c.unmount();
    const d = row({ state: 'paid', g: 4420 });
    fireEvent.click(screen.getByText('4,420 G$ added'));
    expect(d.onCashOut).toHaveBeenCalled();
    d.unmount();
    expect(row({ state: 'none' }).container).toBeEmptyDOMElement();
  });
});

describe('FirstBonusFlow', () => {
  const flow = (answer: FirstBonusAnswer | Error = { ok: true, g: 4420 }, o: { ballot?: Ballot; days?: number } = {}) => {
    const p = { ask: vi.fn(async () => { if (answer instanceof Error) throw answer; return answer; }), onVote: vi.fn(), onBank: vi.fn(), onAdded: vi.fn(), onCashOut: vi.fn(), onClose: vi.fn(), report: vi.fn() };
    const r = render(<FirstBonusFlow wallet={W} bonus={{ state: o.days === undefined ? 'ready' : 'claiming', days: o.days ?? 3, need: 3 }} voteOpen={false} ballotOf={async () => o.ballot ?? ballot()} {...p} />);
    return { ...p, ...r };
  };
  const join = () => {
    fireEvent.click(screen.getByRole('link', { name: 'Follow' }));
    fireEvent.change(screen.getByLabelText('Your X username'), { target: { value: '@ada_example' } });
    fireEvent.click(screen.getByRole('link', { name: 'WhatsApp' }));
  };
  const next = () => screen.getByRole('button', { name: 'Next: add your bank' });

  it('needs the follow, a username and one group; voting is optional and never blocks', async () => {
    const f = flow();
    expect(await screen.findByText('Support GoodCash by voting')).toBeInTheDocument();
    expect(screen.getByText('Optional')).toBeInTheDocument();
    expect(next()).toBeDisabled();
    fireEvent.click(screen.getByRole('link', { name: 'Follow' }));
    fireEvent.click(screen.getByRole('link', { name: 'Telegram' }));
    expect(next()).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Your X username'), { target: { value: 'not a name' } });
    expect(next()).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Your X username'), { target: { value: '@ada_example' } });
    expect(next()).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Vote' }));
    expect(f.onVote).toHaveBeenCalled();
  });

  it('thanks someone who already votes for GoodCash, and hides voting when it is closed', async () => {
    const a = flow(undefined, { ballot: ballot({ mine: 10 }) });
    expect(await screen.findByText('Thank you')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Vote' })).toBeNull();
    a.unmount();
    flow(undefined, { ballot: ballot({ active: false }) });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText('Support GoodCash by voting')).toBeNull();
  });

  it('lists voting as an optional step while they are still claiming', async () => {
    const f = flow(undefined, { days: 1 });
    fireEvent.click(await screen.findByRole('button', { name: 'Vote' }));
    expect(f.onVote).toHaveBeenCalled();
    expect(screen.getByText('Optional')).toBeInTheDocument();
    expect(screen.getByText('5')).toBeInTheDocument();
    f.unmount();
    flow(undefined, { days: 1, ballot: ballot({ active: false }) });
    await waitFor(() => expect(screen.queryByText('5')).toBeNull());
    expect(screen.queryByText('Support GoodCash by voting')).toBeNull();
  });

  it('asks with the bank, username and group, then says how much was added', async () => {
    const f = flow();
    join();
    fireEvent.click(next());
    fireEvent.click(screen.getByText('Save bank'));
    expect(await screen.findByText('4,420 G$ added')).toBeInTheDocument();
    expect(f.ask).toHaveBeenCalledTimes(1);
    expect(f.ask).toHaveBeenCalledWith(W, { institution: 'GTBINGLA', account: '0123456789', x: 'ada_example', group: 'whatsapp' });
    expect(f.onAdded).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cash out now' }));
    expect(f.onCashOut).toHaveBeenCalled();
  });

  it('reports each step once as it is reached, and nothing while still claiming', async () => {
    const f = flow();
    expect(f.report.mock.calls).toEqual([[W, 'open']]);
    join();
    fireEvent.click(next());
    fireEvent.click(screen.getByText('Save bank'));
    expect(await screen.findByText('4,420 G$ added')).toBeInTheDocument();
    expect(f.report.mock.calls).toEqual([[W, 'open'], [W, 'join'], [W, 'bank']]);
    f.unmount();
    expect(flow(undefined, { days: 1 }).report).not.toHaveBeenCalled();
  });

  it('a step that cannot be reported never breaks the bonus', async () => {
    const sent: string[] = [];
    reportBonusStep(W, 'join', (async (u: string, i: RequestInit) => { sent.push(`${u.replace(/^.*?(?=\/first)/, '')} ${i.body}`); throw new Error('down'); }) as unknown as typeof fetch);
    expect(() => reportBonusStep(W, 'join', (() => { throw new Error('blocked'); }) as unknown as typeof fetch)).not.toThrow();
    await new Promise((r) => setTimeout(r, 5));
    expect(sent).toEqual([`/first-bonus/step {"wallet":"${W}","step":"join"}`]);
  });

  it('remembers what was done when the phone reloads GoodCash', () => {
    const a = flow();
    join();
    a.unmount();
    flow();
    expect(next()).toBeEnabled();
  });

  it('closing the bank step goes back to Join us and asks for nothing', () => {
    const f = flow();
    join();
    fireEvent.click(next());
    fireEvent.click(screen.getByText('Cancel bank'));
    expect(next()).toBeEnabled();
    expect(f.ask).not.toHaveBeenCalled();
  });

  it('a used bank account goes back to the bank step; a full bonus ends', async () => {
    const a = flow({ ok: false, reason: 'bank_used' });
    join(); fireEvent.click(next()); fireEvent.click(screen.getByText('Save bank'));
    expect(await screen.findByRole('alert')).toHaveTextContent('already been used');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByText('Save bank')).toBeInTheDocument();
    a.unmount();
    const b = flow({ ok: false, reason: 'full' });
    fireEvent.click(next()); fireEvent.click(screen.getByText('Save bank'));
    expect(await screen.findByRole('alert')).toHaveTextContent('All bonuses are taken.');
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(b.onClose).toHaveBeenCalled();
  });

  it('a cancel in the wallet can be tried again without typing the bank again', async () => {
    const f = flow(Object.assign(new Error('User rejected the request'), { code: 4001 }));
    join(); fireEvent.click(next()); fireEvent.click(screen.getByText('Save bank'));
    expect(await screen.findByRole('alert')).toHaveTextContent('You cancelled');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(f.ask).toHaveBeenCalledTimes(2));
  });

  it('while claiming, explains the steps and asks for nothing', () => {
    flow(undefined, { days: 1 });
    expect(screen.getByText('Claim your free G$ for 3 days')).toBeInTheDocument();
    expect(screen.queryByLabelText('Your X username')).toBeNull();
  });
});

describe('asking the server', () => {
  it('signs exactly this text (pinned in services/orders/src/firstBonus.test.ts too)', () => {
    expect(buildFirstBonusMessage(W, Date.UTC(2027, 0, 5, 12, 0, 0, 500))).toBe(
      'Ask GoodCash for the first cash out bonus.\n\nChain: 42220\nWallet: 0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef\nIssued at: 2027-01-05T12:00:00Z',
    );
  });
  it('signs with the person\'s own wallet, sends the details, and reads the answer', async () => {
    const me = privateKeyToAccount(generatePrivateKey());
    const provider = { request: vi.fn(async ({ method, params }: { method: string; params?: unknown[] }) => (method === 'eth_accounts' ? [me.address] : method === 'personal_sign' ? me.signMessage({ message: { raw: params![0] as `0x${string}` } }) : null)) };
    const calls: RequestInit[] = [];
    const net = (async (_u: string, init: RequestInit) => { calls.push(init); return new Response(JSON.stringify({ ok: true, g: 4420 })); }) as unknown as typeof fetch;
    const input = { institution: 'GTBINGLA', account: '0123456789', x: 'ada_example', group: 'telegram' as const };
    expect(await askFirstBonus(me.address, input, provider, net)).toEqual({ ok: true, g: 4420 });
    const body = JSON.parse(String(calls[0].body));
    expect(body).toMatchObject({ address: me.address, ...input });
    expect(await recoverMessageAddress({ message: buildFirstBonusMessage(me.address, body.issuedAt), signature: body.signature })).toBe(me.address);
    await expect(askFirstBonus(W, input, provider, net)).rejects.toThrow('WRONG_ACCOUNT');
  });
  it('shows nothing when the answer is unclear', async () => {
    const say = (v: unknown) => (async () => new Response(JSON.stringify(v))) as unknown as typeof fetch;
    expect(await fetchFirstBonus(W, say({ state: 'claiming', days: 1, need: 3 }))).toEqual({ state: 'claiming', days: 1, need: 3 });
    expect(await fetchFirstBonus(W, say({ error: 'x' }))).toEqual({ state: 'none' });
    expect(await fetchFirstBonus(W, (async () => { throw new Error('down'); }) as unknown as typeof fetch)).toEqual({ state: 'none' });
  });
  it('reads usernames the way people type them', () => {
    expect(cleanX(' @Ada_x ')).toBe('Ada_x');
    expect(cleanX('https://x.com/ada_x?s=21')).toBe('ada_x');
    expect(cleanX('ada x')).toBeNull();
    expect(cleanX('')).toBeNull();
  });
});
