// Short emails to new people who stopped at a step (founder, 2 Jan 2027).
//
//   face   signed in, never did the GoodDollar face check: 1 hour later, then once more the next day
//   claim  claimed on 1 or 2 of the 3 days and today's G$ is ready: at most 3, one a day
//   again  their first face check ran out (GoodDollar's contract said 30 days on 2 Jan 2027, and can change it): once
//
// A new profile leaves a marker for 45 days (smail:w:<wallet>), so only new people are ever emailed. 'face' and 'claim' stop after 14 days. What they still have
// to do is read fresh just before each email, so whoever did the step gets none. At most one email a day per person, also
// across their wallets. The address is read from Magic, used for that email and never stored or logged: only a keyed
// fingerprint of it is kept, and with "Stop these emails" that fingerprint is kept for good.
// Runs from the 10-minute schedule, 8am to 8pm in Nigeria, and shares its daily limit with the bonus emails (Resend's free
// plan allows 100 a day and payout emails need room). Nothing is sent unless STEP_EMAILS_ENABLED is "true".

import { dailyCap, FONT, STATE_KEY as BONUS_STATE_KEY, type BonusEmailEnv, type BonusEmailState } from './bonusEmail';
import { CLAIM_WALLET_PREFIX, parseClaimWallet } from './claimRecord';
import { bonusIsOpen, firstBonusFor, hasMovedMoney, type FirstBonusState } from './firstBonus';
import { listMeta } from './inviteSteps';
import { claimLock } from './lock';
import { liveChain } from './telegramRemind';
import { faceChecksOf, isZero, rootsOf, type FaceCheck } from './verified';
import { hmacHex } from './v1/webhooks';

export interface StepEmailEnv extends BonusEmailEnv { STEP_EMAILS_ENABLED?: string }

export type StepKind = 'face' | 'claim' | 'again';
export const MARK = 'smail:w:';
const PERSON = 'smail:p:';
const STOP = 'smail:stop:';
export const STEP_STATE_KEY = 'smail:state';
const HOUR = 3_600_000;
const KEEP_MS = 45 * 24 * HOUR;
const NEW_MS = 14 * 24 * HOUR;
const MAX: Record<StepKind, number> = { face: 2, claim: 3, again: 1 };
const PER_RUN = 12;
const LOOK_AT = 300;
const PRINT = /^[0-9a-f]{64}$/;

/** When they came, how many of each email, the last one's time, x: no email address, e: failed look-ups */
export interface Mark { at: number; face?: number; claim?: number; again?: number; last?: number; x?: 1; e?: number }
interface Person { day?: string; face?: number; claim?: number; again?: number }
export interface StepEmailState { day: string; today: number; face: number; claim: number; again: number; noEmail: number; failed: number; stopped?: string }

/** Called when a profile is made. Must never break the profile, so it never throws. */
export async function markNewPerson(kv: Pick<KVNamespace, 'put'>, wallet: string, now: number): Promise<void> {
  const meta: Mark = { at: now };
  await Promise.resolve().then(() => kv.put(`${MARK}${wallet.toLowerCase()}`, '1', { metadata: meta, expirationTtl: KEEP_MS / 1000 })).catch(() => console.error('[step-emails] a new person was not marked'));
}

// --- The words ------------------------------------------------------------------------------------------------

/** bonusG: the most the first cash out bonus can be, or null when this person cannot get it any more */
export interface StepWords { kind: StepKind; days: number; need: number; bonusG: number | null }

export function stepEmail({ kind, days, need, bonusG }: StepWords): { subject: string; title: string; text: string; button: string; fine: string } {
  const g = bonusG === null ? null : `${bonusG.toLocaleString('en-US')} G$`;
  const fine = g ? 'Once per person. While bonuses last.' : '';
  if (kind === 'face') return {
    subject: 'Your free G$ dey wait', title: 'Your free G$ dey wait', button: 'Do my face check', fine,
    text: `One quick face check and you can claim free G$ every day.${g ? ` Claim for ${need} days and get up to ${g} bonus for your first cash out.` : ''}`,
  };
  if (kind === 'claim') return {
    subject: "Today's G$ is ready", title: "Today's G$ is ready", button: 'Claim now', fine,
    text: `You don claim ${days} of ${need} days. Claim today and move closer to your bonus of up to ${g}.`,
  };
  return {
    subject: 'One more face check', title: 'One more face check', button: 'Check again', fine,
    text: `Your first face check don finish. Do it once more and it lasts about 6 months. ${g && days > 0 ? 'Keep your claims and your bonus.' : 'Then you can claim free G$ every day.'}`,
  };
}

