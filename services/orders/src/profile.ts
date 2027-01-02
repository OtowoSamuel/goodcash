/**
 * Profiles: an avatar and an @name for everyone (board "Your avatar and @name", 21 Dec 2026).
 *
 * - Given automatically the first time a wallet asks: the next of 11 avatars in turn, and a friendly name like
 *   "brightpalm27". Nobody has to set anything up.
 * - The profile belongs to the PERSON: it is stored under their GoodDollar identity root, so it follows them to every
 *   wallet they link (as GoodDrops does). A wallet that is not verified keeps its own profile, and that profile moves to
 *   the root once the person verifies.
 * - Changing it needs a signature from the wallet (a plain message, no cost). Avatars change any time; names once every
 *   30 days after the first change, so nobody can grab a name and then drop it to confuse people.
 *
 * KV: profile:<owner> -> Profile, uname:<name> -> owner, profileowner:<wallet> -> owner (1 day cache of the root lookup).
 *
 * A name only counts when BOTH records agree (uname:<name> -> owner AND profile:<owner>.name === name). KV has no locks,
 * so two people claiming one name at the same moment in different places could both write; the record that lost is
 * given a fresh name the next time its profile is read, and a lookup never returns a profile that doesn't hold the name.
 * This matters because sending to @name pays the wallet the lookup returns.
 */
import { createPublicClient, http, type Hex } from 'viem';
import { celo } from 'viem/chains';
import { markNewPerson } from './stepEmail';

export const AVATAR_COUNT = 11;
export const NAME_CHANGE_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;
const SIG_WINDOW = DAY; // phones are often minutes or hours behind; a replay only re-sets the same values
const SIG_AHEAD = 10 * 60 * 1000; // a clock far ahead would block every later save until it caught up
const WALLET = /^0x[0-9a-fA-F]{40}$/;
export const NAME_RULE = /^[a-z0-9]{3,20}$/;

/**
 * Addresses nobody controls never get an @name, and a lookup never returns one for them: G$ sent there is gone for good.
 * GoodBuild found @proudsun27 on the burn address (26 Dec 2026), made when something asked for that address's profile.
 */
const NO_PROFILE = new Set(['0x0000000000000000000000000000000000000000', '0x000000000000000000000000000000000000dead']);
export function canHaveProfile(wallet: string): boolean {
  return WALLET.test(wallet) && !NO_PROFILE.has(wallet.toLowerCase());
}

const RESERVED = new Set([
  'goodcash', 'gooddollar', 'goodwallet', 'goodid', 'support', 'help', 'admin', 'team', 'official', 'celo', 'system',
  'security', 'staff', 'mod', 'moderator', 'root', 'null', 'undefined', 'paycrest', 'relay', 'gooddrops', 'goodbuild',
  'goodbuildit', 'actionorder', 'delulu', 'jara', 'learnit', 'gamearena', 'refund', 'payout', 'wallet', 'bank',
]);

// Short, friendly, safe words (no brands, nothing that reads badly together)
const FIRST = ['bright', 'kind', 'calm', 'sunny', 'brave', 'happy', 'swift', 'cool', 'gentle', 'bold', 'lucky', 'merry', 'quiet', 'royal', 'golden', 'clever', 'jolly', 'proud', 'smart', 'fresh'];
const SECOND = ['palm', 'mango', 'river', 'star', 'lion', 'cedar', 'eagle', 'baobab', 'ocean', 'falcon', 'kola', 'sun', 'moon', 'hill', 'breeze', 'pepper', 'cocoa', 'leaf', 'wave', 'drum'];

export interface Profile {
  name: string;
  avatar: number;
  createdAt: number;
  /** When the person last changed their name themselves (the automatic name doesn't count) */
  nameChangedAt?: number;
  /** The newest signed change, so an old signature can't undo a newer one */
  lastIssuedAt?: number;
  /** The wallet that last opened GoodCash with this profile: where G$ sent to @name goes. Always one of the person's
   *  own wallets (a wallet only reaches this profile through their GoodDollar identity, or it is the owner itself). */
  wallet?: string;
}

