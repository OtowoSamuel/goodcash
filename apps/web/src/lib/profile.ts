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

export type SaveError = 'name_invalid' | 'name_reserved' | 'name_taken' | 'name_wait' | 'declined' | 'error';

export function saveErrorText(e: SaveError, nextAt?: number | null): string {
  switch (e) {
    case 'name_invalid':
      return 'Use 3 to 20 small letters or numbers, with no spaces.';
    case 'name_reserved':
      return "That name can't be used. Try another.";
    case 'name_taken':
      return 'Someone already has that name. Try another.';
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
  constructor(code: SaveError, nextNameChangeAt: number | null = null) {
    super(code);
    this.code = code;
    this.nextNameChangeAt = nextNameChangeAt;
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
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; profile?: Profile; error?: string; nextNameChangeAt?: number };
  if (data.ok && data.profile) {
    remember(wallet, data.profile);
    return data.profile;
  }
  const known: SaveError[] = ['name_invalid', 'name_reserved', 'name_taken', 'name_wait'];
  const e = known.includes(data.error as SaveError) ? (data.error as SaveError) : 'error';
  throw new ProfileSaveError(e, data.nextNameChangeAt ?? null);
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
