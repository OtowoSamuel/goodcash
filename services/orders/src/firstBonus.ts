// First cash out bonus (board "First cash out bonus", founder 30 Dec 2026).
//
// Most people who claim their free G$ in GoodCash hold far less than the cash out minimum. Someone who claims on 3 days,
// joins the community and adds their bank gets the G$ they are missing, once, so they can cash out for the first time.
//
// Rules, all decided here and never by the app:
//  - the person signs a plain message in their own wallet, so nobody can use up someone else's bonus;
//  - verified with GoodDollar, once per PERSON (their verified main wallet) and once per bank account;
//  - 3 claims made in GoodCash (claimRecord.ts; GoodDollar allows one a day, so 3 claims are 3 different days);
//  - they give their X username and say which group they joined. Nobody can check a follow or a join without X's paid
//    API, so both are kept with the payment for the founder to look up. Voting is never part of it;
//  - none of the person's wallets has cashed out or added G$ with naira;
//  - G$ missing up to the minimum plus 1%, at most FIRST_BONUS_CAP_G, for FIRST_BONUS_MAX people, until FIRST_BONUS_UNTIL.
// Paid from the referral wallet (secret REFERRAL_KEY), under the same lock as referral rewards, so two sends never use the
// same transaction number. The bank account itself is never kept, only a keyed fingerprint of it.
// Nothing runs unless FIRST_BONUS_ENABLED is "true".

import { recoverMessageAddress, type Hex } from 'viem';
import { CLAIM_WALLET_PREFIX, parseClaimWallet } from './claimRecord';
import { claimLock } from './lock';
import { G_TOKEN, listAll, livePayer, type Payer, type ReferralEnv } from './referral';
import { decodeCashOut, readScan, scanNewLogs, SCAN_KEY, type StatsEnv } from './stats';
import { listTopUpWallets, TOPUP_WALLET_PREFIX } from './usage';
import { hmacHex } from './v1/webhooks';
import { isZero, rootsOf, type VerifiedEnv } from './verified';

export interface FirstBonusEnv extends ReferralEnv, StatsEnv, VerifiedEnv {
  FIRST_BONUS_ENABLED?: string;
  /** Most people paid in all (default 50) */
  FIRST_BONUS_MAX?: string;
  /** Claims needed (default 3) */
  FIRST_BONUS_DAYS?: string;
  /** Most G$ one person gets (default 5100) */
  FIRST_BONUS_CAP_G?: string;
  /** Last moment to ask (ISO date) */
  FIRST_BONUS_UNTIL?: string;
}

export type Group = 'telegram' | 'whatsapp';

export const PAID_PREFIX = 'fbonus:paid:';
export const BANK_PREFIX = 'fbonus:bank:';
const WEI = 10n ** 18n;
const MIN_PAYER_CELO_WEI = 2n * 10n ** 16n; // 0.02 CELO, as for referral rewards
const HOLD_MS = 120_000; // the longest the lock service allows
const MAX_AGE_MS = 15 * 60_000;

export interface FirstBonusRules { days: number; max: number; capG: number; until: number }

const positive = (raw: string | undefined, fallback: number) => {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

export function firstBonusRules(env: FirstBonusEnv, now: number): FirstBonusRules | null {
  const until = Date.parse(env.FIRST_BONUS_UNTIL ?? '');
  if (env.FIRST_BONUS_ENABLED !== 'true' || !Number.isFinite(until) || now > until) return null;
  return { days: positive(env.FIRST_BONUS_DAYS, 3), max: positive(env.FIRST_BONUS_MAX, 50), capG: positive(env.FIRST_BONUS_CAP_G, 5100), until };
}

/** Kept per person. 'sending' or 'check' means the G$ may have gone out: a person must look before anything is resent. */
export interface FirstBonusPaid { wallet: string; g: number; at: number; status: 'sending' | 'paid' | 'check'; hash?: string; x?: string; group?: Group }

const parsePaid = (raw: string | null): FirstBonusPaid | null => {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as FirstBonusPaid;
  } catch {
    return null;
  }
};