export interface ProfileDeps {
  kv: KVNamespace;
  /** The person's GoodDollar identity root, or null when the wallet isn't verified */
  rootOf: (wallet: string) => Promise<string | null>;
  /** True when `signature` is the wallet's signature of `message` (plain wallets and smart wallets) */
  verify: (wallet: string, message: string, signature: string) => Promise<boolean>;
  now: () => number;
  random: () => number;
}

export function liveProfileDeps(env: { ORDER_STORE: KVNamespace; CELO_RPC_URL?: string }, rootOf: (wallet: string) => Promise<string | null>): ProfileDeps {
  const client = createPublicClient({ chain: celo, transport: http(env.CELO_RPC_URL || 'https://forno.celo.org') });
  return {
    kv: env.ORDER_STORE,
    rootOf,
    verify: async (wallet, message, signature) => {
      try {
        return await client.verifyMessage({ address: wallet as Hex, message, signature: signature as Hex });
      } catch {
        return false;
      }
    },
    now: () => Date.now(),
    random: Math.random,
  };
}

/** The exact text the person signs. It must match apps/web/src/lib/profile.ts. */
export function buildProfileMessage(wallet: string, change: { name?: string; avatar?: number }, issuedAt: number): string {
  const ts = new Date(Math.floor(issuedAt / 1000) * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const lines = ['Update your GoodCash profile.', ''];
  if (change.name !== undefined) lines.push(`Name: @${change.name}`);
  if (change.avatar !== undefined) lines.push(`Avatar: ${change.avatar + 1}`);
  lines.push(`Wallet: ${wallet.toLowerCase()}`, `Issued at: ${ts}`);
  return lines.join('\n');
}

/** Why a name can't be used, or null when it can (taken-ness is checked separately). */
export function nameProblem(name: string): 'name_invalid' | 'name_reserved' | null {
  if (!NAME_RULE.test(name) || /^0x/.test(name)) return 'name_invalid';
  // Also with numbers read as letters, so "g00dcash" or "supp0rt" can't pose as us
  const looks = [name, name.replace(/[0134578]/g, (d) => LOOKS[d]), name.replace(/[0134578]/g, (d) => (d === '1' ? 'i' : LOOKS[d]))];
  if (looks.some((n) => RESERVED.has(n) || [...RESERVED].some((r) => r.length >= 6 && n.includes(r)))) return 'name_reserved';
  return null;
}

const LOOKS: Record<string, string> = { '0': 'o', '1': 'l', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b' };

async function ownerOf(deps: ProfileDeps, wallet: string): Promise<string> {
  const w = wallet.toLowerCase();
  const cached = await deps.kv.get(`profileowner:${w}`);
  if (cached) return cached;
  let root: string | null = null;
  try {
    root = await deps.rootOf(w);
  } catch {
    return w; // identity lookup down: use the wallet for now, and don't cache it
  }
  const owner = root ?? w;
  await deps.kv.put(`profileowner:${w}`, owner, { expirationTtl: 86_400 });
  return owner;
}

async function readProfile(kv: KVNamespace, owner: string): Promise<Profile | null> {
  const raw = await kv.get(`profile:${owner}`);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Profile;
  } catch {
    return null;
  }
}

async function freshName(deps: ProfileDeps): Promise<string> {
  const pick = <T>(list: T[]) => list[Math.floor(deps.random() * list.length) % list.length];
  for (let i = 0; i < 12; i++) {
    const digits = i < 8 ? String(Math.floor(deps.random() * 90) + 10) : String(Math.floor(deps.random() * 9000) + 1000);
    const name = `${pick(FIRST)}${pick(SECOND)}${digits}`;
    if (!(await deps.kv.get(`uname:${name}`))) return name;
  }
  return `friend${Math.floor(deps.now() % 1_000_000)}`;
}

/** The starting avatar, spread evenly over the 11 by the owner's address (no shared counter to write on every new profile) */
export function avatarFor(owner: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < owner.length; i++) h = Math.imul(h ^ owner.charCodeAt(i), 0x01000193) >>> 0;
  return h % AVATAR_COUNT;
}

export type PublicProfile = { name: string; avatar: number; nextNameChangeAt: number | null };

function toPublic(p: Profile): PublicProfile {
  return { name: p.name, avatar: p.avatar, nextNameChangeAt: p.nameChangedAt ? p.nameChangedAt + NAME_CHANGE_DAYS * DAY : null };
}

