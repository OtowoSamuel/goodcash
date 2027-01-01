// The founder's view of invites (board "Invites, founder's view" draft 1, approved 1 Jan 2027): how many friends reached
// each step, how many stopped there, who they are, and what went wrong. Two ways in, both only for the founder:
//  - "/invites" in a private chat with the Telegram bot (telegram.ts checks the sender)
//  - goodcash.xyz/invites, opened from the button under that message. The page itself holds nothing. Every request carries
//    the sign-in data Telegram gives the page, and the server answers only when it is genuine, recent and the founder's.
//  - goodcash.xyz/referrals, the same data per inviter (board "goodcash.xyz/referrals", 1 Jan 2027), opened from the second
//    button, or on a laptop with a private link the bot makes for the founder ("/invites link"). Only the newest link
//    works, for LINK_DAYS, and only its fingerprint is stored.
//
// "Stopped" means STOP_DAYS without reaching a next step. Before that they are still going.

import { CLAIM_WALLET_PREFIX, parseClaimWallet, type ClaimWallet } from './claimRecord';
import { firstBonusRules } from './firstBonus';
import { fastInviters, HOLD_DAYS, INVITE_G, inviteCommand, inviteMoney, inviteState, type InviteEnv, type InviteMoney, type InviteState, type Pay } from './invite';
import { INVS, listMeta, type StepError } from './inviteSteps';
import type { Payer } from './referral';
import { REFERRALS_PAGE } from './telegram';

const DAY = 86_400_000;
export const STOP_DAYS = 2;
const PAGE = 30;
const SIGNED_FOR_MS = 12 * 3600_000;

// --- Is it the founder? ---------------------------------------------------------------------------------------

const bytes = (s: string) => new TextEncoder().encode(s) as Uint8Array<ArrayBuffer>;
async function hmac(key: Uint8Array<ArrayBuffer>, text: string): Promise<Uint8Array<ArrayBuffer>> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, bytes(text)));
}

/** Checks Telegram's own signature on the page's sign-in data (core.telegram.org/bots/webapps), its age, and whose it is */
export async function isFounder(header: string | null, env: { TELEGRAM_BOT_TOKEN?: string; TELEGRAM_OWNER_ID?: string }, now = Date.now()): Promise<boolean> {
  const token = env.TELEGRAM_BOT_TOKEN;
  const owner = env.TELEGRAM_OWNER_ID;
  if (!token || !owner || !header?.startsWith('tma ') || header.length > 5000) return false;
  try {
    const data = new URLSearchParams(header.slice(4));
    const given = data.get('hash') ?? '';
    if (!/^[0-9a-f]{64}$/.test(given)) return false;
    data.delete('hash');
    const text = [...data].map(([k, v]) => `${k}=${v}`).sort().join('\n');
    const want = [...(await hmac(await hmac(bytes('WebAppData'), token), text))].map((b) => b.toString(16).padStart(2, '0')).join('');
    let diff = 0;
    for (let i = 0; i < 64; i++) diff |= want.charCodeAt(i) ^ given.charCodeAt(i);
    if (diff !== 0) return false;
    const at = Number(data.get('auth_date')) * 1000;
    if (!Number.isFinite(at) || at > now + 5 * 60_000 || now - at > SIGNED_FOR_MS) return false;
    return String((JSON.parse(data.get('user') ?? '{}') as { id?: unknown }).id) === owner;
  } catch {
    return false;
  }
}

// --- The private link for a laptop ------------------------------------------------------------------------------

export const LINK_DAYS = 7;
const LINK_KEY = 'inv:link';
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
const fingerprint = async (code: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes(code))));

/** A new link. The one before it stops working. The code sits after "#", so it is never sent when the page is opened. */
export async function makeFounderLink(store: InviteEnv['ORDER_STORE'], now = Date.now()): Promise<string> {
  const code = hex(crypto.getRandomValues(new Uint8Array(32)));
  await store.put(LINK_KEY, JSON.stringify({ f: await fingerprint(code), until: now + LINK_DAYS * DAY }), { expirationTtl: LINK_DAYS * 86_400 });
  return `${REFERRALS_PAGE}#k=${code}`;
}

