import { describe, expect, it } from 'vitest';
import { privateKeyToAccount } from 'viem/accounts';
import { recoverMessageAddress, type Hex } from 'viem';
import { AVATAR_COUNT, avatarFor, buildProfileMessage, ensureProfile, findByName, findByWallet, freeNamesLike, nameProblem, updateProfile, type ProfileDeps } from './profile';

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
  it('the first look makes an avatar and a friendly name', async () => {
    const { deps } = setup();
    const a = await ensureProfile(deps, alice.address);
    const b = await ensureProfile(deps, bob.address);
    expect(a.name).toMatch(/^[a-z]+[0-9]{2,4}$/);
    expect(a.avatar).toBe(avatarFor(alice.address.toLowerCase()));
    expect(a.name).not.toBe(b.name);
    expect(a.nextNameChangeAt).toBeNull();
    // asking again gives the same profile
    expect(await ensureProfile(deps, alice.address)).toEqual(a);
  });

  it('avatars are spread evenly over all 11', () => {
    const counts = new Array(AVATAR_COUNT).fill(0);
    for (let i = 0; i < 1100; i++) counts[avatarFor(`0x${(i * 2654435761 >>> 0).toString(16).padStart(40, '0')}`)]++;
    expect(Math.min(...counts)).toBeGreaterThan(60);
    expect(Math.max(...counts)).toBeLessThan(140);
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
    expect(await updateProfile(deps, await signed(bob, { name: 'tunde' }, now()))).toMatchObject({ ok: false, error: 'name_taken', suggestions: ['tunde1', 'tunde2', 'tunde3'] });
  });

  it('a taken name comes with free names close to it, skipping taken ones and keeping to 20 letters', async () => {
    const { deps, store } = setup();
    store.map.set('uname:otto', '0xa');
    store.map.set('uname:otto2', '0xb');
    expect(await freeNamesLike(deps, 'otto')).toEqual(['otto1', 'otto3', 'otto4']);
    expect(await freeNamesLike(deps, 'otto5')).toEqual(['otto1', 'otto3', 'otto4']);
    const long = 'abcdefghijklmnopqrst';
    for (const n of await freeNamesLike(deps, long)) expect(n).toMatch(/^[a-z0-9]{3,20}$/);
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
    // numbers that look like letters can't pose as us
    expect(nameProblem('g00dcash')).toBe('name_reserved');
    expect(nameProblem('supp0rt')).toBe('name_reserved');
    expect(nameProblem('4dm1n')).toBe('name_reserved');
  });

  it('a signature older than a day, or from a clock far ahead, is refused', async () => {
    const { deps, now } = setup();
    expect(await updateProfile(deps, await signed(alice, { avatar: 1 }, now() - 25 * 3600 * 1000))).toMatchObject({ ok: false, error: 'expired' });
    expect(await updateProfile(deps, await signed(alice, { avatar: 1 }, now() + 3600 * 1000))).toMatchObject({ ok: false, error: 'expired' });
    expect(await updateProfile(deps, await signed(alice, { avatar: 1 }, now() + 60 * 1000))).toMatchObject({ ok: true });
  });
});

describe('profile message', () => {
  it('matches the app text exactly (apps/web/src/components/Profile.test.tsx has the same string)', () => {
    expect(buildProfileMessage('0xABCdef0000000000000000000000000000000001', { name: 'tunde', avatar: 2 }, Date.UTC(2026, 11, 21, 9, 30, 15, 500))).toBe(
      'Update your GoodCash profile.\n\nName: @tunde\nAvatar: 3\nWallet: 0xabcdef0000000000000000000000000000000001\nIssued at: 2026-12-21T09:30:15Z',
    );
  });
});