const WHY = 'You got this because you signed in to GoodCash with this email.';
export function stepEmailHtml(words: StepWords, stopUrl: string): string {
  const e = stepEmail(words);
  const g = words.bonusG === null ? '' : `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0 0;"><tr><td style="background:#ebe8fe;border-radius:16px;padding:16px 18px;${FONT}color:#1c1434;">
<div style="font-size:14px;font-weight:600;line-height:1.4;color:#5c5670;">First cash out bonus, up to</div>
<div style="font-size:32px;font-weight:800;line-height:1.2;letter-spacing:-0.5px;">${words.bonusG.toLocaleString('en-US')} G$</div>
${words.kind === 'claim' ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px;"><tr>${Array.from({ length: words.need }, (_, i) => `${i ? '<td width="6" style="font-size:0;">&nbsp;</td>' : ''}<td height="8" style="background:${i < words.days ? '#7145d2' : '#ffffff'};border-radius:8px;font-size:0;line-height:8px;">&nbsp;</td>`).join('')}</tr></table>
<div style="font-size:14px;font-weight:600;line-height:1.4;color:#5c5670;margin-top:8px;">${words.days} of ${words.need} days</div>` : ''}</td></tr></table>`;
  return `<!doctype html><html><body style="margin:0;padding:0;background:#f5f4fd;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f4fd;padding:28px 12px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;">
<tr><td style="padding:0 24px 14px;${FONT}font-size:24px;font-weight:800;color:#1c1434;letter-spacing:-0.3px;">GoodCash</td></tr>
<tr><td style="background:#ffffff;border-radius:22px;padding:28px 24px;${FONT}color:#1c1434;">
<div style="font-size:28px;font-weight:800;line-height:1.15;letter-spacing:-0.5px;margin-bottom:12px;">${e.title}</div>
<div style="font-size:16px;line-height:1.5;">${e.text.replace(/ G\$/g, '&nbsp;G$$')}</div>
${g}
<a href="https://goodcash.xyz" style="display:block;margin-top:20px;background:#7145d2;color:#ffffff;text-decoration:none;text-align:center;font-weight:700;font-size:16px;line-height:24px;padding:14px 20px;border-radius:999px;">${e.button}</a>
</td></tr>
<tr><td style="padding:16px 24px 0;${FONT}font-size:12px;line-height:1.6;color:#5c5670;">${e.fine ? `${e.fine}<br>` : ''}${WHY}<br><a href="${stopUrl}" style="color:#5b39a9;">Stop these emails</a></td></tr>
</table></td></tr></table></body></html>`;
}
const textOf = (words: StepWords, stopUrl: string) => {
  const e = stepEmail(words);
  return [e.title, e.text, `${e.button}: https://goodcash.xyz`, e.fine, `GoodCash\n${WHY}\nStop these emails: ${stopUrl}`].filter(Boolean).join('\n\n');
};

// --- Sending --------------------------------------------------------------------------------------------------

export interface StepEmailDeps {
  fetch: typeof fetch;
  now: () => number;
  roots: (wallets: string[]) => Promise<Map<string, string> | null>;
  faceChecks: (wallets: string[]) => Promise<Map<string, FaceCheck> | null>;
  /** Is today's free G$ ready for each wallet? Null when Celo cannot be read */
  claimReady: (wallets: string[]) => Promise<Map<string, boolean> | null>;
  stateOf: (wallet: string) => Promise<FirstBonusState>;
  /** True also when it cannot be told, so no bonus is promised by mistake */
  movedMoney: (wallet: string) => Promise<boolean>;
}
const liveDeps = (env: StepEmailEnv): StepEmailDeps => ({
  fetch: (...a) => fetch(...a),
  now: Date.now,
  roots: (w) => rootsOf(env, w),
  faceChecks: (w) => faceChecksOf(env, w),
  claimReady: async (w) => {
    const m = await liveChain(env.CELO_RPC_URL || 'https://forno.celo.org')(w);
    return m && new Map([...m].map(([k, v]) => [k, v.claimReady]));
  },
  stateOf: (w) => firstBonusFor(env, w, { now: Date.now, roots: (x) => rootsOf(env, x) }),
  movedMoney: (w) => hasMovedMoney(env, w),
});

