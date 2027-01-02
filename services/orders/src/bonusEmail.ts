// One email per person about the first cash out bonus (founder, 31 Dec 2026).
//
// Two kinds: "your bonus is ready" and "one more claim". It goes only to the wallets listed in KV under bemail:queue
// (written by hand, in the order they should be emailed), and only to people who signed in to GoodCash with an email.
// The address is read from Magic, used for that one email and never stored or logged; only a keyed fingerprint of it is
// kept for 60 days, so someone with two wallets gets one email. What GoodCash shows the person at that moment decides
// which email they get, so anyone paid or cashed out in the meantime gets none.
// Runs from the 10-minute schedule, a few wallets at a time, with a daily limit (Resend's free plan allows 100 a day and
// payout emails need room). Nothing runs unless BONUS_EMAILS_ENABLED is "true" and the secret MAGIC_SECRET_KEY is set.

import { firstBonusFor, type FirstBonusEnv, type FirstBonusState } from './firstBonus';
import { claimLock } from './lock';
import { hmacHex } from './v1/webhooks';
import { rootsOf } from './verified';

export interface BonusEmailEnv extends FirstBonusEnv {
  BONUS_EMAILS_ENABLED?: string;
  BONUS_EMAILS_DAILY_CAP?: string; // default 80
  MAGIC_SECRET_KEY?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
}

export const QUEUE_KEY = 'bemail:queue';
export const STATE_KEY = 'bemail:state';
const PERSON_PREFIX = 'bemail:person:';
const PER_RUN = 12;

type Kind = 'ready' | 'claiming';
export interface BonusEmailState { next: number; day: string; today: number; ready: number; claiming: number; noEmail: number; notNow: number; twice: number; failed: number; stopped?: string; doneAt?: number; /** Magic's answer to one look-up outside sending hours: 200 or 404 means the key works */ keyCheck?: number; /** Magic failed for these: tried once more at the end */ again?: string[] }
const FRESH: BonusEmailState = { next: 0, day: '', today: 0, ready: 0, claiming: 0, noEmail: 0, notNow: 0, twice: 0, failed: 0 };

const EMAILS: Record<Kind, { subject: string; title: string; lines: string[] }> = {
  ready: {
    subject: 'Your GoodCash bonus is ready',
    title: 'Your bonus is ready',
    lines: [
      'You have claimed your free G$ for 3 days, so you can now get your first cash out bonus.',
      'Open GoodCash and tap Get it on Home. Follow the steps and add your bank.',
      'We add the rest of the G$ you need, and you cash out to your bank.',
    ],
  },
  claiming: {
    subject: 'One more claim to get your GoodCash bonus',
    title: 'You need one more claim',
    lines: [
      'You have claimed your free G$ for 2 of 3 days. Claim one more time to get your first cash out bonus.',
      'Open GoodCash and tap Claim. When it says "Your bonus is ready", tap Get it and follow the steps.',
      'We add the rest of the G$ you need, and you cash out to your bank.',
    ],
  },
};
const RULES = 'You must be verified with GoodDollar. Once per person. Until 31 January, or when bonuses run out.';
const WHY = "You got this because you signed in to GoodCash with this email. Don't want emails like this? Reply STOP.";
export const FONT = 'font-family:Manrope,Arial,Helvetica,sans-serif;';

