// Cash Out Week: GoodCash pays the network fee for a cash out.
//
// A GoodDollar-verified person whose G$ already covers the cash out minimum, but whose wallet has no CELO for the
// network fee, can ask once for just enough CELO to cash out. The CELO comes from the same small tank wallet as the
// vote fee (secret VOTE_TANK_KEY), under the same lock, so the two never use the same transaction number.
//
// Why it is hard to drain (same rules as the vote fee, plus two):
//  - the person signs a plain message in their own wallet, so nobody can ask on someone else's behalf;
//  - verified with GoodDollar, and once per PERSON (their verified main wallet), so extra wallets get nothing;
//  - the wallet must already hold enough G$ to cash out (CASHOUT_FEE_MIN_G), so it goes to people about to cash out;
//  - a wallet that already has enough CELO gets nothing; the amount is sized from today's gas price, with a cap;
//  - a daily cap, a reserve the tank never goes below, and an end date (CASHOUT_FEE_UNTIL).
// Nothing runs unless CASHOUT_FEE_ENABLED is "true".

import { recoverMessageAddress, type Hex } from 'viem';
import { claimLock } from './lock';
import { G_TOKEN } from './referral';
import { VOTE_CHAIN_ID } from './vote';
import { explorerUrl } from './explorer';
import { balanceOf, celoToWei, liveDeps, personOf, toCelo, type TankDeps, type TankEnv } from './voteTank';

export interface CashOutFeeEnv extends TankEnv {
  CASHOUT_FEE_ENABLED?: string;
  ROUTER_V2_ADDRESS?: string;
  BLOCKSCOUT_URL?: string;
  BLOCKSCOUT_API_KEY?: string;
  /** Last moment it can be asked for (ISO date). Default: 15 Dec 2026, 23:59:59 Lagos time */
  CASHOUT_FEE_UNTIL?: string;
  /** G$ the wallet must already hold (default 5000) */
  CASHOUT_FEE_MIN_G?: string;
  /** Most CELO one person gets (default 0.8) */
  CASHOUT_FEE_MAX_CELO?: string;
  /** Fees per day (default 80) */
  CASHOUT_FEE_DAILY_CAP?: string;
}

export type CashOutFeeResult =
  | { ok: true; status: 'sent'; hash: string; amountCelo: number }
  | { ok: true; status: 'enough' }
  | { ok: false; reason: 'off' | 'ended' | 'bad_signature' | 'not_verified' | 'low_balance' | 'already' | 'empty' | 'busy' | 'error' };

export const DEFAULT_UNTIL = '2026-12-15T22:59:59Z';
const WEI = 10n ** 18n;
/** One-tap cash out gas limit, with the same 50% headroom the app asks wallets for (apps/web router FEE_GAS) */
const CASHOUT_GAS_LIMIT = 1_650_000n;
const EXTRA_WEI = WEI / 100n; // 0.01 CELO on top
const DAY_SECONDS = 2 * 24 * 60 * 60;
const BALANCE_OF = '0x70a08231';

/** The exact text the person signs. Plain words, no cost, no transaction. */
export function buildCashOutFeeMessage(address: string, issuedAt: number): string {
  const issuedAtSecond = Math.floor(issuedAt / 1000) * 1000;
  const timestamp = new Date(issuedAtSecond).toISOString().replace(/\.\d{3}Z$/, 'Z');
  return ['Ask GoodCash for the small network fee needed to cash out.', '', `Chain: ${VOTE_CHAIN_ID}`, `Wallet: ${address.toLowerCase()}`, `Issued at: ${timestamp}`].join('\n');
}

export function cashOutFeeOpen(env: CashOutFeeEnv, now: number): boolean {
  const until = Date.parse(env.CASHOUT_FEE_UNTIL || DEFAULT_UNTIL);
  return env.CASHOUT_FEE_ENABLED === 'true' && Number.isFinite(until) && now <= until;
}

