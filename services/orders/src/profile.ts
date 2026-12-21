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
 * KV: profile:<owner> -> Profile, uname:<name> -> owner, profileowner:<wallet> -> owner (1 day cache of the root lookup),
 * profile:next-avatar -> counter.
 */
import { createPublicClient, http, type Hex } from 'viem';
import { celo } from 'viem/chains';

export const AVATAR_COUNT = 11;
export const NAME_CHANGE_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;
const SIG_WINDOW = DAY; // phones are often minutes or hours off; a replay only re-sets the same values
const WALLET = /^0x[0-9a-fA-F]{40}$/;
export const NAME_RULE = /^[a-z0-9]{3,20}$/;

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
  if (RESERVED.has(name) || [...RESERVED].some((r) => r.length >= 6 && name.includes(r))) return 'name_reserved';
  return null;
}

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

async function nextAvatar(kv: KVNamespace): Promise<number> {
  const n = Number((await kv.get('profile:next-avatar')) ?? '0') || 0;
  await kv.put('profile:next-avatar', String(n + 1));
  return n % AVATAR_COUNT;
}

export type PublicProfile = { name: string; avatar: number; nextNameChangeAt: number | null };

function toPublic(p: Profile): PublicProfile {
  return { name: p.name, avatar: p.avatar, nextNameChangeAt: p.nameChangedAt ? p.nameChangedAt + NAME_CHANGE_DAYS * DAY : null };
}

/** The wallet's profile, made the first time it is asked for. */
export async function ensureProfile(deps: ProfileDeps, wallet: string): Promise<PublicProfile> {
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
  if (!p) {
    const name = await freshName(deps);
    p = { name, avatar: await nextAvatar(deps.kv), createdAt: deps.now() };
    await deps.kv.put(`uname:${name}`, owner);
    await deps.kv.put(`profile:${owner}`, JSON.stringify(p));
  }
  return toPublic(p);
}

export type UpdateResult =
  | { ok: true; profile: PublicProfile }
  | { ok: false; error: 'bad_request' | 'bad_signature' | 'expired' | 'name_invalid' | 'name_reserved' | 'name_taken' | 'name_wait'; nextNameChangeAt?: number };

export async function updateProfile(deps: ProfileDeps, body: unknown): Promise<UpdateResult> {
  const b = (body ?? {}) as { wallet?: unknown; name?: unknown; avatar?: unknown; issuedAt?: unknown; signature?: unknown };
  if (typeof b.wallet !== 'string' || !WALLET.test(b.wallet) || typeof b.signature !== 'string' || typeof b.issuedAt !== 'number') return { ok: false, error: 'bad_request' };
  const wallet = b.wallet.toLowerCase();
  const name = b.name === undefined ? undefined : typeof b.name === 'string' ? b.name.trim().replace(/^@/, '').toLowerCase() : null;
  const avatar = b.avatar === undefined ? undefined : Number.isInteger(b.avatar) && (b.avatar as number) >= 0 && (b.avatar as number) < AVATAR_COUNT ? (b.avatar as number) : null;
  if (name === null || avatar === null || (name === undefined && avatar === undefined)) return { ok: false, error: 'bad_request' };
  if (name !== undefined) {
    const problem = nameProblem(name);
    if (problem) return { ok: false, error: problem };
  }
  if (Math.abs(deps.now() - b.issuedAt) > SIG_WINDOW) return { ok: false, error: 'expired' };
  if (!(await deps.verify(wallet, buildProfileMessage(wallet, { name, avatar }, b.issuedAt), b.signature))) return { ok: false, error: 'bad_signature' };

  await ensureProfile(deps, wallet);
  const owner = await ownerOf(deps, wallet);
  const p = (await readProfile(deps.kv, owner)) as Profile;
  if (p.lastIssuedAt && b.issuedAt <= p.lastIssuedAt) return { ok: false, error: 'expired' };

  if (name !== undefined && name !== p.name) {
    if (p.nameChangedAt && deps.now() - p.nameChangedAt < NAME_CHANGE_DAYS * DAY) return { ok: false, error: 'name_wait', nextNameChangeAt: p.nameChangedAt + NAME_CHANGE_DAYS * DAY };
    const holder = await deps.kv.get(`uname:${name}`);
    if (holder && holder !== owner) return { ok: false, error: 'name_taken' };
    await deps.kv.put(`uname:${name}`, owner);
    // KV has no locks: read back, and give way if someone else wrote the same name at the same moment
    if ((await deps.kv.get(`uname:${name}`)) !== owner) return { ok: false, error: 'name_taken' };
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