const textOf = (k: Kind) => ['Hi,', ...EMAILS[k].lines, 'https://goodcash.xyz', RULES, 'GoodCash', WHY].join('\n\n');
const htmlOf = (k: Kind) => `<!doctype html><html><body style="margin:0;padding:0;background:#f5f4fd;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f4fd;padding:28px 12px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;">
<tr><td style="padding:0 4px 14px;${FONT}font-size:24px;font-weight:800;color:#1c1434;letter-spacing:-0.3px;">GoodCash</td></tr>
<tr><td style="background:#ffffff;border-radius:22px;padding:28px 24px;${FONT}color:#1c1434;">
<div style="font-size:28px;font-weight:800;line-height:1.15;letter-spacing:-0.5px;margin-bottom:16px;">${EMAILS[k].title}</div>
${EMAILS[k].lines.map((l) => `<div style="font-size:16px;line-height:1.5;margin-bottom:14px;">${l.replace(/"/g, '&quot;')}</div>`).join('\n')}
<div style="margin:22px 0 4px;"><a href="https://goodcash.xyz" style="display:inline-block;background:#7145d2;color:#ffffff;text-decoration:none;font-weight:700;font-size:16px;padding:14px 28px;border-radius:999px;">Open GoodCash</a></div>
</td></tr>
<tr><td style="padding:16px 8px 0;${FONT}font-size:12px;line-height:1.6;color:#5c5670;">${RULES}<br><br>${WHY}</td></tr>
</table></td></tr></table></body></html>`;

/** The most reminder emails in one day, shared with stepEmail.ts */
export const dailyCap = (env: BonusEmailEnv): number => {
  const raw = Number(env.BONUS_EMAILS_DAILY_CAP ?? '80');
  return Number.isFinite(raw) && raw >= 0 ? raw : 80;
};

export interface BonusEmailDeps {
  fetch: typeof fetch;
  now: () => number;
  stateOf: (wallet: string) => Promise<FirstBonusState>;
}

const liveDeps = (env: BonusEmailEnv): BonusEmailDeps => ({
  fetch: (...a) => fetch(...a),
  now: Date.now,
  stateOf: (w) => firstBonusFor(env, w, { now: Date.now, roots: (x) => rootsOf(env, x) }),
});

const parse = <T>(raw: string | null): T | null => {
  try {
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
};

const askMagic = (env: BonusEmailEnv, deps: BonusEmailDeps, wallet: string): Promise<Response | null> =>
  deps.fetch(`https://api.toaster.magic.link/v1/admin/user?${new URLSearchParams({ issuer: `did:ethr:${wallet}`, wallet_type: 'NONE' })}`, {
    headers: { 'X-Magic-Secret-Key': (env.MAGIC_SECRET_KEY ?? '').trim() },
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);

/** Sends the next few emails. Returns how many went out in this run. */
export async function runBonusEmails(env: BonusEmailEnv, deps: BonusEmailDeps = liveDeps(env)): Promise<{ sent: number; state: BonusEmailState | null }> {
  if (env.BONUS_EMAILS_ENABLED !== 'true' || !env.MAGIC_SECRET_KEY || !env.RESEND_API_KEY || !env.REFERRAL_KEY) return { sent: 0, state: null };
  const store = env.ORDER_STORE;
  const queue = parse<string[]>(await store.get(QUEUE_KEY));
  if (!Array.isArray(queue) || queue.length === 0) return { sent: 0, state: null };
  const s: BonusEmailState = { ...FRESH, ...(parse<BonusEmailState>(await store.get(STATE_KEY)) ?? {}) };
  const again = (s.again ??= []);
  if (s.doneAt) return { sent: 0, state: s };
  const day = new Date(deps.now()).toISOString().slice(0, 10);
  if (s.day !== day) { s.day = day; s.today = 0; }
  // Only 8am to 8pm in Nigeria (UTC+1). At night, one look-up proves the key works; nothing is sent
  const hour = new Date(deps.now() + 3_600_000).getUTCHours();
  if (hour < 8 || hour >= 20) {
    if (s.keyCheck !== 200 && s.keyCheck !== 404) {
      const r = await askMagic(env, deps, String(queue[s.next] ?? queue[0]).toLowerCase());
      s.keyCheck = r?.status ?? 0;
      await store.put(STATE_KEY, JSON.stringify(s));
    }
    return { sent: 0, state: s };
  }
  // The step emails (stepEmail.ts) share the day's limit
  const step = parse<{ day?: string; today?: number }>(await store.get('smail:state'));
  const cap = dailyCap(env) - (step?.day === day ? step.today ?? 0 : 0);
  if (s.today >= cap) return { sent: 0, state: s };
  // Never released: it runs out by itself, so two schedules can never send at the same time
  if (!(await claimLock(env, 'bonus-emails', 120_000)).ok) return { sent: 0, state: s };

  delete s.stopped;
  let sent = 0;
  const total = () => queue.length + again.length;
  const end = s.next + PER_RUN;
  while (s.next < Math.min(end, total()) && s.today < cap) {
    const second = s.next >= queue.length;
    const w = String(second ? again[s.next - queue.length] : queue[s.next]).toLowerCase();
    if (!/^0x[0-9a-f]{40}$/.test(w)) { s.next++; continue; }
    const st = await deps.stateOf(w);
    const kind: Kind | null = st.state === 'ready' ? 'ready' : st.state === 'claiming' && st.need - st.days === 1 ? 'claiming' : null;
    if (!kind) { s.notNow++; s.next++; continue; }

    const u = await askMagic(env, deps, w);
    // Magic answers 500 for a few wallets every time: leave them for one more try at the end, so they never hold up the rest
    if (!u || u.status >= 500) {
      if (second) s.failed++; else again.push(w);
      s.next++;
      continue;
    }
    // Key refused or too many requests: stop here and try the same person next time
    if (u.status === 401 || u.status === 403 || u.status === 429) { s.stopped = `magic ${u.status}`; break; }
    const email = u.ok ? ((await u.json().catch(() => null)) as { email?: unknown } | null)?.email : null;
    if (typeof email !== 'string' || !email.includes('@')) { s.noEmail++; s.next++; continue; }

    const print = await hmacHex(`bonus-email:${env.REFERRAL_KEY}`, email.trim().toLowerCase());
    if ((await store.get(`${PERSON_PREFIX}${print}`)) !== null) { s.twice++; s.next++; continue; }
    const r = await deps.fetch('https://api.resend.com/emails', {
      method: 'POST',
      // Same key for the same person: if the answer is lost and we ask again, Resend does not send a second one
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `gc-bonus-${print.slice(0, 40)}` },
      body: JSON.stringify({ from: env.RESEND_FROM || 'GoodCash <hello@goodcash.xyz>', to: [email], reply_to: 'hello@goodcash.xyz', subject: EMAILS[kind].subject, html: htmlOf(kind), text: textOf(kind), headers: { 'List-Unsubscribe': '<mailto:hello@goodcash.xyz?subject=STOP>' } }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    if (!r || r.status === 401 || r.status === 403 || r.status === 429 || r.status >= 500) { s.stopped = `resend ${r?.status ?? 'no answer'}`; break; }
    if (r.ok || r.status === 409) {
      await store.put(`${PERSON_PREFIX}${print}`, '1', { expirationTtl: 60 * 86_400 });
      s[kind]++; s.today++; sent++;
    } else s.failed++;
    s.next++;
    // Saved after every email, so a run that is cut short never starts over
    await store.put(STATE_KEY, JSON.stringify(s));
    await new Promise((res) => setTimeout(res, 550)); // Resend takes 2 a second
  }
  if (s.next >= total()) s.doneAt = deps.now();
  await store.put(STATE_KEY, JSON.stringify(s));
  if (s.stopped) console.error(`[bonus-emails] stopped: ${s.stopped}`);
  return { sent, state: s };
}