/** Checks the code of the private link, sent by the page as "Authorization: link <code>" */
export async function hasFounderLink(header: string | null, store: InviteEnv['ORDER_STORE'], now = Date.now()): Promise<boolean> {
  const code = /^link ([0-9a-f]{64})$/.exec(header ?? '')?.[1];
  if (!code) return false;
  try {
    const saved = JSON.parse((await store.get(LINK_KEY)) ?? 'null') as { f?: string; until?: number } | null;
    return !!saved?.f && typeof saved.until === 'number' && now < saved.until && saved.f === (await fingerprint(code));
  } catch {
    return false;
  }
}

// --- Where each friend is ---------------------------------------------------------------------------------------

interface Step { key: string; name: string; /** "16 before verifying" */ before: string }
/** Every step in order. The number of claim days follows the bonus rules */
export const stepsFor = (need: number): Step[] => [
  { key: 'link', name: 'Opened an invite link', before: 'before signing in' },
  { key: 'in', name: 'Signed in', before: 'before accepting' },
  { key: 'acc', name: 'Accepted the invite', before: 'before verifying' },
  { key: 'ver', name: 'Verified', before: 'before their first claim' },
  ...Array.from({ length: need }, (_, i) => ({ key: `c${i + 1}`, name: `Claimed ${i + 1} day${i ? 's' : ''}`, before: i + 1 === need ? 'before Join us' : `after ${i + 1} day${i ? 's' : ''}` })),
  { key: 'join', name: 'Joined us', before: 'before adding a bank' },
  { key: 'bank', name: 'Added a bank', before: 'before the bonus' },
  { key: 'bonus', name: 'Got the bonus', before: '' },
];

const WHY: Record<string, [string, string]> = {
  'join:already_used': ['Not a new person', 'They cashed out, added G$ or claimed in GoodCash before.'],
  'join:already_verified': ['Not a new person', 'They used GoodCash before.'],
  'join:self': ['Their own second wallet', 'The invite came from the same person.'],
  'join:ended': ['Invites were closed', 'The pot or the bonuses were used up, or you had stopped invites.'],
  'join:blocked': ['The inviter is blocked', 'This invite link no longer works.'],
  'join:bad_signature': ['The signature did not work', 'Their wallet sent a signature we could not accept.'],
  'join:cancelled': ['Cancelled in their wallet', 'They tapped Accept, then said no in the wallet.'],
  'join:no_answer': ['Their wallet did not answer', 'They tapped Accept and the wallet never replied.'],
  'claim:cancelled': ['Cancelled in their wallet', 'They tapped Claim, then said no in the wallet.'],
  'claim:no_gas': ['No CELO for the network fee', 'GoodDollar did not send the fee, so the claim could not start.'],
  'claim:failed': ['Claim did not go through', 'The wallet or the network gave an error.'],
  'ask:not_verified': ['Not verified any more', 'GoodDollar says they must verify again.'],
  'ask:used_before': ['Cashed out or added G$ before', 'The bonus is only for a first cash out.'],
  'ask:already': ['Already got a bonus', 'Each person can get one bonus.'],
  'ask:bad_bank': ['Bank details were not accepted', 'The bank account could not be checked.'],
  'ask:bank_used': ['Bank already used for a bonus', 'Each bank account can get one bonus.'],
  'ask:full': ['No bonus places left', 'All the bonus places are taken.'],
  'ask:enough': ['Already has enough G$ to cash out', 'The bonus is only for people who are short.'],
  'ask:low_balance': ['Needs more than the bonus limit', 'They have too few G$ for the bonus to cover the rest.'],
  'ask:empty': ['The bonus wallet was low', 'There was not enough G$ or CELO to send it.'],
  'ask:busy': ['We were busy', 'Another bonus was being sent at that moment.'],
  'end:unverified': ['Ran out of time to verify', 'Their place went back to the pot.'],
  'end:expired': ['Ran out of time', `They did not finish within ${HOLD_DAYS} days.`],
  'end:counted_before': ['This person already counted', 'They finished before with another wallet or invite.'],
  'end:self': ['Their own second wallet', 'The invite came from the same person.'],
  'end:bonus_before': ['Got a bonus before accepting', 'So this invite could not count.'],
};
const SERVER_ERROR: [string, string] = ['Something failed on our side', 'Worth a look if it happens often.'];
const PLACE: Record<string, string> = { join: 'Accepting the invite', claim: 'Claiming', ask: 'Getting the bonus', end: 'Lost their place' };

