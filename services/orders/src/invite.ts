// Invite friends, the round built on the first cash out bonus (board "Invite friends", founder 31 Dec 2026).
//
// An inviter gets INVITE_G for every new friend who claims on 3 days and gets the first cash out bonus (firstBonus.ts).
// There is no limit on friends. The older campaign lives in referral.ts and keeps its own records: nothing is shared.
//
// Rules, all decided here and never by the app:
//  - the friend accepts with a free signature from their own wallet, before they really start using GoodCash;
//  - the friend counts when the bonus was paid to them after they accepted, and Celo shows it arrived. The bonus is
//    already once per person and once per bank account, and needs 3 claims, so an invite is never easier than that;
//  - each person counts once, for one inviter, and never for themselves. The inviter must be GoodDollar-verified;
//  - INVITE_G is set aside in the pot when a friend accepts, and goes back if they do not finish within HOLD_DAYS (or do
//    not verify within VERIFY_DAYS, so empty wallets cannot fill the pot). When the pot is fully set aside, nobody new
//    can join, but everyone who already joined still counts and is still paid.
// Rewards are sent from the referral wallet under the same lock as every other send from it. That wallet also pays the
// bonuses, so when it runs low rewards wait there until it is topped up; none is lost.
//
// Off unless INVITE_ENABLED is "true". The pot and the off switch are in storage, set by the founder in a private chat
// with the Telegram bot ("/invites"), so changing them needs no deploy and they are not public.
//
// Storage (the details sit in each key's metadata, so one list call reads them all):
//   inv:hold:<friend>           -> { i, at }            a friend who accepted and has not finished
//   inv:by:<inviter>:<friend>   -> { at, p?, g? }       the inviter's list; p (person) and g (reward) once they finished
//   inv:pay:<friend's person>   -> Pay                  one reward, so one person can never earn two
//   inv:pot, inv:stop, inv:alert, inv:alerted, inv:cursor, inv:day:<date>

import { CLAIM_WALLET_PREFIX, parseClaimWallet } from './claimRecord';
import { firstBonusRules, PAID_PREFIX, type FirstBonusEnv, type FirstBonusPaid } from './firstBonus';
import { claimLock } from './lock';
import { BLOCKED_INVITERS, buildJoinMessage, DEFAULT_DAILY_G, inviterFrom, listAll, type Chain, type JoinInput, type JoinResult, type Payer, type Store } from './referral';

export interface InviteEnv extends FirstBonusEnv { INVITE_ENABLED?: string }

export const INVITE_G = 2000;
export const HOLD_DAYS = 30;
export const VERIFY_DAYS = 7;
const DAY_MS = 24 * 3600 * 1000;
/** Someone who claimed for the first time longer ago than this already uses GoodCash: not a new friend */
const NEW_FOR_MS = DAY_MS;
const SIGN_MAX_AGE_MS = 10 * 60_000;
const CHECKS_PER_RUN = 40;
const PAYS_PER_RUN = 10;
const RECEIPT_WAIT_MS = 30 * 60_000;
const MIN_PAYER_CELO_WEI = 2n * 10n ** 16n; // 0.02 CELO, as for the other sends
const ROWS = 20;
const FAST_JOINS = 10;
const WEI = 10n ** 18n;

interface Hold { i: string; at: number }
interface By { at: number; p?: string; g?: number }
/** 'sending' or 'check' means the G$ may have gone out: a person looks before anything is sent again */
export interface Pay { to: string; f: string; g: number; at: number; s: 'pending' | 'sending' | 'paid' | 'check'; h?: string; pa?: number; ok?: boolean }

const HOLD = 'inv:hold:';
const BY = 'inv:by:';
const PAY = 'inv:pay:';

