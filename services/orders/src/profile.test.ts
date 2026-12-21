import { describe, expect, it } from 'vitest';
import { privateKeyToAccount } from 'viem/accounts';
import { recoverMessageAddress, type Hex } from 'viem';
import { AVATAR_COUNT, buildProfileMessage, ensureProfile, nameProblem, updateProfile, type ProfileDeps } from './profile';

function memKv() {
  const m = new Map<string, string>();
  return {
    map: m,
    kv: {
      get: async (k: string) => m.get(k) ?? null,
      put: async (k: string, v: string) => void m.set(k, v),
      delete: async (k: string) => void m.delete(k),
    } as unknown as KVNamespace,
  };
}

const alice = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const bob = privateKeyToAccount('0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a');

function setup(roots: Record<string, string | null> = {}) {
  const store = memKv();
  let t = Date.UTC(2026, 11, 21, 12);
  let r = 0.1;
  const deps: ProfileDeps = {
    kv: store.kv,
    rootOf: async (w) => roots[w.toLowerCase()] ?? null,
    verify: async (wallet, message, signature) => (await recoverMessageAddress({ message, signature: signature as Hex })).toLowerCase() === wallet.toLowerCase(),
    now: () => t,
    random: () => (r = (r * 9301 + 0.49297) % 1),
  };
  return { deps, store, tick: (ms: number) => (t += ms), now: () => t };
}

async function signed(account: typeof alice, change: { name?: string; avatar?: number }, issuedAt: number) {
  const wallet = account.address.toLowerCase();
  return { wallet, ...change, issuedAt, signature: await account.signMessage({ message: buildProfileMessage(wallet, change, issuedAt) }) };
}

describe('profiles: given automatically', () => {
  it('the first look makes an avatar and a friendly name, and the next person gets the next avatar', async () => {
    const { deps } = setup();
    const a = await ensureProfile(deps, alice.address);
    const b = await ensureProfile(deps, bob.address);
    expect(a.name).toMatch(/^[a-z]+[0-9]{2,4}$/);
    expect(a.avatar).toBe(0);
    expect(b.avatar).toBe(1);
    expect(a.name).not.toBe(b.name);
    expect(a.nextNameChangeAt).toBeNull();
    // asking again gives the same profile
    expect(await ensureProfile(deps, alice.address)).toEqual(a);
  });

  it('avatars go round all 11', async () => {
    const { deps } = setup();
    const seen = new Set<number>();
    for (let i = 0; i < AVATAR_COUNT + 1; i++) seen.add((await ensureProfile(deps, `0x${String(i + 1).padStart(40, '0')}`)).avatar);
    expect(seen.size).toBe(AVATAR_COUNT);
  });

  it('a verified person keeps one profile across their linked wallets', async () => {
    const root = '0x1111111111111111111111111111111111111111';
    const { deps } = setup({ [alice.address.toLowerCase()]: root, [bob.address.toLowerCase()]: root });
    expect(await ensureProfile(deps, bob.address)).toEqual(await ensureProfile(deps, alice.address));
  });

  it('a profile made before verifying moves to the person once they verify', async () => {
    const roots: Record<string, string | null> = {};
    const { deps, store } = setup(roots);
    const before = await ensureProfile(deps, alice.address);
    const root = '0x2222222222222222222222222222222222222222';
    roots[alice.address.toLowerCase()] = root;
    store.map.delete(`profileowner:${alice.address.toLowerCase()}`); // the 1-day cache has run out
    expect(await ensureProfile(deps, alice.address)).toEqual(before);
    expect(store.map.get(`uname:${before.name}`)).toBe(root);
  });
});

describe('profiles: changing them', () => {
  it('a signed change sets the avatar any time, and the name once a month', async () => {
    const { deps, now, tick } = setup();
    await ensureProfile(deps, alice.address);
    const r1 = await updateProfile(deps, await signed(alice, { avatar: 7, name: 'adaeze' }, now()));
    expect(r1).toMatchObject({ ok: true, profile: { name: 'adaeze', avatar: 7 } });
    tick(1000);
    const r2 = await updateProfile(deps, await signed(alice, { avatar: 3 }, now()));
    expect(r2).toMatchObject({ ok: true, profile: { avatar: 3, name: 'adaeze' } });
    tick(1000);
    const r3 = await updateProfile(deps, await signed(alice, { name: 'adaeze2' }, now()));
    expect(r3).toMatchObject({ ok: false, error: 'name_wait' });
    tick(30 * 24 * 3600 * 1000);
    expect(await updateProfile(deps, await signed(alice, { name: 'adaeze2' }, now()))).toMatchObject({ ok: true, profile: { name: 'adaeze2' } });
  });

  it('the old name is freed for others; a taken name is refused', async () => {
    const { deps, now, tick } = setup();
    await ensureProfile(deps, alice.address);
    await ensureProfile(deps, bob.address);
    await updateProfile(deps, await signed(alice, { name: 'tunde' }, now()));
    tick(1000);
    expect(await updateProfile(deps, await signed(bob, { name: 'tunde' }, now()))).toMatchObject({ ok: false, error: 'name_taken' });
  });

  it('someone else cannot change your profile, and an old signature cannot undo a newer change', async () => {
    const { deps, now, tick } = setup();
    await ensureProfile(deps, alice.address);
    const forged = { ...(await signed(bob, { avatar: 5 }, now())), wallet: alice.address.toLowerCase() };
    expect(await updateProfile(deps, forged)).toMatchObject({ ok: false, error: 'bad_signature' });
    const older = await signed(alice, { avatar: 2 }, now());
    tick(1000);
    expect(await updateProfile(deps, await signed(alice, { avatar: 9 }, now()))).toMatchObject({ ok: true });
    expect(await updateProfile(deps, older)).toMatchObject({ ok: false, error: 'expired' });
  });

  it('names must be 3 to 20 letters or numbers, not reserved, not an address', () => {
    expect(nameProblem('ab')).toBe('name_invalid');
    expect(nameProblem('has space')).toBe('name_invalid');
    expect(nameProblem('UPPER')).toBe('name_invalid');
    expect(nameProblem('0xabc123')).toBe('name_invalid');
    expect(nameProblem('goodcash')).toBe('name_reserved');
    expect(nameProblem('goodcashhelp')).toBe('name_reserved');
    expect(nameProblem('support')).toBe('name_reserved');
    expect(nameProblem('bisi2026')).toBeNull();
  });

  it('a signature older than a day is refused', async () => {
    const { deps, now } = setup();
    expect(await updateProfile(deps, await signed(alice, { avatar: 1 }, now() - 25 * 3600 * 1000))).toMatchObject({ ok: false, error: 'expired' });
  });
});

describe('profile message', () => {
  it('matches the app text exactly (apps/web/src/components/Profile.test.tsx has the same string)', () => {
    expect(buildProfileMessage('0xABCdef0000000000000000000000000000000001', { name: 'tunde', avatar: 2 }, Date.UTC(2026, 11, 21, 9, 30, 15, 500))).toBe(
      'Update your GoodCash profile.\n\nName: @tunde\nAvatar: 3\nWallet: 0xabcdef0000000000000000000000000000000001\nIssued at: 2026-12-21T09:30:15Z',
    );
  });
});