interface Reason { text: string; detail: string; where: string; at: number; tries: number; kind: string }
export interface Person {
  w: string; inviter: string; startAt: number; /** index in stepsFor */ stage: number; lastAt: number; stopped: boolean; done: boolean;
  days: number; reason: Reason | null; tapped: boolean; /** Their place went back to the pot */ lost: boolean;
  at: { link?: number; in?: number; acc?: number; ver?: number; claim?: number; join?: number; bank?: number; bonus?: number };
}
export interface People { need: number; people: Person[]; /** Times of links opened by phones that never signed in */ links: number[]; pays: Array<[string, Pay]> }

type Meta = { at: number; i?: string; l?: string; la?: number; r?: string; c?: number };

export async function readPeople(env: InviteEnv, now: number): Promise<People> {
  const store = env.ORDER_STORE;
  const need = firstBonusRules(env, now)?.days ?? 3;
  const steps = stepsFor(need);
  const idx = (k: string) => steps.findIndex((s) => s.key === k);
  const [mine, bonusSteps, pays, claimList] = await Promise.all([listMeta<Meta>(store, INVS), listMeta<Meta>(store, 'fbstep:'), listMeta<Pay>(store, 'inv:pay:'), listMeta<ClaimWallet>(store, CLAIM_WALLET_PREFIX)]);
  const m = new Map(mine);
  const fb = new Map(bonusSteps);
  const claimsOf = new Map(claimList);
  const payOf = new Map(pays.map(([, p]) => [p.f, p]));
  const wallets = new Set<string>();
  for (const k of m.keys()) if (k.startsWith('in:') || k.startsWith('acc:')) wallets.add(k.slice(k.indexOf(':') + 1));
  // Anyone counted always shows, even if a step was missed on the way
  for (const f of payOf.keys()) wallets.add(f);

  const used = new Set<string>();
  const people = await Promise.all([...wallets].map(async (w): Promise<Person> => {
    const inn = m.get(`in:${w}`);
    const acc = m.get(`acc:${w}`);
    const ver = m.get(`ver:${w}`);
    const end = m.get(`end:${w}`);
    const pay = payOf.get(w);
    const ask = fb.get(`${w}:ask`);
    if (inn?.l) used.add(inn.l);
    // Claims saved before this view existed have no details in the list: read those one by one
    const claims = claimsOf.get(w) ?? (acc || pay ? parseClaimWallet(await store.get(`${CLAIM_WALLET_PREFIX}${w}`)) : null);
    const days = Math.min(claims?.n ?? 0, need);
    const at: Person['at'] = { link: inn?.la, in: inn?.at ?? acc?.at ?? pay?.at, acc: acc?.at ?? pay?.at };
    let stage = idx('in');
    if (at.acc) {
      stage = idx('acc');
      at.ver = ver?.at;
      if (days > 0) {
        at.ver = Math.min(ver?.at ?? Infinity, Math.max(claims!.first, at.acc));
        at.claim = claims!.last;
      }
      if (at.ver) stage = idx('ver') + days;
      if (days >= need) {
        at.bank = fb.get(`${w}:bank`)?.at;
        at.join = fb.get(`${w}:join`)?.at ?? at.bank;
        if (at.join) stage = idx('join');
        if (at.bank) stage = idx('bank');
      }
      // The bonus counts when it was paid after they accepted
      at.bonus = ask?.r === 'paid' && ask.at >= at.acc ? ask.at : pay?.at;
      if (at.bonus) stage = idx('bonus');
    }
    const done = stage === idx('bonus');
    const lastAt = Math.max(...[at.in, at.acc, at.ver, at.claim, at.join, at.bank, at.bonus].map((x) => x ?? 0));

    // The newest thing that went wrong at the step they are on. Errors they already got past do not matter
    const err = stage === idx('in') ? m.get(`err:${w}:join`) : stage >= idx('ver') && stage < idx('ver') + need ? m.get(`err:${w}:claim`) : ask?.r !== 'paid' && stage >= idx('ver') + need ? ask : undefined;
    const kind = stage === idx('in') ? 'join' : stage < idx('ver') + need ? 'claim' : 'ask';
    const say = (k: string, r: string, when: number, tries = 1): Reason => {
      const [text, detail] = WHY[`${k}:${r}`] ?? SERVER_ERROR;
      return { text, detail, where: PLACE[k], at: when, tries, kind: k };
    };
    let reason: Reason | null = null;
    if (!done) {
      if (err?.r && (kind !== 'claim' || err.at >= (at.claim ?? 0))) reason = say(kind, err.r, err.at, err.c ?? 1);
      else if (end?.r) reason = say('end', end.r, end.at);
      else if (at.acc && now - at.acc > HOLD_DAYS * DAY) reason = say('end', 'expired', at.acc + HOLD_DAYS * DAY);
    }
    const lost = !done && (!!end?.r || (!!at.acc && now - at.acc > HOLD_DAYS * DAY));
    return { w, lost, inviter: acc?.i ?? inn?.i ?? pay?.to ?? '', startAt: at.link ?? at.in ?? lastAt, stage, lastAt, done, stopped: !done && now - lastAt >= STOP_DAYS * DAY, days, reason, tapped: m.has(`tap:${w}`), at };
  }));
  const links = [...m].filter(([k]) => k.startsWith('link:') && !used.has(k.slice(5))).map(([, v]) => v.at);
  return { need, people, links, pays };
}

