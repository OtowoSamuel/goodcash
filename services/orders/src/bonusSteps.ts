// How far each person got with the first cash out bonus (founder, 31 Dec 2026), so we can see where people stop.
//
// The app reports three steps: opened the bonus, finished Join us, added a bank. The server adds the answer itself when
// they ask. The rest is already kept: the payment in fbonus:paid:, and every cash out in stats:logscan.
//
// Each step is its own key, so steps a few seconds apart never overwrite each other. The details sit in the key's
// metadata, so one list call reads them all:
//   fbstep:<wallet>:open | join | bank  -> { at }     the first time only
//   fbstep:<wallet>:ask                 -> { at, r, c }  the last answer ('paid' or the reason it was refused), and how many times they asked
// Only the wallet, the step and the time are kept: no bank, name, X username or email. Gone after 90 days.
// The three app steps are not signed, so they are for counting only. Nothing is ever paid because of them.

import { CLAIM_WALLET_PREFIX, parseClaimWallet } from './claimRecord';
import { firstBonusRules, type FirstBonusEnv, type FirstBonusResult } from './firstBonus';

export const STEP_PREFIX = 'fbstep:';
const APP_STEPS = ['open', 'join', 'bank'] as const;
export type AppStep = (typeof APP_STEPS)[number];
const KEEP_SECONDS = 90 * 86_400;

/** POST /first-bonus/step from the app. Only for a wallet with enough claims, so nobody can fill the storage. */
export async function recordBonusStep(env: FirstBonusEnv, body: unknown, now = Date.now()): Promise<boolean> {
  const b = body as { wallet?: unknown; step?: unknown } | null;
  const step = APP_STEPS.find((s) => s === b?.step);
  if (!step || typeof b?.wallet !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(b.wallet)) return false;
  const rules = firstBonusRules(env, now);
  if (!rules) return false;
  const wallet = b.wallet.toLowerCase();
  const store = env.ORDER_STORE;
  if ((parseClaimWallet(await store.get(`${CLAIM_WALLET_PREFIX}${wallet}`))?.n ?? 0) < rules.days) return false;
  const key = `${STEP_PREFIX}${wallet}:${step}`;
  if ((await store.get(key)) === null) await store.put(key, '1', { expirationTtl: KEEP_SECONDS, metadata: { at: now } });
  return true;
}

/** The answer someone got when they asked. Never throws: a payment must not look failed because this did. */
export async function recordBonusAnswer(env: FirstBonusEnv, address: string, result: FirstBonusResult, now = Date.now()): Promise<void> {
  // Not proven to be this wallet, switched off, or too few claims: not a real try
  if (!result.ok && (result.reason === 'bad_signature' || result.reason === 'off' || result.reason === 'days')) return;
  const key = `${STEP_PREFIX}${address.toLowerCase()}:ask`;
  // The value is how many times they asked
  const before = await Promise.resolve().then(() => env.ORDER_STORE.get(key)).catch(() => null);
  const c = (Number(before) || 0) + 1;
  await env.ORDER_STORE.put(key, String(c), { expirationTtl: KEEP_SECONDS, metadata: { at: now, r: result.ok ? 'paid' : result.reason, c } }).catch(() => console.error('[bonus-steps] answer not saved'));
}
