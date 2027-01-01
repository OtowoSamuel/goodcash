/**
 * Profiles: everyone's avatar and @name (board "Your avatar and @name", 21 Dec 2026). The server gives them out
 * automatically (services/orders/src/profile.ts); changing them needs a free signature from the wallet.
 */
import { createWalletClient, custom, type Address } from 'viem';
import { celo } from 'viem/chains';
import { ORDERS_API_BASE } from './rate';
import { ensureCeloChain, getWalletProvider } from './router';
import type { Eip1193 } from './vote';
import { safeStorage } from './safeStorage';

export const AVATAR_COUNT = 11;
export const NAME_RULE = /^[a-z0-9]{3,20}$/;

export interface Profile {
  name: string;
  avatar: number;
  /** When the name can next be changed; null when it can be changed now */
  nextNameChangeAt: number | null;
}

export function avatarUrl(i: number): string {
  return `/avatars/${((i % AVATAR_COUNT) + AVATAR_COUNT) % AVATAR_COUNT}.png`;
}

/** The exact text the person signs. It must match services/orders/src/profile.ts. */
export function buildProfileMessage(wallet: string, change: { name?: string; avatar?: number }, issuedAt: number): string {
  const ts = new Date(Math.floor(issuedAt / 1000) * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const lines = ['Update your GoodCash profile.', ''];
  if (change.name !== undefined) lines.push(`Name: @${change.name}`);
  if (change.avatar !== undefined) lines.push(`Avatar: ${change.avatar + 1}`);
  lines.push(`Wallet: ${wallet.toLowerCase()}`, `Issued at: ${ts}`);
  return lines.join('\n');
}

const cacheKey = (wallet: string) => `goodcash_profile_${wallet.toLowerCase()}`;

/** The last profile seen on this device, so the wallet button shows it at once */
export function cachedProfile(wallet: string): Profile | null {
  try {
    const raw = safeStorage.getItem(cacheKey(wallet));
    const p = raw ? (JSON.parse(raw) as Profile) : null;
    return p && typeof p.name === 'string' && Number.isInteger(p.avatar) ? p : null;
  } catch {
    return null;
  }
}

function remember(wallet: string, p: Profile): void {
  safeStorage.setItem(cacheKey(wallet), JSON.stringify(p));
}

export async function fetchProfile(wallet: string, fetchImpl: typeof fetch = fetch): Promise<Profile | null> {
  try {
    const res = await fetchImpl(`${ORDERS_API_BASE}/profile?wallet=${encodeURIComponent(wallet)}`);
    if (!res.ok) return null;
    const p = (await res.json()) as Profile;
    if (typeof p?.name !== 'string' || !Number.isInteger(p?.avatar)) return null;
    remember(wallet, p);
    return p;
  } catch {
    return null;
  }
}

/** Someone else's name and picture, such as the friend who sent an invite. Null when they have none or there is no answer. */
export async function fetchPublicProfile(wallet: string, fetchImpl: typeof fetch = fetch): Promise<{ name: string; avatar: number } | null> {
  try {
    const res = await fetchImpl(`${ORDERS_API_BASE}/profile/find?wallet=${encodeURIComponent(wallet)}`);
    if (!res.ok) return null;
    const p = (await res.json()) as { name?: unknown; avatar?: unknown };
    return typeof p?.name === 'string' && Number.isInteger(p.avatar) ? { name: p.name, avatar: p.avatar as number } : null;
  } catch {
    return null;
  }
}

export type SaveError = 'name_invalid' | 'name_reserved' | 'name_taken' | 'name_wait' | 'declined' | 'error';

export function saveErrorText(e: SaveError, nextAt?: number | null): string {
  switch (e) {
    case 'name_invalid':
      return 'Use 3 to 20 small letters or numbers, with no spaces.';
    case 'name_reserved':
      return "That name can't be used. Try another.";
    case 'name_taken':
      return 'Someone already has that name. Try another, or tap one of these.';
    case 'name_wait':
      return nextAt ? `You can change your name again on ${new Date(nextAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}.` : 'You can change your name once a month.';
    case 'declined':
      return 'Nothing was saved. Tap Save to try again.';
    default:
      return "Couldn't save. Please try again.";
  }
}

export class ProfileSaveError extends Error {
  code: SaveError;
  nextNameChangeAt: number | null;
  /** Free names close to a taken one, to tap instead */
  suggestions: string[];
  constructor(code: SaveError, nextNameChangeAt: number | null = null, suggestions: string[] = []) {
    super(code);
    this.code = code;
    this.nextNameChangeAt = nextNameChangeAt;
    this.suggestions = suggestions;
  }
}

/** Sign and save a change. Resolves with the new profile, or rejects with a ProfileSaveError. */
export async function saveProfile(
  wallet: string,
  change: { name?: string; avatar?: number },
  provider: Eip1193 | null = getWalletProvider(),
  fetchImpl: typeof fetch = fetch,
): Promise<Profile> {
  if (!provider) throw new ProfileSaveError('error');
  await ensureCeloChain(provider).catch(() => undefined);
  const issuedAt = Date.now();
  let signature: string;
  try {
    const client = createWalletClient({ chain: celo, transport: custom(provider) });
    signature = await client.signMessage({ account: wallet as Address, message: buildProfileMessage(wallet, change, issuedAt) });
  } catch {
    throw new ProfileSaveError('declined');
  }
  let res: Response;
  try {
    res = await fetchImpl(`${ORDERS_API_BASE}/profile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ wallet, ...change, issuedAt, signature }),
    });
  } catch {
    throw new ProfileSaveError('error');
  }
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; profile?: Profile; error?: string; nextNameChangeAt?: number; suggestions?: unknown };
  if (data.ok && data.profile) {
    remember(wallet, data.profile);
    return data.profile;
  }
  const known: SaveError[] = ['name_invalid', 'name_reserved', 'name_taken', 'name_wait'];
  const e = known.includes(data.error as SaveError) ? (data.error as SaveError) : 'error';
  const suggestions = Array.isArray(data.suggestions) ? data.suggestions.filter((n): n is string => typeof n === 'string' && NAME_RULE.test(n)).slice(0, 3) : [];
  throw new ProfileSaveError(e, data.nextNameChangeAt ?? null, suggestions);
}

// ── "This is you": shown once per wallet, after a first win or on the second visit ──

const introKey = (wallet: string) => `goodcash_profile_intro_${wallet.toLowerCase()}`;
const visitsKey = (wallet: string) => `goodcash_visits_${wallet.toLowerCase()}`;

export function introSeen(wallet: string): boolean {
  return safeStorage.getItem(introKey(wallet)) === '1';
}
export function markIntroSeen(wallet: string): void {
  safeStorage.setItem(introKey(wallet), '1');
}
/** Counts this visit (once per page load) and returns how many visits there have been on this device */
export function countVisit(wallet: string): number {
  const n = (Number(safeStorage.getItem(visitsKey(wallet)) ?? '0') || 0) + 1;
  safeStorage.setItem(visitsKey(wallet), String(n));
  return n;
}

// ── Send to @name and Ask for money (board "Send to @name", 21 Dec 2026) ──

export interface FoundProfile {
  name: string;
  avatar: number;
  /** Where G$ sent to this name goes */
  wallet: string;
}

/** The typed text as a name to look up ("@Tunde " -> "tunde"), or null when it is not a name (empty, or a 0x address) */
export function nameFromInput(typed: string): string | null {
  const t = typed.trim();
  if (!t || /^0x/i.test(t)) return null;
  return t.replace(/^@/, '').toLowerCase();
}

/** Who has this @name, or this wallet's profile. 'none' when nobody; null when the lookup itself failed. */
export async function findProfile(by: { name: string } | { wallet: string }, fetchImpl: typeof fetch = fetch): Promise<FoundProfile | 'none' | null> {
  const q = 'name' in by ? `name=${encodeURIComponent(by.name)}` : `wallet=${encodeURIComponent(by.wallet)}`;
  try {
    const res = await fetchImpl(`${ORDERS_API_BASE}/profile/find?${q}`);
    if (res.status === 404) return 'none';
    if (!res.ok) return null;
    const p = (await res.json()) as FoundProfile;
    if (typeof p?.name !== 'string' || !Number.isInteger(p?.avatar) || typeof p?.wallet !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(p.wallet)) return null;
    return p;
  } catch {
    return null;
  }
}

/** A name one letter away from a name they've sent to before ("tunde1" vs "tunde"), to ask "Did you mean @tunde?" */
export function nearName(name: string, known: string[]): string | null {
  for (const k of known) if (k !== name && editDistanceAtMostOne(name, k)) return k;
  return null;
}

function editDistanceAtMostOne(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (a.length < b.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

export const SITE = 'https://goodcash.xyz';
export const NOTE_MAX = 40;

/** A note for a request: short plain text. Anything that looks like a link is dropped, so a request can't send people elsewhere. */
export function cleanNote(raw: string | null | undefined): string {
  const t = (raw ?? '').replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, '').replace(/\s+/g, ' ').trim().slice(0, NOTE_MAX);
  if (/https?:|www\.|\.(com|xyz|org|net|io|ng|app|link|me|co)\b|@\S+\.\S+|t\.me|wa\.me/i.test(t)) return '';
  return t;
}

/** A G$ amount for a link: whole or up to 2 decimals, more than 0 and at most 100 million. Null otherwise. */
export function cleanAskAmount(raw: string | null | undefined): number | null {
  const t = (raw ?? '').replace(/,/g, '').trim();
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t);
  return n > 0 && n <= 100_000_000 ? n : null;
}

/** goodcash.xyz/@name[/amount][?note=…] */
export function askLink(name: string, amount: number | null, note: string): string {
  const n = cleanNote(note);
  return `${SITE}/@${name}${amount ? `/${amount}` : ''}${n ? `?note=${encodeURIComponent(n)}` : ''}`;
}

/** The request a /@name link carries, or null when the path isn't one */
export function parseAskPath(pathname: string, search: string): { name: string; amount: number | null; note: string } | null {
  const m = /^\/@([a-z0-9]{3,20})(?:\/([0-9.,]{1,14}))?\/?$/i.exec(pathname);
  if (!m) return null;
  return { name: m[1].toLowerCase(), amount: m[2] ? cleanAskAmount(m[2]) : null, note: cleanNote(new URLSearchParams(search).get('note')) };
}
