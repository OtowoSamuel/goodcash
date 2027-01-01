// What is saved about each invited friend, so the founder can see where people stop and why (board "Invites, founder's
// view" draft 1, approved 1 Jan 2027). Read back by inviteFounder.ts.
//
// Saved only while INVITE_ENABLED is "true", and gone after 120 days. No bank, email or X name.
// The details sit in each key's metadata, so one list call reads them all:
//   invs:link:<phone id>       -> { i, at }          an invite link opened. The id is random and made by the app
//   invs:in:<wallet>           -> { i, at, l?, la? } signed in with an invite; l/la is the link they opened, and when
//   invs:acc:<wallet>          -> { i, at }          accepted (the server saw the signature)
//   invs:tap:<wallet>          -> { at }             went to GoodDollar to verify
//   invs:ver:<wallet>          -> { at }             verified, as first seen on Celo
//   invs:err:<wallet>:<step>   -> { at, r, c }       last thing that went wrong (step: join or claim), and how many times
//   invs:end:<wallet>          -> { at, r }          lost their place, and why
// The app's own reports (link, in, tap, err from the app) are not signed: for counting only. Nothing is paid because of them.

import { inviterFrom, type Chain, type JoinResult, type Store } from './referral';

export const INVS = 'invs:';
const KEEP_SECONDS = 120 * 86_400;
const WALLET = /^0x[0-9a-fA-F]{40}$/;
const PHONE = /^[0-9a-f]{16}$/;
/** What the app may say went wrong. Anything else is ignored */
const APP_ERRORS = { join: ['cancelled', 'no_answer'], claim: ['cancelled', 'no_gas', 'failed'] } as const;
const CHECKS_PER_RUN = 20;

export interface StepEnv { ORDER_STORE: Store; INVITE_ENABLED?: string }
export interface StepError { at: number; r: string; c: number }

export async function listMeta<T>(store: Store, prefix: string): Promise<Array<[string, T]>> {
  const out: Array<[string, T]> = [];
  let cursor: string | undefined;
  for (;;) {
    const page = (await store.list<T>({ prefix, limit: 1000, cursor })) as { keys: Array<{ name: string; metadata?: T }>; list_complete?: boolean; cursor?: string };
    for (const k of page.keys) if (k.metadata) out.push([k.name.slice(prefix.length), k.metadata]);
    if (page.list_complete !== false || !page.cursor) return out;
    cursor = page.cursor;
  }
}

const on = (env: StepEnv) => env.INVITE_ENABLED === 'true';
const put = (store: Store, key: string, v: object) => store.put(`${INVS}${key}`, JSON.stringify(v), { metadata: v, expirationTtl: KEEP_SECONDS });
async function get<T>(store: Store, key: string): Promise<T | null> {
  try {
    const raw = await store.get(`${INVS}${key}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

async function saveError(store: Store, wallet: string, step: 'join' | 'claim', r: string, now: number): Promise<boolean> {
  // Only for someone who came with an invite, so nobody can fill the storage
  if ((await get(store, `in:${wallet}`)) === null && (await get(store, `acc:${wallet}`)) === null) return false;
  const key = `err:${wallet}:${step}`;
  await put(store, key, { at: now, r, c: ((await get<StepError>(store, key))?.c ?? 0) + 1 } satisfies StepError);
  return true;
}

/** POST /invite/step from the app: { step: 'link', ref, id } | { step: 'in', wallet, ref, id? } | { step: 'tap', wallet } | { step: 'join'|'claim', wallet, why } */
export async function recordInviteStep(env: StepEnv, body: unknown, now = Date.now()): Promise<boolean> {
  if (!on(env)) return false;
  const store = env.ORDER_STORE;
  const b = (body ?? {}) as Record<string, unknown>;
  const ref = inviterFrom(b.ref);
  const id = typeof b.id === 'string' && PHONE.test(b.id) ? b.id : null;
  if (b.step === 'link') {
    if (!ref || !id) return false;
    if ((await get(store, `link:${id}`)) === null) await put(store, `link:${id}`, { i: ref, at: now });
    return true;
  }
  if (typeof b.wallet !== 'string' || !WALLET.test(b.wallet)) return false;
  const wallet = b.wallet.toLowerCase();
  if (b.step === 'in') {
    if (!ref || ref === wallet) return false;
    if ((await get(store, `in:${wallet}`)) === null) {
      const link = id ? await get<{ at: number }>(store, `link:${id}`) : null;
      await put(store, `in:${wallet}`, { i: ref, at: now, ...(link ? { l: id, la: link.at } : {}) });
    }
    return true;
  }
  if (b.step === 'tap') {
    if ((await get(store, `in:${wallet}`)) === null && (await get(store, `acc:${wallet}`)) === null) return false;
    await put(store, `tap:${wallet}`, { at: now });
    return true;
  }
  if (b.step === 'join' || b.step === 'claim') {
    const why = (APP_ERRORS[b.step] as readonly string[]).find((w) => w === b.why);
    return why ? saveError(store, wallet, b.step, why, now) : false;
  }
  return false;
}

// The rest is called by the server itself. None of it may ever stop an invite or a reward, so none of it throws.

/** Why an invite was refused */
export async function recordJoinRefusal(env: StepEnv, wallet: unknown, result: JoinResult, now = Date.now()): Promise<void> {
  if (!on(env) || result.ok || result.reason === 'already' || result.reason === 'bad_wallet' || typeof wallet !== 'string' || !WALLET.test(wallet)) return;
  await saveError(env.ORDER_STORE, wallet.toLowerCase(), 'join', result.reason, now).catch(() => console.error('[invite] a refusal could not be saved'));
}
export const recordAccepted = (store: Store, wallet: string, inviter: string, now: number): Promise<void> =>
  put(store, `acc:${wallet}`, { i: inviter, at: now }).then(() => store.delete(`${INVS}end:${wallet}`)).catch(() => console.error('[invite] an accepted step could not be saved'));
export const recordLostPlace = (store: Store, wallet: string, r: LostPlace, now: number): Promise<void> =>
  put(store, `end:${wallet}`, { at: now, r }).catch(() => console.error('[invite] a lost place could not be saved'));
export type LostPlace = 'unverified' | 'counted_before' | 'self' | 'bonus_before';

/** Sees who has verified since the last look. A different part of the list each run, so a long one is walked over several. */
export async function checkVerified(env: StepEnv, chain: Pick<Chain, 'personOf'>, now = Date.now()): Promise<number> {
  if (!on(env)) return 0;
  const store = env.ORDER_STORE;
  const all = await listMeta<unknown>(store, INVS);
  const has = new Set(all.map(([k]) => k));
  const open = all.map(([k]) => k).filter((k) => k.startsWith('acc:')).map((k) => k.slice(4)).filter((w) => !has.has(`ver:${w}`) && !has.has(`end:${w}`));
  if (!open.length) return 0;
  const from = (Math.floor(now / 300_000) * CHECKS_PER_RUN) % open.length;
  const some = [...open.slice(from), ...open.slice(0, from)].slice(0, CHECKS_PER_RUN);
  let found = 0;
  for (const w of some) {
    const person = await chain.personOf(w).catch(() => null);
    if (!person) continue;
    await put(store, `ver:${w}`, { at: now });
    found++;
  }
  return found;
}
