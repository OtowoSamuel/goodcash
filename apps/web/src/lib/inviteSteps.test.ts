import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REF_KEY } from './referral';
import { reportInviteLink, reportInviteSignIn, reportInviteStep } from './inviteSteps';

const ME = '0x' + 'a'.repeat(40);
const FRIEND = '0x' + 'b'.repeat(40);
const server = (ok: boolean) => vi.fn(async () => ({ json: async () => ({ ok }) })) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
const bodies = (f: ReturnType<typeof vi.fn>) => f.mock.calls.map((c) => JSON.parse((c[1] as RequestInit).body as string));
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('invite steps', () => {
  beforeEach(() => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('sends nothing for people who came without an invite', () => {
    const f = server(true);
    reportInviteLink('', f);
    reportInviteSignIn(FRIEND, f);
    reportInviteStep(FRIEND, 'tap', undefined, f);
    reportInviteStep(FRIEND, 'claim', 'failed', f);
    expect(f).not.toHaveBeenCalled();
  });

  it('counts an opened link and a sign in once, with the same random code', async () => {
    localStorage.setItem(REF_KEY, ME);
    const f = server(true);
    reportInviteLink(`?ref=${ME}`, f);
    await settle();
    reportInviteLink(`?ref=${ME}`, f);
    reportInviteSignIn(FRIEND, f);
    await settle();
    reportInviteSignIn(FRIEND, f);
    const [link, signIn, ...rest] = bodies(f);
    expect(rest).toEqual([]);
    expect(link).toEqual({ step: 'link', ref: ME, id: expect.stringMatching(/^[0-9a-f]{16}$/) });
    expect(signIn).toEqual({ step: 'in', wallet: FRIEND, ref: ME, id: link.id });
  });

  it('tries again later when the server did not save it (invites are off)', async () => {
    localStorage.setItem(REF_KEY, ME);
    const f = server(false);
    reportInviteSignIn(FRIEND, f);
    await settle();
    reportInviteSignIn(FRIEND, f);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('never throws, and never counts an inviter as their own friend', () => {
    localStorage.setItem(REF_KEY, ME);
    const f = vi.fn(async () => { throw new Error('offline'); }) as unknown as typeof fetch;
    reportInviteSignIn(ME, f);
    expect(f).not.toHaveBeenCalled();
    expect(() => reportInviteStep(FRIEND, 'claim', 'failed', f)).not.toThrow();
  });
});