async function listMeta<T>(store: Store, prefix: string): Promise<Array<[string, T]>> {
  const out: Array<[string, T]> = [];
  let cursor: string | undefined;
  for (;;) {
    const page = (await store.list<T>({ prefix, limit: 1000, cursor })) as { keys: Array<{ name: string; metadata?: T }>; list_complete?: boolean; cursor?: string };
    for (const k of page.keys) if (k.metadata) out.push([k.name.slice(prefix.length), k.metadata]);
    if (page.list_complete !== false || !page.cursor) return out;
    cursor = page.cursor;
  }
}
const save = (store: Store, key: string, v: object, expirationTtl?: number) => store.put(key, JSON.stringify(v), { metadata: v, ...(expirationTtl ? { expirationTtl } : {}) });
const read = <T>(raw: string | null): T | null => {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
};
const amount = async (store: Store, key: string) => {
  const n = Number((await store.get(key)) ?? '0');
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** 'open': new friends can join. 'over': nobody new, but friends who joined still count. 'off': this round is not running. */
export type InviteState = 'off' | 'open' | 'over';

export async function inviteState(env: InviteEnv, now: number): Promise<InviteState> {
  if (env.INVITE_ENABLED !== 'true') return 'off';
  const store = env.ORDER_STORE;
  if ((await store.get('inv:stop')) !== null) return 'over';
  // A friend who cannot get the bonus can never count, so nothing is promised once bonuses have ended or run out
  const rules = firstBonusRules(env, now);
  if (!rules || (await listAll(store, PAID_PREFIX)).length >= rules.max) return 'over';
  const [pot, holds, pays] = await Promise.all([amount(store, 'inv:pot'), listAll(store, HOLD), listMeta<Pay>(store, PAY)]);
  return holds.length * INVITE_G + pays.reduce((sum, [, p]) => sum + p.g, 0) + INVITE_G <= pot ? 'open' : 'over';
}

/** A friend accepts an invite. Same signed text and answers as the older campaign, so the app needs only one way to ask. */
export async function joinInvite(env: InviteEnv, chain: Chain, input: JoinInput, now = Date.now(), wait: (ms: number) => Promise<unknown> = (ms) => new Promise((r) => setTimeout(r, ms))): Promise<JoinResult & { days?: number }> {
  const store = env.ORDER_STORE;
  const friend = inviterFrom(input.wallet);
  const inviter = inviterFrom(input.ref);
  if (!friend || !inviter) return { ok: false, reason: 'bad_wallet' };
  if (friend === inviter) return { ok: false, reason: 'self' };
  if (BLOCKED_INVITERS.has(inviter)) return { ok: false, reason: 'blocked' };
  const { signature, issuedAt } = input;
  if (typeof signature !== 'string' || !/^0x[0-9a-fA-F]+$/.test(signature) || signature.length > 20_000) return { ok: false, reason: 'bad_signature' };
  if (typeof issuedAt !== 'number' || !Number.isFinite(issuedAt) || issuedAt > now + 2 * 60_000 || now - issuedAt > SIGN_MAX_AGE_MS) return { ok: false, reason: 'bad_signature' };
  try {
    if (!(await chain.verifySignature(friend, buildJoinMessage(friend, inviter, issuedAt), signature))) return { ok: false, reason: 'bad_signature' };
    if ((await store.get(`${HOLD}${friend}`)) !== null) return { ok: false, reason: 'already' };
    // New means: this wallet, and the person's main one, never cashed out or added G$, and did not claim here before today
    const person = await chain.personOf(friend);
    for (const w of new Set([friend, person ?? friend])) {
      const claims = parseClaimWallet(await store.get(`${CLAIM_WALLET_PREFIX}${w}`));
      if ((claims && now - claims.first > NEW_FOR_MS) || (await chain.firstUseAt(w)) !== null) return { ok: false, reason: 'already_used' };
    }
    if (person) {
      if (person === inviter || (await chain.personOf(inviter)) === person) return { ok: false, reason: 'self' };
      if ((await store.get(`${PAID_PREFIX}${person}`)) !== null || (await store.get(`${PAY}${person}`)) !== null) return { ok: false, reason: 'already_used' };
    }
    // One at a time, so friends joining together cannot both take the last place in the pot
    let lock = await claimLock(env, 'invite-join', 15_000);
    for (let i = 0; !lock.ok && i < 8; i++) {
      await wait(400);
      lock = await claimLock(env, 'invite-join', 15_000);
    }
    if (!lock.ok) return { ok: false, reason: 'error' };
    try {
      if ((await store.get(`${HOLD}${friend}`)) !== null) return { ok: false, reason: 'already' };
      if ((await inviteState(env, now)) !== 'open') return { ok: false, reason: 'ended' };
      const ttl = HOLD_DAYS * 24 * 3600;
      await save(store, `${BY}${inviter}:${friend}`, { at: now } satisfies By, ttl);
      await save(store, `${HOLD}${friend}`, { i: inviter, at: now } satisfies Hold, ttl);
    } finally {
      await lock.release();
    }
    return { ok: true, days: firstBonusRules(env, now)?.days };
  } catch (e) {
    console.error('[invite] join failed:', (e as Error)?.name);
    return { ok: false, reason: 'error' };
  }
}

export type HoldOutcome = 'counted' | 'waiting' | 'dropped';

/** Decide one friend. Safe to run again: the reward is keyed by the friend's person. */
export async function checkHold(env: InviteEnv, chain: Chain, landed: (hash: string) => Promise<boolean>, friend: string, hold: Hold, now: number, seen: Set<string>): Promise<HoldOutcome> {
  const store = env.ORDER_STORE;
  const byKey = `${BY}${hold.i}:${friend}`;
  const drop = async (): Promise<HoldOutcome> => {
    await store.delete(byKey);
    await store.delete(`${HOLD}${friend}`);
    return 'dropped';
  };
  const old = now - hold.at > VERIFY_DAYS * DAY_MS;
  // Most friends are still claiming: one storage read is enough to know. After a week every one is looked at properly,
  // which also finds a person who finished with another of their wallets
  const days = parseClaimWallet(await store.get(`${CLAIM_WALLET_PREFIX}${friend}`))?.n ?? 0;
  if (!old && days < (firstBonusRules(env, now)?.days ?? 3)) return 'waiting';
  const person = await chain.personOf(friend);
  if (!person) return old ? drop() : 'waiting';

  const made = read<Pay>(await store.get(`${PAY}${person}`));
  if (made || seen.has(person)) {
    if (made?.f !== friend) return drop();
    // Counted before, but the run stopped before tidying up
    await save(store, byKey, { at: hold.at, p: person, g: made.g } satisfies By);
    await store.delete(`${HOLD}${friend}`);
    return 'counted';
  }
  const bonus = read<FirstBonusPaid>(await store.get(`${PAID_PREFIX}${person}`));
  if (!bonus || bonus.status !== 'paid' || !bonus.hash) return 'waiting';
  if (bonus.at < hold.at) return drop();
  if (!(await landed(bonus.hash))) return 'waiting';
  const inviterPerson = await chain.personOf(hold.i);
  if (!inviterPerson) return 'waiting';
  if (inviterPerson === person) return drop();

  seen.add(person);
  await save(store, `${PAY}${person}`, { to: hold.i, f: friend, g: INVITE_G, at: now, s: 'pending' } satisfies Pay);
  await save(store, byKey, { at: hold.at, p: person, g: INVITE_G } satisfies By);
  await store.delete(`${HOLD}${friend}`);
  return 'counted';
}

export async function checkInvites(env: InviteEnv, chain: Chain, payer: Pick<Payer, 'receipt'> | null, now = Date.now()): Promise<Record<HoldOutcome, number>> {
  const store = env.ORDER_STORE;
  const out: Record<HoldOutcome, number> = { counted: 0, waiting: 0, dropped: 0 };
  // A saved place, so a long list is walked over several runs
  const cursor = (await store.get('inv:cursor')) ?? undefined;
  const page = (await store.list<Hold>({ prefix: HOLD, limit: CHECKS_PER_RUN, cursor })) as { keys: Array<{ name: string; metadata?: Hold }>; list_complete?: boolean; cursor?: string };
  if (page.list_complete === false && page.cursor) await store.put('inv:cursor', page.cursor, { expirationTtl: 24 * 3600 });
  else if (cursor) await store.delete('inv:cursor');
  const seen = new Set<string>();
  const landed = async (hash: string) => (payer ? (await payer.receipt(hash)) === 'success' : false);
  for (const k of page.keys) {
    if (!k.metadata) continue;
    try {
      out[await checkHold(env, chain, landed, k.name.slice(HOLD.length), k.metadata, now, seen)]++;
    } catch (e) {
      out.waiting++;
      console.error('[invite] check failed:', (e as Error)?.name);
    }
  }
  return out;
}

export interface InvitePayResult { paid: number; check: number; skipped?: 'off' | 'busy' | 'low' | 'day_cap' }

/** Sends the rewards that are due. Keeps going after invites stop, so everyone who earned one is paid. */
export async function payInvites(env: InviteEnv, payer: Payer | null, now = Date.now()): Promise<InvitePayResult> {
  if (env.REFERRAL_PAY_ENABLED !== 'true' || !payer) return { paid: 0, check: 0, skipped: 'off' };
  const store = env.ORDER_STORE;
  const all = await listMeta<Pay>(store, PAY);
  const sent = all.filter(([, p]) => p.s === 'paid' && !p.ok && p.h).slice(0, PAYS_PER_RUN);
  const due = all.filter(([, p]) => p.s === 'pending').slice(0, PAYS_PER_RUN);
  if (!sent.length && !due.length) return { paid: 0, check: 0 };
  const lock = await claimLock(env, 'referral-pay', 120_000);
  if (!lock.ok) return { paid: 0, check: 0, skipped: 'busy' };
  let paid = 0;
  let check = 0;
  try {
    for (const [person, p] of sent) {
      const outcome = await payer.receipt(p.h!).catch(() => null);
      if (outcome === 'success') await save(store, `${PAY}${person}`, { ...p, ok: true });
      else if (outcome === 'reverted' || now - (p.pa ?? now) > RECEIPT_WAIT_MS) {
        await save(store, `${PAY}${person}`, { ...p, s: 'check' });
        check++;
        console.error('[invite] a sent reward did not go through, marked for a person to check');
      }
    }
    if (!due.length) return { paid, check };
    const dayKey = `inv:day:${new Date(now).toISOString().slice(0, 10)}`;
    let today = await amount(store, dayKey);
    const capRaw = Number(env.REFERRAL_DAILY_G ?? DEFAULT_DAILY_G);
    const cap = Number.isFinite(capRaw) && capRaw > 0 ? capRaw : DEFAULT_DAILY_G;
    let left = await payer.gBalance();
    const celo = await payer.celoBalance();
    let nonce = await payer.nonce();
    for (const [person] of due) {
      const key = `${PAY}${person}`;
      // Read again: the list can be a little behind, and a reward already being sent must not go out twice
      const p = read<Pay>(await store.get(key));
      if (p?.s !== 'pending') continue;
      if (today + p.g > cap) return { paid, check, skipped: 'day_cap' };
      const wei = BigInt(p.g) * WEI;
      if (left < wei || celo < MIN_PAYER_CELO_WEI) {
        console.error('[invite] the wallet is low: rewards wait until it is topped up');
        return { paid, check, skipped: 'low' };
      }
      // Marked before sending, so a send that fails halfway is never sent twice
      await save(store, key, { ...p, s: 'sending' });
      try {
        const h = await payer.sendG(p.to, wei, nonce);
        nonce++;
        left -= wei;
        await save(store, key, { ...p, s: 'paid', h, pa: now } satisfies Pay);
        today += p.g;
        await store.put(dayKey, String(today), { expirationTtl: 3 * 24 * 3600 });
        paid++;
      } catch (e) {
        await save(store, key, { ...p, s: 'check' });
        console.error('[invite] send failed, marked for a person to check:', (e as Error)?.name);
        return { paid, check: check + 1 };
      }
    }
    return { paid, check };
  } finally {
    await lock.release();
  }
}

// --- What the inviter sees ------------------------------------------------------------------------------------

export interface InviteFriend { name: string | null; avatar: number; days: number; done: boolean; paid: boolean }
export interface InviteView { state: InviteState; rewardG: number; need: number; earnedG: number; done: number; waiting: number; verified: boolean; friends: InviteFriend[] }

/** GET /invite/me?wallet=0x… Names and pictures only: never a friend's wallet. */
export async function inviteView(env: InviteEnv, chain: Pick<Chain, 'personOf'>, wallet: string, profileOf: (wallet: string) => Promise<{ name: string | null; avatar: number }>, now = Date.now()): Promise<InviteView> {
  const state = await inviteState(env, now);
  const need = firstBonusRules(env, now)?.days ?? 3;
  const base: InviteView = { state, rewardG: INVITE_G, need, earnedG: 0, done: 0, waiting: 0, verified: true, friends: [] };
  if (state === 'off') return base;
  const store = env.ORDER_STORE;
  const all = await listMeta<By>(store, `${BY}${wallet.toLowerCase()}:`);
  const done = all.filter(([, b]) => b.p).sort((a, b) => b[1].at - a[1].at);
  const waiting = all.filter(([, b]) => !b.p).sort((a, b) => b[1].at - a[1].at);
  // Friends on the way first when the list is long, since those are the ones to remind
  const shown = [...done.slice(0, Math.max(ROWS - waiting.length, ROWS / 2)), ...waiting].slice(0, ROWS);
  const friends = await Promise.all(shown.map(async ([friend, b]): Promise<InviteFriend> => {
    const [who, claims, pay] = await Promise.all([
      profileOf(friend).catch(() => ({ name: null, avatar: 0 })),
      b.p ? null : store.get(`${CLAIM_WALLET_PREFIX}${friend}`),
      b.p ? store.get(`${PAY}${b.p}`) : null,
    ]);
    return { name: who.name, avatar: who.avatar, days: b.p ? need : Math.min(parseClaimWallet(claims)?.n ?? 0, need), done: !!b.p, paid: read<Pay>(pay)?.s === 'paid' };
  }));
  const verified = await chain.personOf(wallet.toLowerCase()).then((p) => p !== null).catch(() => true);
  return { ...base, earnedG: done.reduce((sum, [, b]) => sum + (b.g ?? 0), 0), done: done.length, waiting: waiting.length, verified, friends };
}

// --- The founder's private chat -------------------------------------------------------------------------------

const n = (x: number) => Math.round(x).toLocaleString('en-US');
const short = (w: string) => `${w.slice(0, 6)}…${w.slice(-4)}`;

/** Inviters with many friends joining in one day, for a person to look at */
export const fastInviters = (by: Array<[string, By]>, now: number): Array<[string, number]> => {
  const count = new Map<string, number>();
  for (const [k, b] of by) if (now - b.at < DAY_MS) count.set(k.split(':')[0], (count.get(k.split(':')[0]) ?? 0) + 1);
  return [...count].filter(([, c]) => c >= FAST_JOINS).sort((a, b) => b[1] - a[1]);
};

/** "/invites", "/invites off", "/invites on", "/invites pot 100000", "/invites alert 50". Only ever called for the founder. */
export async function inviteCommand(env: InviteEnv, payer: Pick<Payer, 'gBalance'> | null, arg: string, now = Date.now()): Promise<string> {
  const store = env.ORDER_STORE;
  const [word = '', value = ''] = arg.trim().toLowerCase().split(/\s+/);
  const num = /^[\d,]+$/.test(value) ? Number(value.replace(/,/g, '')) : NaN;
  if (word === 'off') {
    await store.put('inv:stop', String(now));
    return 'Invites are stopped. Nobody new can join. Friends who already joined still count, and rewards still go out. It can take a minute to show.';
  }
  if (word === 'on') {
    await store.delete('inv:stop');
    return env.INVITE_ENABLED === 'true' ? 'Invites can run again, as long as the pot has room. It can take a minute to show.' : 'The stop is lifted, but invites have not been launched yet.';
  }
  if (word === 'pot' || word === 'alert') {
    if (!Number.isSafeInteger(num)) return `Send a number, for example: /invites ${word} ${word === 'pot' ? '100,000' : '50'}`;
    await store.put(`inv:${word}`, String(num));
    return word === 'pot' ? `The pot is now ${n(num)} G$ in all, enough for ${n(Math.floor(num / INVITE_G))} friends. It is only a limit: keep the G$ in the wallet too.` : `You get a message here when ${n(num)} friends are done.`;
  }
  if (word) return 'Try: /invites, /invites off, /invites on, /invites pot 100,000, /invites alert 50';
  const [state, pot, holds, pays, by, wallet, stopped] = await Promise.all([
    inviteState(env, now), amount(store, 'inv:pot'), listAll(store, HOLD), listMeta<Pay>(store, PAY), listMeta<By>(store, BY),
    payer ? payer.gBalance().then((b) => Number(b / WEI)).catch(() => null) : null, store.get('inv:stop'),
  ]);
  const sum = (s: Pay['s'][]) => pays.filter(([, p]) => s.includes(p.s)).reduce((t, [, p]) => t + p.g, 0);
  const aside = holds.length * INVITE_G;
  const look = pays.filter(([, p]) => p.s === 'check' || p.s === 'sending').length;
  const fast = fastInviters(by, now);
  return [
    `Invites: ${state === 'off' ? 'not launched' : state === 'open' ? 'on' : stopped !== null ? 'stopped by you' : 'run out (the pot or the bonuses are used up)'}`,
    `Friends done: ${n(pays.length)}`,
    `Friends on the way: ${n(holds.length)}`,
    `People inviting: ${n(new Set(by.map(([k]) => k.split(':')[0])).size)}`,
    '',
    `Sent: ${n(sum(['paid']))} G$`,
    `To send: ${n(sum(['pending']))} G$`,
    `Set aside: ${n(aside)} G$`,
    `Pot: ${n(pot)} G$, ${n(Math.max(0, pot - aside - pays.reduce((t, [, p]) => t + p.g, 0)))} left`,
    ...(wallet === null ? [] : [`In the wallet (it pays bonuses too): ${n(wallet)} G$`]),
    ...(look ? ['', `${look} to look at: a reward may not have gone out.`] : []),
    ...(fast.length ? ['', 'Many friends today:', ...fast.slice(0, 5).map(([w, c]) => `${short(w)}: ${c}`)] : []),
    '', 'Only you see this.',
  ].join('\n');
}

/** Messages the founder once when their own number is reached, and once a day per inviter who is growing unusually fast. */
export async function alertInvites(env: InviteEnv, tell: (text: string) => Promise<boolean>, now = Date.now()): Promise<void> {
  if (env.INVITE_ENABLED !== 'true') return;
  const store = env.ORDER_STORE;
  const at = await amount(store, 'inv:alert');
  if (at && (await store.get('inv:alerted')) !== String(at)) {
    const done = (await listAll(store, PAY)).length;
    if (done >= at && (await tell(`${n(done)} invited friends are done. Send /invites to see everything, or /invites off to stop.`))) await store.put('inv:alerted', String(at));
  }
  for (const [w, c] of fastInviters(await listMeta<By>(store, BY), now).slice(0, 5)) {
    const key = `inv:fast:${w}`;
    if ((await store.get(key)) === null && (await tell(`${short(w)} brought ${c} friends in one day. Worth a look.`))) await store.put(key, '1', { expirationTtl: 24 * 3600 });
  }
}