// --- The counts ---------------------------------------------------------------------------------------------------

export type Range = 'all' | '7d' | 'today';
const since = (range: Range, now: number) => (range === 'all' ? 0 : range === '7d' ? now - 7 * DAY : Math.floor((now + 3600_000) / DAY) * DAY - 3600_000); // today starts at midnight in Lagos

export interface Overview {
  state: InviteState; stoppedByYou: boolean;
  joined: number; bonus: number; going: number; stopped: number;
  steps: Array<{ key: string; name: string; before: string; reached: number; stopped: number; going: number }>;
  /** The step after joining where most people stop, or null while nobody has */
  worst: string | null;
  why: Array<{ text: string; where: string; count: number }>; noError: number;
  money: Omit<InviteMoney, 'look'>; look: number;
}

export function count(all: People, range: Range, now: number): Omit<Overview, 'state' | 'stoppedByYou' | 'money' | 'look'> {
  const from = since(range, now);
  const people = all.people.filter((p) => p.startAt >= from);
  const links = all.links.filter((at) => at >= from).length;
  const defs = stepsFor(all.need);
  const steps = defs.map((s, i) => {
    const here = people.filter((p) => p.stage === i && !p.done);
    const stopped = i === 0 ? links : here.filter((p) => p.stopped).length;
    return { ...s, reached: i === 0 ? people.length + links : people.filter((p) => p.stage >= i).length, stopped, going: i === 0 ? 0 : here.length - stopped };
  });
  const after = steps.slice(2);
  const top = after.reduce((a, b) => (b.stopped > a.stopped ? b : a));
  const why = new Map<string, { text: string; where: string; count: number }>();
  let noError = 0;
  for (const p of people.filter((x) => x.stopped)) {
    if (!p.reason) { noError++; continue; }
    const k = `${p.reason.text}|${p.reason.where}`;
    const row = why.get(k) ?? { text: p.reason.text, where: p.reason.where, count: 0 };
    row.count++;
    why.set(k, row);
  }
  const sum = (k: 'stopped' | 'going') => after.reduce((t, s) => t + s[k], 0);
  return {
    joined: steps[2].reached, bonus: steps[steps.length - 1].reached, going: sum('going'), stopped: sum('stopped'),
    steps, worst: top.stopped ? top.key : null, why: [...why.values()].sort((a, b) => b.count - a.count || a.text.localeCompare(b.text)), noError,
  };
}

// --- The page -----------------------------------------------------------------------------------------------------