/** Chain, storage and bank reads, so tests can stand in for them. */
export interface FirstBonusDeps {
  now: () => number;
  payer: Payer | null;
  gOf: (wallet: string) => Promise<bigint>;
  /** Smallest G$ that can be cashed out right now, the same number the app shows */
  minimumG: () => Promise<number>;
  roots: (wallets: string[]) => Promise<Map<string, string> | null>;
  /** Every wallet that ever cashed out or added G$ with naira, read fresh. Null when it cannot be read */
  moneyWallets: () => Promise<string[] | null>;
  /** Does this bank account exist? Null when the bank check is down */
  bankOk: (institution: string, account: string) => Promise<boolean | null>;
  /** One-way fingerprint of a bank account */
  bankPrint: (institution: string, account: string) => Promise<string>;
}

export function liveFirstBonusDeps(env: FirstBonusEnv, more: Pick<FirstBonusDeps, 'gOf' | 'minimumG' | 'bankOk'>): FirstBonusDeps {
  return {
    ...more,
    now: Date.now,
    payer: livePayer(env),
    roots: (w) => rootsOf(env, w),
    moneyWallets: async () => {
      const v2 = env.ROUTER_V2_ADDRESS?.toLowerCase();
      const saved = await readScan(env.ORDER_STORE);
      if (!saved || !v2) return null;
      const next = await scanNewLogs(env, saved, v2);
      if (next.block > saved.block) await env.ORDER_STORE.put(SCAN_KEY, JSON.stringify(next)).catch(() => undefined);
      const cashed = [...next.v1.map((l) => decodeCashOut(l, 'v1')), ...next.v2.map((l) => decodeCashOut(l, 'v2'))].flatMap((r) => (r ? [r.wallet.toLowerCase()] : []));
      return [...new Set([...cashed, ...(await listTopUpWallets(env.ORDER_STORE)).map((t) => t.wallet)])];
    },
    bankPrint: async (institution, account) => {
      if (!env.REFERRAL_KEY) throw new Error('no key');
      return hmacHex(`first-bonus-bank:${env.REFERRAL_KEY}`, `${institution}:${account}`);
    },
  };
}