/** The wallet's profile, made the first time it is asked for. */
export async function ensureProfile(deps: ProfileDeps, wallet: string): Promise<PublicProfile> {
  return toPublic(await ensureFull(deps, wallet));
}

async function ensureFull(deps: ProfileDeps, wallet: string): Promise<Profile> {
  if (!canHaveProfile(wallet)) throw new Error('This address cannot have a profile');
  const w = wallet.toLowerCase();
  const owner = await ownerOf(deps, w);
  let p = await readProfile(deps.kv, owner);
  if (!p && owner !== w) {
    // They verified after getting a profile on this wallet: move it to the person
    const own = await readProfile(deps.kv, w);
    if (own) {
      p = own;
      await deps.kv.put(`profile:${owner}`, JSON.stringify(own));
      await deps.kv.put(`uname:${own.name}`, owner);
      await deps.kv.delete(`profile:${w}`);
    }
  }
  let changed = false;
  if (!p) {
    p = { name: await freshName(deps), avatar: avatarFor(owner), createdAt: deps.now() };
    await deps.kv.put(`uname:${p.name}`, owner);
    await markNewPerson(deps.kv, w, p.createdAt);
    changed = true;
  } else {
    // The name must point back here. If someone else won it at the same moment, this profile gets a fresh one.
    const holder = await deps.kv.get(`uname:${p.name}`);
    if (holder === null) await deps.kv.put(`uname:${p.name}`, owner);
    else if (holder !== owner) {
      console.warn(`[profile] ${owner} lost @${p.name} to ${holder}; giving a fresh name`);
      p.name = await freshName(deps);
      delete p.nameChangedAt; // their pick didn't stick, so they can pick again now
      await deps.kv.put(`uname:${p.name}`, owner);
      changed = true;
    }
  }
  if (p.wallet !== w) {
    p.wallet = w;
    changed = true;
  }
  if (changed) await deps.kv.put(`profile:${owner}`, JSON.stringify(p));
  return p;
}

export type FoundProfile = { name: string; avatar: number; wallet: string };

/** Who has this @name, for sending. Read-only. Null unless both records agree. */
export async function findByName(deps: Pick<ProfileDeps, 'kv' | 'rootOf'>, rawName: string): Promise<FoundProfile | null> {
  const name = rawName.trim().replace(/^@/, '').toLowerCase();
  if (!NAME_RULE.test(name)) return null;
  const owner = await deps.kv.get(`uname:${name}`);
  if (!owner || !canHaveProfile(owner)) return null;
  const p = await readProfile(deps.kv, owner);
  if (!p || p.name !== name) return null;
  let wallet = p.wallet ?? owner;
  // The last wallet seen is only paid if it still belongs to this person right now (security audit 22 Dec 2026: a stale
  // one-day owner cache and an unsigned read could point it at a wallet the person no longer controls). Otherwise, and
  // when the check cannot be made, the person's own root wallet is paid.
  if (wallet !== owner) {
    let root: string | null = null;
    try {
      root = await deps.rootOf(wallet);
    } catch {
      root = null;
    }
    if (root?.toLowerCase() !== owner) wallet = owner;
  }
  if (!canHaveProfile(wallet)) return null;
  return { name: p.name, avatar: p.avatar, wallet };
}

/** The profile of a pasted wallet address, if it has one. Read-only: it never makes a profile. */
export async function findByWallet(deps: ProfileDeps, wallet: string): Promise<FoundProfile | null> {
  if (!canHaveProfile(wallet)) return null;
  const w = wallet.toLowerCase();
  const owner = await ownerOf(deps, w);
  let key = owner;
  let p = await readProfile(deps.kv, owner);
  if (!p && owner !== w) {
    key = w;
    p = await readProfile(deps.kv, w);
  }
  if (!p || (await deps.kv.get(`uname:${p.name}`)) !== key) return null;
  return { name: p.name, avatar: p.avatar, wallet: w };
}

export type UpdateResult =
  | { ok: true; profile: PublicProfile }
  | { ok: false; error: 'bad_request' | 'bad_signature' | 'expired' | 'name_invalid' | 'name_reserved' | 'name_taken' | 'name_wait'; nextNameChangeAt?: number; suggestions?: string[] };