export interface Who { name: string | null; avatar: number }
type ProfileOf = (wallet: string) => Promise<Who>;
const nobody: Who = { name: null, avatar: 0 };

export interface Row extends Who { w: string; stopped: boolean; done: boolean; lastAt: number; note: string }
export interface PersonView extends Who {
  inviter: Who; stopped: boolean; done: boolean; lastAt: number; startAt: number;
  reason: { text: string; detail: string; tries: number } | null;
  rows: Array<{ key: string; name: string; at: number | null; bad?: boolean }>;
}

// Per inviter: who brings friends, how far each friend got, and what the inviter earned or may still earn

export interface InviterRow extends Who { w: string; friends: number; finished: number; earned: number; sent: number; toCome: number; since: number }
export interface FriendRow extends Who { /** 0 to 6: accept, verify, claim, join us, bank, bonus */ step: number; days: number; state: 'sent' | 'due' | 'look' | 'done' | 'lost' | 'stopped' | 'going'; lastAt: number; note: string | null; g: number; counts: boolean }

const friendStep = (p: Person, need: number): number => {
  const key = stepsFor(need)[p.stage].key;
  return key === 'bonus' ? 6 : key === 'bank' ? 5 : key === 'join' ? 4 : p.days >= need && p.at.acc ? 3 : p.at.ver ? 2 : p.at.acc ? 1 : 0;
};

/** Earned comes from the saved rewards. "To come" is a friend who accepted, kept their place and has no reward saved yet */
function inviterRows(all: People): Map<string, Omit<InviterRow, keyof Who>> {
  const rows = new Map<string, Omit<InviterRow, keyof Who>>();
  const payOf = new Map(all.pays.map(([, p]) => [p.f, p]));
  for (const p of all.people) {
    const pay = payOf.get(p.w);
    const w = pay?.to ?? p.inviter;
    if (!w) continue;
    const r = rows.get(w) ?? { w, friends: 0, finished: 0, earned: 0, sent: 0, toCome: 0, since: Infinity };
    r.friends++;
    if (p.done) r.finished++;
    if (pay) {
      r.earned += pay.g;
      if (pay.s === 'paid') r.sent += pay.g;
    } else if (p.at.acc && !p.lost) r.toCome += INVITE_G;
    r.since = Math.min(r.since, p.startAt);
    rows.set(w, r);
  }
  return rows;
}

/** POST /invite/founder { view: 'inviters', from? } or { inviter: wallet, from? } */
async function inviterData(env: InviteEnv, payer: Pick<Payer, 'gBalance'> | null, b: { inviter?: unknown; from?: unknown }, who: (w: string) => Promise<Who>, now: number): Promise<unknown> {
  const all = await readPeople(env, now);
  const from = Number.isSafeInteger(b.from) && (b.from as number) > 0 ? (b.from as number) : 0;
  const rows = [...inviterRows(all).values()].sort((x, y) => y.earned - x.earned || y.toCome - x.toCome || y.friends - x.friends || x.since - y.since);
  if (b.inviter === undefined) {
    const o = await overview(env, payer, all, 'all', now);
    return {
      state: o.state, stoppedByYou: o.stoppedByYou, money: o.money, look: o.look, wallet: o.wallet, total: rows.length,
      friends: rows.reduce((t, r) => t + r.friends, 0), toCome: rows.reduce((t, r) => t + r.toCome, 0),
      rows: await Promise.all(rows.slice(from, from + PAGE).map(async (r): Promise<InviterRow> => ({ ...(await who(r.w)), ...r }))),
    };
  }
  const row = typeof b.inviter === 'string' ? rows.find((r) => r.w === (b.inviter as string).toLowerCase()) : undefined;
  if (!row) return null;
  const payOf = new Map(all.pays.map(([, p]) => [p.f, p]));
  // Furthest first, and the newest first among friends on the same step
  const mine = all.people.filter((p) => (payOf.get(p.w)?.to ?? p.inviter) === row.w).sort((x, y) => Number(x.lost) - Number(y.lost) || y.stage - x.stage || y.lastAt - x.lastAt);
  const friends = await Promise.all(mine.slice(from, from + PAGE).map(async (p): Promise<FriendRow> => {
    const pay = payOf.get(p.w);
    const state = pay ? (pay.s === 'paid' ? 'sent' : pay.s === 'pending' ? 'due' : 'look') : p.lost ? 'lost' : p.done ? 'done' : p.stopped ? 'stopped' : 'going';
    return { ...(await who(p.w)), step: friendStep(p, all.need), days: p.days, state, lastAt: p.lastAt, note: p.done ? null : (p.reason?.text ?? null), g: pay?.g ?? INVITE_G, counts: !!pay || (!!p.at.acc && !p.lost) };
  }));
  return { ...(await who(row.w)), ...row, need: all.need, total: mine.length, rows: friends };
}