const parse = <T>(raw: string | null): T | null => {
  try {
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
};
const lagosDay = (t: number) => new Date(t + HOUR).toISOString().slice(0, 10);
const printOf = (env: StepEmailEnv, email: string) => hmacHex(`step-email:${env.REFERRAL_KEY}`, email.trim().toLowerCase());

/** Sends the next few emails. Returns how many went out in this run. */
export async function runStepEmails(env: StepEmailEnv, deps: StepEmailDeps = liveDeps(env)): Promise<{ sent: number; state: StepEmailState | null }> {
  if (env.STEP_EMAILS_ENABLED !== 'true' || !env.MAGIC_SECRET_KEY || !env.RESEND_API_KEY || !env.REFERRAL_KEY) return { sent: 0, state: null };
  const store = env.ORDER_STORE;
  const now = deps.now();
  const hour = new Date(now + HOUR).getUTCHours();
  if (hour < 8 || hour >= 20) return { sent: 0, state: null };
  const s: StepEmailState = { day: '', today: 0, face: 0, claim: 0, again: 0, noEmail: 0, failed: 0, ...(parse<StepEmailState>(await store.get(STEP_STATE_KEY)) ?? {}) };
  const utc = new Date(now).toISOString().slice(0, 10); // Resend counts its days in UTC
  if (s.day !== utc) { s.day = utc; s.today = 0; }
  const bonus = parse<BonusEmailState>(await store.get(BONUS_STATE_KEY));
  const room = () => dailyCap(env) - s.today - (bonus?.day === utc ? bonus.today : 0);
  if (room() <= 0) return { sent: 0, state: s };
  // Never released: it runs out by itself, so two schedules can never send at the same time
  if (!(await claimLock(env, 'step-emails', 120_000)).ok) return { sent: 0, state: s };

  const today = lagosDay(now);
  const waiting = (await listMeta<Mark>(store, MARK)).filter(([, m]) => !m.x && now - m.at >= HOUR && now - m.at < KEEP_MS && (!m.last || lagosDay(m.last) !== today));
  if (!waiting.length) return { sent: 0, state: s };
  // A different part of a long list each run
  const from = waiting.length > LOOK_AT ? (Math.floor(now / 600_000) * LOOK_AT) % waiting.length : 0;
  const look = [...waiting.slice(from), ...waiting.slice(0, from)].slice(0, LOOK_AT);
  const marks = new Map(look);
  const roots = await deps.roots([...marks.keys()]);
  if (!roots) return { sent: 0, state: s };
  const not = [...marks.keys()].filter((w) => isZero(roots.get(w) ?? ''));
  const checks = not.length ? await deps.faceChecks(not) : new Map<string, FaceCheck>();
  if (!checks) return { sent: 0, state: s };
  const left = (w: string, k: StepKind) => (marks.get(w)?.[k] ?? 0) < MAX[k] && (k === 'again' || now - marks.get(w)!.at < NEW_MS);

  const claimers: Array<[string, number]> = [];
  const daysOf = async (w: string) => parseClaimWallet(await store.get(`${CLAIM_WALLET_PREFIX}${w}`))?.n ?? 0;
  for (const w of marks.keys()) {
    const root = roots.get(w);
    if (!root || isZero(root) || !left(w, 'claim')) continue;
    const c = parseClaimWallet(await store.get(`${CLAIM_WALLET_PREFIX}${w}`));
    if (c && c.n > 0 && lagosDay(c.last) !== today) claimers.push([w, c.n]);
  }
  const ready = claimers.length ? await deps.claimReady(claimers.map(([w]) => w)) : new Map<string, boolean>();
  // People closest to the bonus first
  const todo: Array<[string, StepKind]> = [
    ...not.filter((w) => checks.get(w) === 'first' && left(w, 'again')).map((w): [string, StepKind] => [w, 'again']),
    ...claimers.filter(([w]) => ready?.get(w)).sort((a, b) => b[1] - a[1]).map(([w]): [string, StepKind] => [w, 'claim']),
    ...not.filter((w) => checks.get(w) === 'never' && left(w, 'face')).sort((a, b) => (marks.get(a)!.face ?? 0) - (marks.get(b)!.face ?? 0) || marks.get(b)!.at - marks.get(a)!.at).map((w): [string, StepKind] => [w, 'face']),
  ];

  delete s.stopped;
  const rules = await bonusIsOpen(env, now);
  const save = (w: string, m: Mark) => store.put(`${MARK}${w}`, '1', { metadata: m, expirationTtl: Math.max(60, Math.ceil((m.at + KEEP_MS - now) / 1000)) });
  let sent = 0;
  let asked = 0;
  for (const [w, kind] of todo) {
    if (asked >= PER_RUN || room() <= 0) break;
    const m = marks.get(w)!;
    let words: StepWords = { kind, days: 0, need: rules?.days ?? 3, bonusG: rules?.capG ?? null };
    if (kind === 'claim') {
      const st = await deps.stateOf(w);
      if (!rules || st.state !== 'claiming') continue;
      words = { ...words, days: st.days, need: st.need };
    } else if (rules && (await deps.movedMoney(w))) words.bonusG = null;

    if (kind === 'again') words.days = await daysOf(w);

    asked++;
    const u = await deps.fetch(`https://api.toaster.magic.link/v1/admin/user?${new URLSearchParams({ issuer: `did:ethr:${w}`, wallet_type: 'NONE' })}`, {
      headers: { 'X-Magic-Secret-Key': env.MAGIC_SECRET_KEY.trim() },
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    // Key refused or too many requests: stop, and try the same person next time
    if (u && [401, 403, 429].includes(u.status)) { s.stopped = `magic ${u.status}`; break; }
    if (!u || u.status >= 500) {
      // Magic fails for a few wallets every time: give up on one after 3 tries
      const e = (m.e ?? 0) + 1;
      await save(w, e >= 3 ? { ...m, e, x: 1 } : { ...m, e });
      if (e >= 3) s.failed++;
      continue;
    }
    const email = u.ok ? ((await u.json().catch(() => null)) as { email?: unknown } | null)?.email : null;
    if (typeof email !== 'string' || !email.includes('@')) { s.noEmail++; await save(w, { ...m, x: 1 }); continue; }

    const print = await printOf(env, email);
    if ((await store.get(`${STOP}${print}`)) !== null) { await save(w, { ...m, x: 1 }); continue; }
    const person = parse<Person>(await store.get(`${PERSON}${print}`)) ?? {};
    const next: Mark = { ...m, [kind]: (m[kind] ?? 0) + 1, last: now };
    // Their other wallet got one today, or they had all of this kind
    if (person.day === today || (person[kind] ?? 0) >= MAX[kind]) { await save(w, next); continue; }

    const stopUrl = `https://api.goodcash.xyz/email/stop?p=${print}`;
    const r = await deps.fetch('https://api.resend.com/emails', {
      method: 'POST',
      // The same key for the same person and day: if the answer is lost and we ask again, Resend does not send a second one
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `gc-step-${kind}-${today}-${print.slice(0, 40)}` },
      body: JSON.stringify({
        from: env.RESEND_FROM || 'GoodCash <hello@goodcash.xyz>', to: [email], reply_to: 'hello@goodcash.xyz', subject: stepEmail(words).subject, html: stepEmailHtml(words, stopUrl), text: textOf(words, stopUrl),
        headers: { 'List-Unsubscribe': `<${stopUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
      }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    if (!r || [401, 403, 429].includes(r.status) || r.status >= 500) { s.stopped = `resend ${r?.status ?? 'no answer'}`; break; }
    if (r.ok || r.status === 409) {
      await store.put(`${PERSON}${print}`, JSON.stringify({ ...person, day: today, [kind]: (person[kind] ?? 0) + 1 } satisfies Person), { expirationTtl: 60 * 86_400 });
      s[kind]++; s.today++; sent++;
    } else s.failed++;
    await save(w, next);
    // Saved after every email, so a run that is cut short never starts over
    await store.put(STEP_STATE_KEY, JSON.stringify(s));
    await new Promise((res) => setTimeout(res, 550)); // Resend takes 2 a second
  }
  await store.put(STEP_STATE_KEY, JSON.stringify(s));
  if (s.stopped) console.error(`[step-emails] stopped: ${s.stopped}`);
  return { sent, state: s };
}

/**
 * The three emails to one address, once, so the founder can see them in a real inbox while sending is off. The address is
 * put in storage by hand and removed before anything is sent, so it can never repeat.
 */
export const TEST_KEY = 'smail:test';
export async function sendTestEmails(env: StepEmailEnv, fetchFn: typeof fetch = fetch): Promise<number> {
  const email = (await env.ORDER_STORE.get(TEST_KEY))?.trim();
  if (!email) return 0;
  await env.ORDER_STORE.delete(TEST_KEY);
  if (!env.RESEND_API_KEY || !env.REFERRAL_KEY || !email.includes('@')) return 0;
  const print = await printOf(env, email);
  if ((await env.ORDER_STORE.get(`${PERSON}${print}`)) === null) await env.ORDER_STORE.put(`${PERSON}${print}`, '{}', { expirationTtl: 86_400 }); // so its stop link opens
  const stopUrl = `https://api.goodcash.xyz/email/stop?p=${print}`;
  let sent = 0;
  for (const kind of ['face', 'claim', 'again'] as const) {
    const words: StepWords = { kind, days: 1, need: 3, bonusG: 5100 };
    const r = await fetchFn('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.RESEND_FROM || 'GoodCash <hello@goodcash.xyz>', to: [email], reply_to: 'hello@goodcash.xyz', subject: stepEmail(words).subject, html: stepEmailHtml(words, stopUrl), text: textOf(words, stopUrl), headers: { 'List-Unsubscribe': `<${stopUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    if (r?.ok) sent++;
    else console.error(`[step-emails] test ${kind} refused: ${r?.status ?? 'no answer'}`);
    await new Promise((res) => setTimeout(res, 550));
  }
  return sent;
}

// --- Stopping -------------------------------------------------------------------------------------------------

const page = (title: string, line: string, button: string, status = 200) => new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title></head>
<body style="margin:0;background:#f5f4fd;${FONT}color:#1c1434;"><div style="max-width:440px;margin:0 auto;padding:48px 16px;box-sizing:border-box;"><div style="font-size:24px;font-weight:800;padding:0 4px 14px;">GoodCash</div>
<div style="background:#fff;border-radius:22px;padding:28px 24px;"><h1 style="margin:0 0 10px;font-size:26px;line-height:1.2;">${title}</h1><p style="margin:0;font-size:16px;line-height:1.5;">${line}</p>${button}</div></div></body></html>`, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' } });

/**
 * GET and POST /email/stop?p=<fingerprint>. Opening the link only asks, since mail scanners open links by themselves.
 * The fingerprint can only come from one of our emails, and only one we really sent is stored.
 */
export async function handleStopEmail(env: StepEmailEnv, method: string, p: string | null): Promise<Response> {
  const known = !!p && PRINT.test(p) && ((await env.ORDER_STORE.get(`${PERSON}${p}`)) !== null || (await env.ORDER_STORE.get(`${STOP}${p}`)) !== null);
  if (!known) return page('This link is too old', 'Reply STOP to the email and we will stop them for you.', '', 404);
  if (method !== 'POST') return page('Stop these emails?', 'You will still get emails about your own cash outs, if you asked for them.', `<form method="post" style="margin:20px 0 0;"><button style="width:100%;border:0;border-radius:999px;padding:14px 20px;background:#7145d2;color:#fff;font:700 16px/24px Manrope,Arial,sans-serif;cursor:pointer;">Stop these emails</button></form>`);
  await env.ORDER_STORE.put(`${STOP}${p}`, '1');
  return page('Done', 'We will not send you these emails again.', '');
}

/** "/stopmail someone@example.com" from the founder, for people who replied STOP */
export async function stopEmailCommand(env: StepEmailEnv, arg: string): Promise<string> {
  const email = arg.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Send /stopmail and the email address, like this: /stopmail name@example.com';
  if (!env.REFERRAL_KEY) return 'That did not work. Nothing was changed.';
  await env.ORDER_STORE.put(`${STOP}${await printOf(env, email)}`, '1');
  return 'Done. They will not get reminder emails again.';
}
