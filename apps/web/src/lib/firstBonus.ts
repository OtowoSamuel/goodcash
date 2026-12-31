import { type Address, createWalletClient, custom } from 'viem';
import { celo } from 'viem/chains';
import { ORDERS_API_BASE } from './rate';
import { ensureCeloChain, getWalletProvider } from './router';
import { safeStorage } from './safeStorage';

/**
 * First cash out bonus (board "First cash out bonus", 30 Dec 2026): claim on 3 days, join us, add a bank, and GoodCash
 * adds the G$ still needed for a first cash out. The server decides everything (services/orders/src/firstBonus.ts).
 */

export type FirstBonus = { state: 'none' } | { state: 'claiming' | 'ready'; days: number; need: number } | { state: 'paid'; g: number };

export async function fetchFirstBonus(wallet: string, fetchImpl: typeof fetch = fetch): Promise<FirstBonus> {
  try {
    const res = await fetchImpl(`${ORDERS_API_BASE}/first-bonus?wallet=${encodeURIComponent(wallet)}`);
    const d = (await res.json()) as { state?: string; days?: unknown; need?: unknown; g?: unknown };
    if ((d.state === 'claiming' || d.state === 'ready') && Number.isInteger(d.days) && Number.isInteger(d.need)) return { state: d.state, days: d.days as number, need: d.need as number };
    if (d.state === 'paid' && typeof d.g === 'number') return { state: 'paid', g: d.g };
  } catch {
    // unreadable: show nothing
  }
  return { state: 'none' };
}

// --- Join us --------------------------------------------------------------------------------------------------

export const X_URL = 'https://x.com/usegoodcash';
export const GROUPS = {
  telegram: { name: 'Telegram', url: 'https://t.me/+-WdbjuIWbwMxNGM0' },
  whatsapp: { name: 'WhatsApp', url: 'https://chat.whatsapp.com/Lv16AnDIt2M98earngoZ2M?s=cl&p=i&iam=2' },
} as const;
export type Group = keyof typeof GROUPS;

export interface Joined { followed: boolean; x: string; group: Group | null }

/** "@Ada_x", "x.com/ada_x" or "ada_x" become "ada_x"; null when it cannot be an X username. */
export function cleanX(raw: string): string | null {
  const name = raw.trim().replace(/^(https?:\/\/)?(www\.)?(x|twitter)\.com\//i, '').replace(/^@/, '').replace(/[/?].*$/, '');
  return /^[A-Za-z0-9_]{1,15}$/.test(name) ? name : null;
}

const key = (wallet: string) => `goodcash_first_bonus_join:${wallet.toLowerCase()}`;

/** Kept on this device: opening X or WhatsApp on a phone can reload GoodCash. */
export function loadJoined(wallet: string): Joined {
  try {
    const j = JSON.parse(safeStorage.getItem(key(wallet)) ?? 'null') as Partial<Joined> | null;
    return { followed: j?.followed === true, x: typeof j?.x === 'string' ? j.x : '', group: j?.group === 'telegram' || j?.group === 'whatsapp' ? j.group : null };
  } catch {
    return { followed: false, x: '', group: null };
  }
}

export const saveJoined = (wallet: string, j: Joined): void => safeStorage.setItem(key(wallet), JSON.stringify(j));

/** Tells our server how far someone got, so we can see where people stop. Never shown and never blocks anything. */
export function reportBonusStep(wallet: string, step: 'open' | 'join' | 'bank', fetchImpl: typeof fetch = fetch): void {
  try {
    void fetchImpl(`${ORDERS_API_BASE}/first-bonus/step`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ wallet, step }), keepalive: true }).catch(() => undefined);
  } catch {
    // counting must never break the bonus
  }
}

// --- asking ---------------------------------------------------------------------------------------------------

type Eip1193 = { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> };

/** The text the customer signs. It must match services/orders/src/firstBonus.ts exactly. */
export function buildFirstBonusMessage(address: string, issuedAt: number): string {
  const timestamp = new Date(Math.floor(issuedAt / 1000) * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  return ['Ask GoodCash for the first cash out bonus.', '', 'Chain: 42220', `Wallet: ${address.toLowerCase()}`, `Issued at: ${timestamp}`].join('\n');
}

const REASONS = ['off', 'bad_signature', 'not_verified', 'days', 'used_before', 'already', 'bad_bank', 'bank_used', 'full', 'enough', 'low_balance', 'empty', 'busy', 'error'] as const;
export type FirstBonusReason = (typeof REASONS)[number];
export type FirstBonusAnswer = { ok: true; g: number } | { ok: false; reason: FirstBonusReason };

/** One free signature, then GoodCash sends the missing G$ to the customer's own wallet. */
export async function askFirstBonus(
  wallet: string,
  input: { institution: string; account: string; x: string; group: Group },
  provider: Eip1193 | null = getWalletProvider(),
  fetchImpl: typeof fetch = fetch,
): Promise<FirstBonusAnswer> {
  if (!provider) throw new Error('NO_WALLET');
  const accounts = ((await provider.request({ method: 'eth_accounts' })) as string[] | undefined) ?? [];
  if (!accounts.some((a) => a.toLowerCase() === wallet.toLowerCase())) throw new Error('WRONG_ACCOUNT');
  await ensureCeloChain(provider).catch(() => undefined);
  const issuedAt = Date.now();
  const signature = await createWalletClient({ chain: celo, transport: custom(provider) }).signMessage({ account: wallet as Address, message: buildFirstBonusMessage(wallet, issuedAt) });
  try {
    const res = await fetchImpl(`${ORDERS_API_BASE}/first-bonus`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ address: wallet, issuedAt, signature, ...input }) });
    const d = (await res.json()) as { ok?: boolean; g?: unknown; reason?: string };
    if (d.ok === true && typeof d.g === 'number') return { ok: true, g: d.g };
    const reason = REASONS.find((r) => r === d.reason);
    return { ok: false, reason: reason ?? 'error' };
  } catch {
    return { ok: false, reason: 'error' };
  }
}