/** The exact text the person signs. Plain words, no cost, no transaction. The app has the same one. */
export function buildFirstBonusMessage(address: string, issuedAt: number): string {
  const timestamp = new Date(Math.floor(issuedAt / 1000) * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  return ['Ask GoodCash for the first cash out bonus.', '', 'Chain: 42220', `Wallet: ${address.toLowerCase()}`, `Issued at: ${timestamp}`].join('\n');
}

export type FirstBonusState =
  | { state: 'none' }
  | { state: 'claiming'; days: number; need: number }
  | { state: 'ready'; days: number; need: number }
  | { state: 'paid'; g: number };

const NONE: FirstBonusState = { state: 'none' };

/** Has this wallet cashed out or added G$ with naira? Also true when it cannot be told. */
export async function hasMovedMoney(env: FirstBonusEnv, wallet: string): Promise<boolean> {
  const w = wallet.toLowerCase();
  if ((await env.ORDER_STORE.get(`${TOPUP_WALLET_PREFIX}${w}`)) !== null) return true;
  const scan = await readScan(env.ORDER_STORE);
  if (!scan) return true;
  return scan.v1.some((l) => decodeCashOut(l, 'v1')?.wallet.toLowerCase() === w) || scan.v2.some((l) => decodeCashOut(l, 'v2')?.wallet.toLowerCase() === w);
}

/** The rules while new people can still get the bonus, null once it is over or has no places left */
export async function bonusIsOpen(env: FirstBonusEnv, now: number): Promise<FirstBonusRules | null> {
  const rules = firstBonusRules(env, now);
  return rules && (await listAll(env.ORDER_STORE, PAID_PREFIX)).length < rules.max ? rules : null;
}

/** GET /first-bonus?wallet=0x…: what the Home row shows. Says 'none' whenever unsure, so nothing is promised by mistake. */
export async function firstBonusFor(env: FirstBonusEnv, wallet: string, deps: Pick<FirstBonusDeps, 'now' | 'roots'>): Promise<FirstBonusState> {
  const rules = firstBonusRules(env, deps.now());
  if (!rules || !/^0x[0-9a-fA-F]{40}$/.test(wallet)) return NONE;
  const w = wallet.toLowerCase();
  const root = (await deps.roots([w]))?.get(w);
  if (!root || isZero(root)) return NONE;
  // Has this wallet moved money already? (Their other wallets are checked when they ask.)
  if (await hasMovedMoney(env, w)) return NONE;
  const raw = await env.ORDER_STORE.get(`${PAID_PREFIX}${root}`);
  if (raw) {
    const paid = parsePaid(raw);
    return paid?.status === 'paid' && paid.wallet === w ? { state: 'paid', g: paid.g } : NONE;
  }
  if ((await listAll(env.ORDER_STORE, PAID_PREFIX)).length >= rules.max) return NONE;
  const days = parseClaimWallet(await env.ORDER_STORE.get(`${CLAIM_WALLET_PREFIX}${w}`))?.n ?? 0;
  return { state: days >= rules.days ? 'ready' : 'claiming', days: Math.min(days, rules.days), need: rules.days };
}

export interface FirstBonusInput { address: string; issuedAt: number; signature: string; institution: string; account: string; x: string; group: Group }

export type FirstBonusResult =
  | { ok: true; g: number; hash: string }
  | { ok: false; reason: 'off' | 'bad_signature' | 'not_verified' | 'days' | 'used_before' | 'already' | 'bad_bank' | 'bank_used' | 'full' | 'enough' | 'low_balance' | 'empty' | 'busy' | 'error' };

export function parseFirstBonusBody(body: unknown): FirstBonusInput | null {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b.address !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(b.address)) return null;
  if (typeof b.issuedAt !== 'number' || !Number.isFinite(b.issuedAt)) return null;
  if (typeof b.signature !== 'string' || !/^0x[0-9a-fA-F]{130}$/.test(b.signature)) return null;
  if (typeof b.institution !== 'string' || !/^[A-Za-z0-9]{2,20}$/.test(b.institution)) return null;
  if (typeof b.account !== 'string' || !/^\d{10}$/.test(b.account)) return null;
  if (typeof b.x !== 'string' || !/^[A-Za-z0-9_]{1,15}$/.test(b.x)) return null;
  if (b.group !== 'telegram' && b.group !== 'whatsapp') return null;
  return { address: b.address, issuedAt: b.issuedAt, signature: b.signature, institution: b.institution, account: b.account, x: b.x, group: b.group };
}

const no = (reason: Extract<FirstBonusResult, { ok: false }>['reason']): FirstBonusResult => ({ ok: false, reason });