/** POST /invite/founder { range?, step?, from?, person? }: the counts, or one step's people, or one person. { view: 'inviters' } or { inviter }: see above. Null when there is nothing. */
export async function founderData(env: InviteEnv, payer: Pick<Payer, 'gBalance'> | null, body: unknown, profileOf: ProfileOf, now = Date.now()): Promise<unknown> {
  const b = (body ?? {}) as { range?: unknown; step?: unknown; from?: unknown; person?: unknown; view?: unknown; inviter?: unknown };
  const who = (w: string) => profileOf(w).catch(() => nobody);
  if (b.view === 'inviters') return inviterData(env, payer, { from: b.from }, who, now);
  if (b.inviter !== undefined) return inviterData(env, payer, b, who, now);
  const range: Range = b.range === '7d' || b.range === 'today' ? b.range : 'all';
  const all = await readPeople(env, now);
  const steps = stepsFor(all.need);

  if (typeof b.person === 'string') {
    const p = all.people.find((x) => x.w === (b.person as string).toLowerCase());
    return p ? personView(p, all.need, await who(p.w), await who(p.inviter)) : null;
  }
  if (typeof b.step === 'string') {
    const i = steps.findIndex((s) => s.key === b.step);
    if (i < 1) return null;
    const start = Number.isSafeInteger(b.from) && (b.from as number) > 0 ? (b.from as number) : 0;
    // Stopped longest first, then those still going
    const here = all.people.filter((p) => p.stage === i && p.startAt >= since(range, now)).sort((x, y) => Number(y.stopped) - Number(x.stopped) || x.lastAt - y.lastAt);
    const payOf = new Map(all.pays.map(([, p]) => [p.f, p]));
    const rows = await Promise.all(here.slice(start, start + PAGE).map(async (p): Promise<Row> => {
      const pay = payOf.get(p.w);
      const note = p.done ? (pay?.s === 'paid' ? 'Reward sent' : pay?.s === 'pending' ? 'Reward to send' : pay ? 'Reward to look at' : 'Reward not counted yet') : (p.reason?.text ?? (p.tapped && steps[i].key === 'acc' ? 'Opened GoodDollar, did not finish' : 'No error seen'));
      return { ...(await who(p.w)), w: p.w, stopped: p.stopped, done: p.done, lastAt: p.lastAt, note };
    }));
    return { total: here.length, stopped: here.filter((p) => p.stopped).length, going: here.filter((p) => !p.stopped && !p.done).length, rows };
  }
  return { ...(await overview(env, payer, all, range, now)) };
}

function personView(p: Person, need: number, me: Who, inviter: Who): PersonView {
  const claimed = p.days > 0 ? `Claimed ${p.days} day${p.days === 1 ? '' : 's'}` : null;
  const rows: PersonView['rows'] = [
    { key: 'link', name: 'Opened the link', at: p.at.link ?? null },
    { key: 'in', name: 'Signed in', at: p.at.in ?? null },
    { key: 'acc', name: 'Accepted the invite', at: p.at.acc ?? null },
    { key: 'ver', name: 'Verified', at: p.at.ver ?? null },
    ...(claimed ? [{ key: 'c1', name: claimed, at: p.at.claim ?? null }] : []),
    ...(p.days < need && !p.done ? [{ key: 'c1', name: `Claimed ${need} days`, at: null }] : []),
    { key: 'join', name: 'Joined us', at: p.at.join ?? null },
    { key: 'bank', name: 'Added a bank', at: p.at.bank ?? null },
    { key: 'bonus', name: 'Got the bonus', at: p.at.bonus ?? null },
    // A step they got past without it being seen is left out, not shown as "Not yet"
  ].filter((r, i, a) => r.at !== null || !a.slice(i + 1).some((x) => x.at !== null));
  if (p.reason) {
    const bad = { join: 'Could not accept', claim: 'Could not claim', ask: 'Bonus refused', end: 'Lost their place' }[p.reason.kind] ?? 'Something went wrong';
    const i = rows.findIndex((r) => r.at === null);
    rows.splice(i < 0 ? rows.length : i, 0, { key: 'bad', name: bad, at: p.reason.at, bad: true });
  }
  return { ...me, inviter, stopped: p.stopped, done: p.done, lastAt: p.lastAt, startAt: p.startAt, reason: p.reason && { text: p.reason.text, detail: p.reason.detail, tries: p.reason.tries }, rows };
}