describe('finding people to send to', () => {
  it('@name finds the wallet that last opened GoodCash, exact names only', async () => {
    const root = '0x3333333333333333333333333333333333333333';
    const { deps } = setup({ [alice.address.toLowerCase()]: root, [bob.address.toLowerCase()]: root });
    const p = await ensureProfile(deps, alice.address);
    expect(await findByName(deps, '@' + p.name)).toEqual({ name: p.name, avatar: p.avatar, wallet: alice.address.toLowerCase() });
    await ensureProfile(deps, bob.address); // the same person, now on their other wallet
    expect((await findByName(deps, p.name))?.wallet).toBe(bob.address.toLowerCase());
    expect(await findByName(deps, p.name.slice(0, -1))).toBeNull();
    expect(await findByName(deps, 'nobodyhere')).toBeNull();
  });

  it('@name pays the last wallet only while it still belongs to the person; otherwise their root (security audit 22 Dec 2026)', async () => {
    const root = '0x3333333333333333333333333333333333333333';
    const roots: Record<string, string | null> = { [alice.address.toLowerCase()]: root, [bob.address.toLowerCase()]: root };
    const { deps } = setup(roots);
    const p = await ensureProfile(deps, bob.address);
    expect((await findByName(deps, p.name))?.wallet).toBe(bob.address.toLowerCase());
    roots[bob.address.toLowerCase()] = null; // bob's wallet is unlinked from the person (the owner cache still says root)
    expect((await findByName(deps, p.name))?.wallet).toBe(root);
    deps.rootOf = async () => { throw new Error('identity down'); };
    expect((await findByName(deps, p.name))?.wallet).toBe(root);
  });

  it('a name only counts when both records agree, and the one who lost a same-moment race gets a fresh name', async () => {
    const { deps, store } = setup();
    await ensureProfile(deps, alice.address);
    const b = await ensureProfile(deps, bob.address);
    const a = alice.address.toLowerCase();
    // Two places wrote the same name at once: uname points to bob, but alice's record says she has it too
    const aliceRec = JSON.parse(store.map.get(`profile:${a}`)!);
    store.map.set(`profile:${a}`, JSON.stringify({ ...aliceRec, name: b.name, nameChangedAt: 1 }));
    expect((await findByName(deps, b.name))?.wallet).toBe(bob.address.toLowerCase());
    const healed = await ensureProfile(deps, alice.address);
    expect(healed.name).not.toBe(b.name);
    expect(healed.nextNameChangeAt).toBeNull();
    expect((await findByName(deps, healed.name))?.wallet).toBe(a);
    // and a name pointing at a profile that no longer holds it finds nobody
    store.map.set('uname:ghostname', a);
    expect(await findByName(deps, 'ghostname')).toBeNull();
  });

  it('a pasted wallet shows its profile if it has one, and looking never makes one', async () => {
    const { deps, store } = setup();
    expect(await findByWallet(deps, alice.address)).toBeNull();
    expect(store.map.has(`profile:${alice.address.toLowerCase()}`)).toBe(false);
    const p = await ensureProfile(deps, alice.address);
    expect(await findByWallet(deps, alice.address)).toEqual({ name: p.name, avatar: p.avatar, wallet: alice.address.toLowerCase() });
  });
});

describe('addresses nobody controls (GoodBuild found @proudsun27 on the burn address, 26 Dec 2026)', () => {
  const BURN = '0x000000000000000000000000000000000000dEaD';
  const ZERO = '0x0000000000000000000000000000000000000000';

  it('never makes a profile for the burn or zero address', async () => {
    const { deps, store } = setup();
    await expect(ensureProfile(deps, BURN)).rejects.toThrow();
    await expect(ensureProfile(deps, ZERO)).rejects.toThrow();
    expect(store.map.size).toBe(0);
  });

  it('a name already on the burn address is never returned, by name or by wallet', async () => {
    const { deps, store } = setup();
    const burn = BURN.toLowerCase();
    store.map.set('uname:proudsun27', burn);
    store.map.set(`profile:${burn}`, JSON.stringify({ name: 'proudsun27', avatar: 1, createdAt: 1, wallet: burn }));
    expect(await findByName(deps, 'proudsun27')).toBeNull();
    expect(await findByWallet(deps, BURN)).toBeNull();
  });

  it('a name whose last wallet is the burn address is never returned', async () => {
    const owner = '0x4444444444444444444444444444444444444444';
    const { deps, store } = setup();
    store.map.set('uname:oddcase', owner);
    store.map.set(`profile:${owner}`, JSON.stringify({ name: 'oddcase', avatar: 1, createdAt: 1, wallet: '0x000000000000000000000000000000000000dead' }));
    deps.rootOf = async () => owner;
    expect(await findByName(deps, 'oddcase')).toBeNull();
  });

  it('refuses a signed change for the burn address', async () => {
    const { deps, now } = setup();
    expect(await updateProfile(deps, { wallet: BURN, name: 'mine', issuedAt: now(), signature: '0x00' })).toEqual({ ok: false, error: 'bad_request' });
  });

  it('ordinary wallets still get a name', async () => {
    const { deps } = setup();
    const p = await ensureProfile(deps, alice.address);
    expect(await findByWallet(deps, alice.address)).toMatchObject({ name: p.name });
  });
});