/** POST /first-bonus: pays the missing G$ to a person who has done the steps. */
export async function giveFirstBonus(env: FirstBonusEnv, input: FirstBonusInput, deps: FirstBonusDeps): Promise<FirstBonusResult> {
  const now = deps.now();
  const rules = firstBonusRules(env, now);
  const payer = deps.payer;
  if (!rules || !payer) return no('off');
  if (Math.abs(now - input.issuedAt) > MAX_AGE_MS) return no('bad_signature');
  const wallet = input.address.toLowerCase();
  try {
    const signer = await recoverMessageAddress({ message: buildFirstBonusMessage(input.address, input.issuedAt), signature: input.signature as Hex });
    if (signer.toLowerCase() !== wallet) return no('bad_signature');
  } catch {
    return no('bad_signature');
  }

  const store = env.ORDER_STORE;
  // Held for 2 minutes after a payment: storage can take a minute to agree everywhere, these locks agree at once
  const holds: Array<{ release: () => Promise<void> }> = [];
  const letGo = async () => { for (const h of holds.splice(0)) await h.release(); };
  try {
    const days = parseClaimWallet(await store.get(`${CLAIM_WALLET_PREFIX}${wallet}`))?.n ?? 0;
    if (days < rules.days) return no('days');

    const money = await deps.moneyWallets();
    if (!money) return no('error');
    const roots = await deps.roots([wallet, ...money]);
    if (!roots) return no('error');
    const person = roots.get(wallet);
    if (!person || isZero(person)) return no('not_verified');
    if (money.some((m) => m.toLowerCase() === wallet || m.toLowerCase() === person || roots.get(m.toLowerCase()) === person)) return no('used_before');

    const bank = await deps.bankOk(input.institution, input.account);
    if (bank === null) return no('error');
    if (!bank) return no('bad_bank');
    const print = await deps.bankPrint(input.institution, input.account);

    for (const name of [`first-bonus:person:${person}`, `first-bonus:bank:${print}`]) {
      const h = await claimLock(env, name, HOLD_MS);
      if (!h.ok) { await letGo(); return no('busy'); }
      holds.push(h);
    }
    const pay = await claimLock(env, 'referral-pay', 120_000);
    if (!pay.ok) { await letGo(); return no('busy'); }
    let keep = false;
    try {
      const paidKey = `${PAID_PREFIX}${person}`;
      const bankKey = `${BANK_PREFIX}${print}`;
      if ((await store.get(paidKey)) !== null) return no('already');
      if ((await store.get(bankKey)) !== null) return no('bank_used');
      if ((await listAll(store, PAID_PREFIX)).length >= rules.max) return no('full');

      const minG = await deps.minimumG();
      if (!(minG > 0)) return no('error');
      // 1% over the minimum, so a small price move before they cash out does not leave them short again
      const target = BigInt(Math.ceil(minG * 1.01)) * WEI;
      const have = await deps.gOf(wallet);
      if (have >= BigInt(Math.ceil(minG)) * WEI) return no('enough');
      const g = Number((target - have + WEI - 1n) / WEI);
      if (g > rules.capG) return no('low_balance');
      const wei = BigInt(g) * WEI;
      if ((await payer.gBalance()) < wei || (await payer.celoBalance()) < MIN_PAYER_CELO_WEI) {
        console.error('[first-bonus] referral wallet is low: bonuses paused');
        return no('empty');
      }

      const nonce = await payer.nonce();
      const record: FirstBonusPaid = { wallet, g, at: now, status: 'sending', x: input.x, group: input.group };
      // Marked before sending and never undone: if a send fails halfway, a person looks before anyone is paid again
      keep = true;
      await store.put(paidKey, JSON.stringify(record));
      await store.put(bankKey, JSON.stringify({ at: now }));
      let hash: string;
      try {
        hash = await payer.sendG(wallet, wei, nonce);
      } catch (e) {
        console.error('[first-bonus] send failed, marked for a person to check:', (e as Error)?.name);
        await store.put(paidKey, JSON.stringify({ ...record, status: 'check' } satisfies FirstBonusPaid));
        return no('error');
      }
      await store.put(paidKey, JSON.stringify({ ...record, status: 'paid', hash } satisfies FirstBonusPaid)).catch(() => console.error('[first-bonus] paid, but the record could not be updated'));
      return { ok: true, g, hash };
    } finally {
      await pay.release();
      if (!keep) await letGo();
    }
  } catch (e) {
    console.error('[first-bonus] failed:', (e as Error)?.name);
    return no('error');
  }
}

export const firstBonusStatus = (r: FirstBonusResult): number => (r.ok ? 200 : r.reason === 'error' ? 502 : r.reason === 'busy' ? 503 : r.reason === 'bad_signature' ? 400 : 200);
