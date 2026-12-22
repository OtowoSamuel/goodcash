// Free network fee for sending G$ to another wallet (board docs/design/send-free-fee.html, founder 16 Dec 2026).
//
// A G$ send costs about 0.044 CELO (216k gas at about 200 gwei, about N3). A verified person who is short of CELO
// for a send asks once per send and gets just enough, from the same tank as the vote and cash out fees, under the
// same lock (one transaction number at a time) and the same reserve.
//
// Why it is hard to drain:
//  - the person signs a plain message in their own wallet, so nobody can ask on someone else's behalf;
//  - verified with GoodDollar, counted per PERSON (their verified main wallet), so extra wallets add nothing;
//  - the wallet must hold some G$ (a send needs G$), and a wallet that already has enough CELO gets nothing;
//  - at most SEND_FEE_PER_PERSON a day per person (default 5), SEND_FEE_DAILY_CAP a day for everyone (default 200),
//    apart from the cash out fee's own cap, and the tank never goes below its reserve.
// Nothing runs unless SEND_FEE_ENABLED is "true".
import { recoverMessageAddress, type Hex } from 'viem';
import { claimLock } from './lock';
import { G_TOKEN } from './referral';
import { VOTE_CHAIN_ID } from './vote';
import { balanceOf, celoToWei, liveDeps, personOf, toCelo, type TankDeps, type TankEnv } from './voteTank';

export interface SendFeeEnv extends TankEnv {
  SEND_FEE_ENABLED?: string;
  /** Free sends a day for one person (default 5) */
  SEND_FEE_PER_PERSON?: string;
  /** Free sends a day for everyone together (default 200) */
  SEND_FEE_DAILY_CAP?: string;
  /** Most CELO for one send (default 0.2) */
  SEND_FEE_MAX_CELO?: string;
}

export type SendFeeResult =
  | { ok: true; status: 'sent'; hash: string; amountCelo: number }
  | { ok: true; status: 'enough' }
  | { ok: false; reason: 'off' | 'bad_signature' | 'not_verified' | 'no_g' | 'limit' | 'empty' | 'busy' | 'error' };

/** A G$ transfer uses about 216k gas (G$ runs extra checks on every transfer); 300k leaves room. */
const SEND_GAS_LIMIT = 300_000n;
const DAY_SECONDS = 2 * 24 * 60 * 60;
const BALANCE_OF = '0x70a08231';

/** The exact text the person signs. Plain words, no cost, no transaction. */
export function buildSendFeeMessage(address: string, issuedAt: number): string {
  const issuedAtSecond = Math.floor(issuedAt / 1000) * 1000;
  const timestamp = new Date(issuedAtSecond).toISOString().replace(/\.\d{3}Z$/, 'Z');
  return ['Ask GoodCash for the small network fee needed to send G$.', '', `Chain: ${VOTE_CHAIN_ID}`, `Wallet: ${address.toLowerCase()}`, `Issued at: ${timestamp}`].join('\n');
}

const num = (raw: string | undefined, fallback: number) => {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
};

async function hex(deps: TankDeps, method: string, params: unknown[]): Promise<bigint> {
  const r = await deps.rpc(method, params);
  if (typeof r !== 'string' || !/^0x[0-9a-fA-F]+$/.test(r)) throw new Error(`bad ${method}`);
  return BigInt(r);
}

export interface SendFeeInput {
  address: string;
  issuedAt: number;
  signature: string;
}