/** Up to 3 free names close to one that is taken: otto -> otto1, otto2, otto3 (skipping any that are taken too) */
export async function freeNamesLike(deps: Pick<ProfileDeps, 'kv' | 'random'>, taken: string): Promise<string[]> {
  const base = taken.replace(/[0-9]+$/, '') || taken;
  const fit = (suffix: string) => `${base.slice(0, 20 - suffix.length)}${suffix}`;
  const tries = [...['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(fit), ...Array.from({ length: 4 }, () => fit(String(Math.floor(deps.random() * 90) + 10)))];
  const out: string[] = [];
  for (const n of [...new Set(tries)]) {
    if (out.length === 3) break;
    if (n === taken || nameProblem(n)) continue;
    if (!(await deps.kv.get(`uname:${n}`))) out.push(n);
  }
  return out;
}

export async function updateProfile(deps: ProfileDeps, body: unknown): Promise<UpdateResult> {
  const b = (body ?? {}) as { wallet?: unknown; name?: unknown; avatar?: unknown; issuedAt?: unknown; signature?: unknown };
  if (typeof b.wallet !== 'string' || !WALLET.test(b.wallet) || typeof b.signature !== 'string' || typeof b.issuedAt !== 'number' || !canHaveProfile(b.wallet)) return { ok: false, error: 'bad_request' };
  const wallet = b.wallet.toLowerCase();
  const name = b.name === undefined ? undefined : typeof b.name === 'string' ? b.name.trim().replace(/^@/, '').toLowerCase() : null;
  const avatar = b.avatar === undefined ? undefined : Number.isInteger(b.avatar) && (b.avatar as number) >= 0 && (b.avatar as number) < AVATAR_COUNT ? (b.avatar as number) : null;
  if (name === null || avatar === null || (name === undefined && avatar === undefined)) return { ok: false, error: 'bad_request' };
  if (name !== undefined) {
    const problem = nameProblem(name);
    if (problem) return { ok: false, error: problem };
  }
  if (deps.now() - b.issuedAt > SIG_WINDOW || b.issuedAt - deps.now() > SIG_AHEAD) return { ok: false, error: 'expired' };
  if (!(await deps.verify(wallet, buildProfileMessage(wallet, { name, avatar }, b.issuedAt), b.signature))) return { ok: false, error: 'bad_signature' };

  const p = await ensureFull(deps, wallet);
  const owner = await ownerOf(deps, wallet);
  if (p.lastIssuedAt && b.issuedAt <= p.lastIssuedAt) return { ok: false, error: 'expired' };

  if (name !== undefined && name !== p.name) {
    if (p.nameChangedAt && deps.now() - p.nameChangedAt < NAME_CHANGE_DAYS * DAY) return { ok: false, error: 'name_wait', nextNameChangeAt: p.nameChangedAt + NAME_CHANGE_DAYS * DAY };
    const holder = await deps.kv.get(`uname:${name}`);
    if (holder && holder !== owner) return { ok: false, error: 'name_taken', suggestions: await freeNamesLike(deps, name) };
    await deps.kv.put(`uname:${name}`, owner);
    // KV has no locks: read back, and give way if someone else wrote the same name at the same moment
    if ((await deps.kv.get(`uname:${name}`)) !== owner) return { ok: false, error: 'name_taken', suggestions: await freeNamesLike(deps, name) };
    await deps.kv.delete(`uname:${p.name}`);
    p.name = name;
    p.nameChangedAt = deps.now();
  }
  if (avatar !== undefined) p.avatar = avatar;
  p.lastIssuedAt = b.issuedAt;
  await deps.kv.put(`profile:${owner}`, JSON.stringify(p));
  console.log(`[profile] ${owner} updated (${name !== undefined ? 'name' : ''}${name !== undefined && avatar !== undefined ? ' and ' : ''}${avatar !== undefined ? 'avatar' : ''})`);
  return { ok: true, profile: toPublic(p) };
}

export function profileStatus(r: UpdateResult): number {
  if (r.ok) return 200;
  return { bad_request: 400, bad_signature: 401, expired: 400, name_invalid: 400, name_reserved: 400, name_taken: 409, name_wait: 429 }[r.error];
}