async function overview(env: InviteEnv, payer: Pick<Payer, 'gBalance'> | null, all: People, range: Range, now: number): Promise<Overview & { wallet: number | null }> {
  const [state, stop, money, wallet] = await Promise.all([inviteState(env, now), env.ORDER_STORE.get('inv:stop'), inviteMoney(env), payer ? payer.gBalance().then((b) => Number(b / 10n ** 18n)).catch(() => null) : null]);
  const { look, ...rest } = money;
  return { state, stoppedByYou: stop !== null, ...count(all, range, now), money: rest, look, wallet };
}

// --- The Telegram message -----------------------------------------------------------------------------------------

const n = (x: number) => Math.round(x).toLocaleString('en-US');
const short = (w: string) => `${w.slice(0, 6)}…${w.slice(-4)}`;

/** Everything "/invites" can answer. Only ever called for the founder. The counts come with a button to the full view. */
export async function invitesReply(env: InviteEnv, payer: Pick<Payer, 'gBalance'> | null, arg: string, now = Date.now()): Promise<{ text: string; button: boolean }> {
  if (/^link$/i.test(arg.trim())) {
    return { text: `Open this on your laptop:\n${await makeFounderLink(env.ORDER_STORE, now)}\n\nIt works for ${LINK_DAYS} days, and the last link you made has stopped working. Anyone who has this link can see the page, so keep it to yourself.`, button: false };
  }
  if (arg.trim()) return { text: await inviteCommand(env, arg, now), button: false };
  const all = await readPeople(env, now);
  const [o, by] = await Promise.all([overview(env, payer, all, 'all', now), listMeta<{ at: number }>(env.ORDER_STORE, 'inv:by:')]);
  const fast = fastInviters(by, now);
  const unsigned = o.steps[0].stopped;
  const text = [
    `Invites: ${o.state === 'off' ? 'not launched' : o.state === 'open' ? 'on' : o.stoppedByYou ? 'stopped by you' : 'run out (the pot or the bonuses are used up)'}`,
    `${n(o.joined)} joined, ${n(o.bonus)} got their bonus`,
    `${n(o.going)} still going, ${n(o.stopped)} stopped`,
    ...(unsigned ? [`${n(unsigned)} opened a link and did not sign in`] : []),
    ...(o.stopped ? ['', 'Where they stopped', ...o.steps.slice(2).filter((s) => s.stopped).map((s) => `${n(s.stopped)} ${s.before}`)] : []),
    '', 'Rewards',
    `Sent ${n(o.money.sent)} G$, to send ${n(o.money.toSend)} G$`,
    `Set aside ${n(o.money.aside)} G$`,
    `Pot ${n(o.money.pot)} G$, ${n(o.money.left)} left`,
    ...(o.wallet === null ? [] : [`In the wallet (it pays bonuses too): ${n(o.wallet)} G$`]),
    ...(o.look ? ['', `${o.look} to look at: a reward may not have gone out.`] : []),
    ...(fast.length ? ['', 'Many friends today:', ...fast.slice(0, 5).map(([w, c]) => `${short(w)}: ${c}`)] : []),
    '', 'For your laptop, send: /invites link', 'Only you see this.',
  ].join('\n');
  return { text, button: true };
}