async function gOf(deps: TankDeps, wallet: string): Promise<bigint> {
  const r = await deps.rpc('eth_call', [{ to: G_TOKEN, data: `${BALANCE_OF}${'0'.repeat(24)}${wallet.slice(2).toLowerCase()}` }, 'latest']);
  if (typeof r !== 'string' || !/^0x[0-9a-fA-F]+$/.test(r)) throw new Error('bad G$ balance');
  return BigInt(r);
}

async function gasPrice(deps: TankDeps): Promise<bigint> {
  const r = await deps.rpc('eth_gasPrice', []);
  if (typeof r !== 'string' || !/^0x[0-9a-fA-F]+$/.test(r)) throw new Error('bad gas price');
  return BigInt(r);
}

export interface CashOutFeeInput {
  address: string;
  issuedAt: number;
  signature: string;
}

/**
 * Did this wallet send G$ to the cash out router after `sinceMs`? Asked of the block explorer (one call). Null when the
 * explorer cannot answer, so the caller can say "try again" rather than guess.
 */
export type CashedOutSince = (wallet: string, sinceMs: number) => Promise<boolean | null>;

export function liveCashedOutSince(env: CashOutFeeEnv, fetchFn: typeof fetch = fetch): CashedOutSince {
  const router = (env.ROUTER_V2_ADDRESS ?? '').toLowerCase();
  return async (wallet, sinceMs) => {
    if (!/^0x[0-9a-f]{40}$/.test(router)) return null;
    try {
      const res = await fetchFn(explorerUrl(env, `/api/v2/addresses/${wallet.toLowerCase()}/token-transfers?type=ERC-20&filter=from&token=${G_TOKEN}`), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return null;
      const d = (await res.json()) as { items?: Array<{ to?: { hash?: string }; timestamp?: string }> };
      return (d.items ?? []).some((it) => String(it.to?.hash ?? '').toLowerCase() === router && Date.parse(String(it.timestamp ?? '')) >= sinceMs - 60_000);
    } catch {
      return null;
    }
  };
}

export async function giveCashOutFee(
  env: CashOutFeeEnv,
  input: CashOutFeeInput,
  deps: TankDeps | null = liveDeps(env),
  cashedOutSince: CashedOutSince = liveCashedOutSince(env),
): Promise<CashOutFeeResult> {
  if (env.CASHOUT_FEE_ENABLED !== 'true' || !deps) return { ok: false, reason: 'off' };
  if (!cashOutFeeOpen(env, deps.now())) return { ok: false, reason: 'ended' };

  // 1. Only the owner of the wallet can ask, with a signature made in the last 15 minutes (security audit 22 Dec 2026:
  // an old signature could be sent again and again)
  if (!/^0x[0-9a-fA-F]{130}$/.test(input.signature)) return { ok: false, reason: 'bad_signature' };
  if (!Number.isFinite(input.issuedAt) || Math.abs(deps.now() - input.issuedAt) > 15 * 60_000) return { ok: false, reason: 'bad_signature' };
  try {
    const signer = await recoverMessageAddress({ message: buildCashOutFeeMessage(input.address, input.issuedAt), signature: input.signature as Hex });
    if (signer.toLowerCase() !== input.address.toLowerCase()) return { ok: false, reason: 'bad_signature' };
  } catch {
    return { ok: false, reason: 'bad_signature' };
  }

  return topUpCashOutFee(env, input.address.toLowerCase(), deps, cashedOutSince);
}

/**
 * Partner cash outs (POST /v1/cashouts): the customer already proved the wallet is theirs to the partner, and the
 * partner's secret key made the cash out, so there is no signature here. Everything else is the same as the app: a
 * verified person, enough G$, short of CELO, one fee at a time until it is used for a cash out, the daily cap and the
 * tank's reserve. The CELO only ever goes to the customer's own wallet. Switch: PARTNER_FEE_ENABLED ("true").
 */
export async function givePartnerCashOutFee(
  env: CashOutFeeEnv & { PARTNER_FEE_ENABLED?: string },
  wallet: string,
  deps: TankDeps | null = liveDeps(env),
  cashedOutSince: CashedOutSince = liveCashedOutSince(env),
): Promise<CashOutFeeResult> {
  if (env.PARTNER_FEE_ENABLED !== 'true' || env.CASHOUT_FEE_ENABLED !== 'true' || !deps) return { ok: false, reason: 'off' };
  if (!cashOutFeeOpen(env, deps.now())) return { ok: false, reason: 'ended' };
  if (!/^0x[0-9a-f]{40}$/i.test(wallet)) return { ok: false, reason: 'error' };
  return topUpCashOutFee(env, wallet.toLowerCase(), deps, cashedOutSince);
}

/**
 * Would a partner cash out for this wallet get the free network fee right now? A look only: nothing is sent or saved.
 * GET /v1/network-fee uses it so the SDK goes on to create the cash out (which sends the CELO) instead of stopping at
 * "not enough CELO". Says no whenever unsure (a fee still waiting to be used, the daily cap, a low tank, a read error).
 */
export async function canCoverPartnerFee(env: CashOutFeeEnv & { PARTNER_FEE_ENABLED?: string }, wallet: string, deps: TankDeps | null = liveDeps(env)): Promise<boolean> {
  if (env.PARTNER_FEE_ENABLED !== 'true' || env.CASHOUT_FEE_ENABLED !== 'true' || !deps) return false;
  if (!cashOutFeeOpen(env, deps.now()) || !/^0x[0-9a-f]{40}$/i.test(wallet)) return false;
  try {
    const w = wallet.toLowerCase();
    const person = await personOf(deps, w);
    if (!person) return false;
    if (await env.ORDER_STORE.get(`cashfee:wait:${person}`)) return false;
    const minG = BigInt(Math.max(0, Math.floor(Number(env.CASHOUT_FEE_MIN_G ?? '5000') || 0))) * WEI;
    if ((await gOf(deps, w)) < minG) return false;
    const day = new Date(deps.now()).toISOString().slice(0, 10);
    const used = Number((await env.ORDER_STORE.get(`cashfee:day:${day}`)) ?? '0') || 0;
    const capRaw = Number(env.CASHOUT_FEE_DAILY_CAP ?? '80');
    if (used >= (Number.isFinite(capRaw) && capRaw > 0 ? capRaw : 80)) return false;
    const max = celoToWei(env.CASHOUT_FEE_MAX_CELO, '0.8');
    const need = (CASHOUT_GAS_LIMIT * (await gasPrice(deps)) * 3n) / 2n + EXTRA_WEI;
    const target = need > max ? max : need;
    // The cap can leave a wallet a little short; then we can't really cover it, so say no
    if (target < need - EXTRA_WEI) return false;
    const reserve = celoToWei(env.VOTE_TANK_RESERVE_CELO, '0.3');
    return (await balanceOf(deps, deps.tank.address)) >= target + reserve;
  } catch {
    return false;
  }
}

/** Steps 2 and 3, shared by the app (after its signature check) and partner cash outs. */
async function topUpCashOutFee(env: CashOutFeeEnv, wallet: string, deps: TankDeps, cashedOutSince: CashedOutSince): Promise<CashOutFeeResult> {
  let person: string | null;
  let have: bigint;
  let target: bigint;
  try {
    // 2. Verified, holds enough G$ to cash out, and short of CELO
    person = await personOf(deps, wallet);
    if (!person) return { ok: false, reason: 'not_verified' };
    const minG = BigInt(Math.max(0, Math.floor(Number(env.CASHOUT_FEE_MIN_G ?? '5000') || 0))) * WEI;
    if ((await gOf(deps, wallet)) < minG) return { ok: false, reason: 'low_balance' };
    const max = celoToWei(env.CASHOUT_FEE_MAX_CELO, '0.8');
    const need = (CASHOUT_GAS_LIMIT * (await gasPrice(deps)) * 3n) / 2n + EXTRA_WEI;
    target = need > max ? max : need;
    have = await balanceOf(deps, wallet);
  } catch (e) {
    console.error('[cashout-fee] chain read failed:', (e as Error)?.message);
    return { ok: false, reason: 'error' };
  }
  if (have >= target) return { ok: true, status: 'enough' };
  const amount = target - have;

  // 3. Same lock as the vote fee: it is the same wallet, so one send at a time
  let lock;
  try {
    lock = await claimLock(env, 'vote-tank', 60_000);
  } catch {
    return { ok: false, reason: 'error' };
  }
  if (!lock.ok) return { ok: false, reason: 'busy' };
  // No limit on how often (founder, 15 and 22 Dec 2026), but each fee must be used for a cash out before the next one
  // (security audit 22 Dec 2026: otherwise one person with 5,000 G$ could take it again and again and empty the tank
  // that also pays vote and send fees). After a fee, the next one waits until that person's G$ reaches the cash out
  // router. If they never cash out, the wait ends after a day.
  const day = new Date(deps.now()).toISOString().slice(0, 10);
  const markerKey = `cashfee:${person}:${deps.now()}`;
  const waitKey = `cashfee:wait:${person}`;
  let markerWritten = false;
  try {
    const waitRaw = await env.ORDER_STORE.get(waitKey);
    if (waitRaw) {
      let w: { wallet?: string; at?: number } = {};
      try {
        w = JSON.parse(waitRaw) as typeof w;
      } catch {
        w = {};
      }
      const since = Number(w.at) || 0;
      const wallets = [...new Set([String(w.wallet ?? '').toLowerCase(), wallet].filter((x) => /^0x[0-9a-f]{40}$/.test(x)))];
      let used = false;
      let unknown = false;
      for (const x of wallets) {
        const r = await cashedOutSince(x, since);
        if (r === true) used = true;
        if (r === null) unknown = true;
      }
      if (!used) return { ok: false, reason: unknown ? 'busy' : 'already' };
    }
    const dayKey = `cashfee:day:${day}`;
    const used = Number((await env.ORDER_STORE.get(dayKey)) ?? '0') || 0;
    const capRaw = Number(env.CASHOUT_FEE_DAILY_CAP ?? '80');
    const cap = Number.isFinite(capRaw) && capRaw > 0 ? capRaw : 80;
    if (used >= cap) return { ok: false, reason: 'empty' };

    const reserve = celoToWei(env.VOTE_TANK_RESERVE_CELO, '0.3');
    if ((await balanceOf(deps, deps.tank.address)) < amount + reserve) {
      console.error('[cashout-fee] tank is low: fees paused');
      return { ok: false, reason: 'empty' };
    }

    // Mark first, so a request that slips past cannot be paid twice; undone below if the send fails
    await env.ORDER_STORE.put(markerKey, JSON.stringify({ at: deps.now(), wallet }), { expirationTtl: 400 * 86400 });
    markerWritten = true;
    const hash = await deps.tank.send(wallet, amount);
    await env.ORDER_STORE.put(markerKey, JSON.stringify({ at: deps.now(), wallet, hash, celo: toCelo(amount) }), { expirationTtl: 400 * 86400 });
    await env.ORDER_STORE.put(dayKey, String(used + 1), { expirationTtl: DAY_SECONDS });
    await env.ORDER_STORE.put(waitKey, JSON.stringify({ wallet, at: deps.now() }), { expirationTtl: DAY_SECONDS });
    return { ok: true, status: 'sent', hash, amountCelo: toCelo(amount) };
  } catch (e) {
    if (markerWritten) await env.ORDER_STORE.delete(markerKey).catch(() => undefined);
    console.error('[cashout-fee] send failed:', (e as Error)?.name);
    return { ok: false, reason: 'error' };
  } finally {
    await lock.release();
  }
}

export const cashOutFeeStatus = (r: CashOutFeeResult): number => (r.ok ? 200 : r.reason === 'error' ? 502 : r.reason === 'busy' ? 503 : r.reason === 'bad_signature' ? 400 : 200);