export async function giveSendFee(env: SendFeeEnv, input: SendFeeInput, deps: TankDeps | null = liveDeps(env)): Promise<SendFeeResult> {
  if (env.SEND_FEE_ENABLED !== 'true' || !deps) return { ok: false, reason: 'off' };

  // 1. Only the owner of the wallet can ask, with a signature made in the last 15 minutes (security audit 22 Dec 2026:
  // an old signature could be sent again and again)
  if (!/^0x[0-9a-fA-F]{130}$/.test(input.signature)) return { ok: false, reason: 'bad_signature' };
  if (!Number.isFinite(input.issuedAt) || Math.abs(deps.now() - input.issuedAt) > 15 * 60_000) return { ok: false, reason: 'bad_signature' };
  try {
    const signer = await recoverMessageAddress({ message: buildSendFeeMessage(input.address, input.issuedAt), signature: input.signature as Hex });
    if (signer.toLowerCase() !== input.address.toLowerCase()) return { ok: false, reason: 'bad_signature' };
  } catch {
    return { ok: false, reason: 'bad_signature' };
  }

  const wallet = input.address.toLowerCase();
  let person: string | null;
  let have: bigint;
  let target: bigint;
  try {
    // 2. Verified, holds G$ to send, and short of CELO for one send
    person = await personOf(deps, wallet);
    if (!person) return { ok: false, reason: 'not_verified' };
    if ((await hex(deps, 'eth_call', [{ to: G_TOKEN, data: `${BALANCE_OF}${'0'.repeat(24)}${wallet.slice(2)}` }, 'latest'])) < 10n ** 18n) return { ok: false, reason: 'no_g' }; // at least 1 G$ to send
    const need = (SEND_GAS_LIMIT * (await hex(deps, 'eth_gasPrice', [])) * 3n) / 2n;
    const max = celoToWei(env.SEND_FEE_MAX_CELO, '0.2');
    target = need > max ? max : need;
    have = await balanceOf(deps, wallet);
  } catch (e) {
    console.error('[send-fee] chain read failed:', (e as Error)?.message);
    return { ok: false, reason: 'error' };
  }
  if (have >= target) return { ok: true, status: 'enough' };
  const amount = target - have;

  // 3. Same lock as the vote and cash out fees: it is the same wallet, so one send at a time
  let lock;
  try {
    lock = await claimLock(env, 'vote-tank', 60_000);
  } catch {
    return { ok: false, reason: 'error' };
  }
  if (!lock.ok) return { ok: false, reason: 'busy' };
  const day = new Date(deps.now()).toISOString().slice(0, 10);
  const dayKey = `sendfee:day:${day}`;
  const personKey = `sendfee:p:${person}:${day}`;
  try {
    const usedAll = Number((await env.ORDER_STORE.get(dayKey)) ?? '0') || 0;
    if (usedAll >= num(env.SEND_FEE_DAILY_CAP, 200)) return { ok: false, reason: 'empty' };
    const usedMine = Number((await env.ORDER_STORE.get(personKey)) ?? '0') || 0;
    if (usedMine >= num(env.SEND_FEE_PER_PERSON, 5)) return { ok: false, reason: 'limit' };

    const reserve = celoToWei(env.VOTE_TANK_RESERVE_CELO, '0.3');
    if ((await balanceOf(deps, deps.tank.address)) < amount + reserve) {
      console.error('[send-fee] tank is low: fees paused');
      return { ok: false, reason: 'empty' };
    }

    // Count first, so a request that slips past the limits cannot be paid; undone below if the send fails
    await env.ORDER_STORE.put(personKey, String(usedMine + 1), { expirationTtl: DAY_SECONDS });
    await env.ORDER_STORE.put(dayKey, String(usedAll + 1), { expirationTtl: DAY_SECONDS });
    try {
      const hash = await deps.tank.send(wallet, amount);
      await env.ORDER_STORE.put(`sendfee:${person}:${deps.now()}`, JSON.stringify({ at: deps.now(), wallet, hash, celo: toCelo(amount) }), { expirationTtl: 400 * 86400 });
      return { ok: true, status: 'sent', hash, amountCelo: toCelo(amount) };
    } catch (e) {
      await env.ORDER_STORE.put(personKey, String(usedMine), { expirationTtl: DAY_SECONDS }).catch(() => undefined);
      await env.ORDER_STORE.put(dayKey, String(usedAll), { expirationTtl: DAY_SECONDS }).catch(() => undefined);
      console.error('[send-fee] send failed:', (e as Error)?.name);
      return { ok: false, reason: 'error' };
    }
  } catch (e) {
    console.error('[send-fee] failed:', (e as Error)?.name);
    return { ok: false, reason: 'error' };
  } finally {
    await lock.release();
  }
}

export const sendFeeStatus = (r: SendFeeResult): number => (r.ok ? 200 : r.reason === 'error' ? 502 : r.reason === 'busy' ? 503 : r.reason === 'bad_signature' ? 400 : 200);
