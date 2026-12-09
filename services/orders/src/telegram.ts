// GoodCash Support bot on Telegram (@GoodCashSupportBot).
//
// What it does:
//  - answers common questions in the community group and in private chats (how to cash out, the minimum, CELO,
//    the daily claim, adding G$, when naira lands, staying safe);
//  - welcomes new members with the three steps to cash out;
//  - tells only the founder (TELEGRAM_OWNER_ID), in a private chat, how many people have moved money: once every
//    evening and whenever they send /count. It never posts numbers in a group.
//
// Safety:
//  - the bot token is the Worker secret TELEGRAM_BOT_TOKEN. It is never logged, returned or stored;
//  - Telegram must send each update with a secret header derived from the token, so nobody else can feed the bot;
//  - in groups it answers only messages that look like a question about GoodCash, and the same answer at most once
//    every 10 minutes per group, so it never floods the chat. Welcomes are at most one every 2 minutes per group.
//  - nothing runs unless TELEGRAM_BOT_ENABLED is "true".

import { DEFAULT_REMIND_MIN_G, isWallet, liveChain, REMIND_TEXT, runReminders, saveReminder, stopReminder, type RemindDeps } from './telegramRemind';

export interface TelegramEnv {
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_BOT_ENABLED?: string;
  /** The founder's numeric Telegram id (they get it by sending /myid to the bot in a private chat) */
  TELEGRAM_OWNER_ID?: string;
  ORDER_STORE: KVNamespace;
  CELO_RPC_URL?: string;
}

export const WEBHOOK_PATH = '/telegram/webhook';
const API = 'https://api.telegram.org';
/** Bump when the webhook address or commands change, so the schedule sets them again once */
const SETUP_VERSION = '2';
/** The goal and its date, for the founder's private count only */
export const MONEY_GOAL = 150;
export const GOAL_DATE = '15 December';
/** The founder's evening count goes out at this hour, Lagos time (UTC+1) */
const REPORT_HOUR_LAGOS = 20;

export function telegramOn(env: TelegramEnv): boolean {
  return env.TELEGRAM_BOT_ENABLED === 'true' && !!env.TELEGRAM_BOT_TOKEN;
}

/** The secret Telegram sends with every update: derived from the token, so no second secret is needed. */
export async function webhookSecret(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`goodcash-telegram-webhook:${token}`));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 48);
}

// ---------------------------------------------------------------------------------------------------------------
// What the bot says. Plain words, no dashes, no amounts.

const SITE = 'goodcash.xyz';

export const TEXT = {
  welcome: (names: string) =>
    `Welcome to GoodCash, ${names} 👋

GoodCash turns your G$ into naira in your Nigerian bank, and naira into G$.

Cash out in 3 steps:
1. Open ${SITE} and connect your wallet
2. Tap Cash out and pick your bank
3. Confirm in your wallet. Your naira is on its way.

Questions? Type them here, or tap /help.

GoodCash will never ask for your secret words (seed phrase) or private key. Admins never message you first.`,

  help: `I can help with:
/cashout How to cash out G$ to your bank
/minimum The smallest cash out
/celo The network fee and CELO
/claim Your free G$ every day
/topup Add G$ with naira
/naira When your naira lands
/safety Staying safe
/remind Get a message when you can cash out

Or just type your question.`,

  cashout: `How to cash out G$ to your bank:
1. Open ${SITE} and connect the wallet that holds your G$
2. Tap Cash out. Type the G$ you want to give, or the naira you want, and pick your bank
3. Check the details on Review and confirm in your wallet

Follow it on the Paying screen until it says Paid. Your wallet needs a little CELO for the network fee: tap /celo.`,

  minimum: `There is a smallest amount you can cash out. GoodCash shows it on Home and on the Cash out screen, in G$ and in naira, at today's price.

Not there yet?
• Claim your free G$ every day: tap /claim
• Earn more G$ with our partners: tap Get G$ faster on Home`,

  celo: `Every cash out needs a tiny network fee, paid in CELO from your wallet.

No CELO? In GoodCash, tap Add G$ and choose CELO to buy a little with naira. Or send a little CELO from any wallet or exchange that supports Celo.

Your free daily claim in GoodCash gets its network fee for you, so claiming works even without CELO.`,

  claim: `Everyone verified with GoodDollar can claim free G$ every day.

In GoodCash, tap Claim on Home. The first time, you verify once with GoodDollar (a quick face check). After that it is one tap a day, and the card shows when your next free G$ opens.`,

  topup: `To add G$ with naira:
1. Open ${SITE} and tap Add G$
2. Type the naira you want to pay, or the G$ you want
3. Get the bank details and pay by bank transfer

Your G$ lands in your wallet once your payment is received.`,

  naira: `You can follow every cash out in GoodCash on the Paying screen and in History.

Shows Paid? Check your bank app, the naira is there.
Not Paid after an hour? Reply here with the time of your cash out and an admin will check. Never share your secret words with anyone.`,

  safety: `Staying safe:
• GoodCash will never ask for your secret words (seed phrase) or private key
• Admins never message you first. Anyone who does is not us
• Only use ${SITE}
• Your G$ stays in your own wallet until you confirm a cash out yourself`,
};

export type Topic = 'cashout' | 'minimum' | 'celo' | 'claim' | 'topup' | 'naira' | 'safety';

/** Most specific first: "my naira has not arrived" is about naira landing, not about cashing out. */
const TOPICS: Array<[Topic, RegExp]> = [
  ['safety', /\b(scam|scammer|seed|phrase|private key|secret words?|hack(ed)?|fake|legit)\b/i],
  ['naira', /\b(not (yet )?(arrive|arrived|receive|received|come|came|land|landed|paid|credited)|pending|stuck|delay(ed)?|still waiting|when will (my|i)|haven'?t (got|gotten|received)|credited)\b/i],
  ['celo', /\b(celo|gas|network fee)\b/i],
  ['minimum', /\b(minimum|min|smallest|lowest|too small|not enough|reach the)\b/i],
  ['claim', /\b(claim|claiming|free g\$?|ubi|verify|verification|face ?(check|verification|scan))\b/i],
  ['topup', /\b(top ?up|add g\$?|buy g\$?|buy celo|deposit|fund my)\b/i],
  ['cashout', /\b(cash ?out|withdraw|withdrawal|convert|sell|to (my )?bank|to naira|into naira)\b/i],
];

export function topicOf(text: string): Topic | null {
  for (const [topic, re] of TOPICS) if (re.test(text)) return topic;
  return null;
}

/** In groups the bot speaks only when someone is clearly asking something. */
export function looksLikeQuestion(text: string): boolean {
  return /\?/.test(text) || /^\s*(how|what|when|why|where|which|who|can|could|pls|please|plz|abeg|help|i can'?t|i cannot|i couldn'?t|my|is|does|do|anyone|any one)\b/i.test(text);
}

// ---------------------------------------------------------------------------------------------------------------
// Updates

interface TgUser { id: number; is_bot?: boolean; first_name?: string; username?: string }
interface TgChat { id: number; type: 'private' | 'group' | 'supergroup' | 'channel'; title?: string }
interface TgMessage { message_id: number; chat: TgChat; from?: TgUser; text?: string; new_chat_members?: TgUser[] }
export interface TgUpdate { update_id: number; message?: TgMessage }

export type Action =
  | { kind: 'send'; chatId: number; text: string; replyTo?: number; html?: boolean }
  | { kind: 'count'; chatId: number }
  | { kind: 'remind'; chatId: number; wallet: string }
  | { kind: 'stop'; chatId: number };

export interface Cooldowns {
  /** True when the key was free (and is now taken for ttlSeconds) */
  take: (key: string, ttlSeconds: number) => Promise<boolean>;
}

const COMMANDS: Record<string, Topic | 'help'> = {
  start: 'help', help: 'help', cashout: 'cashout', minimum: 'minimum', celo: 'celo', claim: 'claim', topup: 'topup', naira: 'naira', safety: 'safety',
};

function escapeHtml(t: string): string {
  return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** A tag that notifies the person: @username when they have one, otherwise their name as a mention link. */
export function mentionOf(u: TgUser): string {
  if (u.username && /^[A-Za-z0-9_]{4,32}$/.test(u.username)) return `@${u.username}`;
  const name = escapeHtml((u.first_name || 'friend').slice(0, 40));
  return `<a href="tg://user?id=${Math.trunc(u.id)}">${name}</a>`;
}

/** Decide what to say to one update. Never throws. */
export async function decide(update: TgUpdate, env: Pick<TelegramEnv, 'TELEGRAM_OWNER_ID'>, cool: Cooldowns): Promise<Action[]> {
  const msg = update.message;
  if (!msg || msg.chat.type === 'channel') return [];
  const chatId = msg.chat.id;
  const isPrivate = msg.chat.type === 'private';

  // New members: one welcome naming everyone who joined, at most every 2 minutes per group
  const joined = (msg.new_chat_members ?? []).filter((u) => !u.is_bot);
  if (joined.length > 0) {
    if (!(await cool.take(`welcome:${chatId}`, 120))) return [];
    // The welcome tags each person, so Telegram notifies them; it is the only message sent as HTML
    return [{ kind: 'send', chatId, text: TEXT.welcome(joined.slice(0, 10).map(mentionOf).join(', ')), html: true }];
  }

  const text = (msg.text ?? '').trim();
  if (!text || msg.from?.is_bot) return [];

  // Commands: "/cashout" or "/cashout@GoodCashSupportBot"
  const cmd = /^\/([a-z]+)(@\w+)?\b/i.exec(text)?.[1]?.toLowerCase();
  if (cmd) {
    if (cmd === 'myid') return isPrivate && msg.from ? [{ kind: 'send', chatId, text: `Your Telegram id is ${msg.from.id}` }] : [];
    if (cmd === 'remind') {
      if (!isPrivate) return [{ kind: 'send', chatId, text: REMIND_TEXT.groupHow, replyTo: msg.message_id }];
      const arg = text.split(/\s+/)[1] ?? '';
      if (!arg) return [{ kind: 'send', chatId, text: REMIND_TEXT.how }];
      if (!isWallet(arg)) return [{ kind: 'send', chatId, text: REMIND_TEXT.badWallet }];
      return [{ kind: 'remind', chatId, wallet: arg.toLowerCase() }];
    }
    if (cmd === 'stop') return isPrivate ? [{ kind: 'stop', chatId }] : [];
    // A tap on t.me/GoodCashSupportBot?start=remind arrives as "/start remind"
    if (cmd === 'start' && isPrivate && /^\/start\s+remind\b/i.test(text)) return [{ kind: 'send', chatId, text: REMIND_TEXT.how }];
    if (cmd === 'count') {
      const owner = env.TELEGRAM_OWNER_ID && msg.from && String(msg.from.id) === env.TELEGRAM_OWNER_ID;
      return isPrivate && owner ? [{ kind: 'count', chatId }] : [];
    }
    const t = COMMANDS[cmd];
    if (!t) return isPrivate ? [{ kind: 'send', chatId, text: TEXT.help }] : [];
    return [{ kind: 'send', chatId, text: TEXT[t], replyTo: isPrivate ? undefined : msg.message_id }];
  }

  const topic = topicOf(text);
  if (isPrivate) return [{ kind: 'send', chatId, text: topic ? TEXT[topic] : TEXT.help }];

  // Groups: only clear questions about GoodCash, and the same answer at most every 10 minutes
  if (!topic || !looksLikeQuestion(text)) return [];
  if (!(await cool.take(`answer:${chatId}:${topic}`, 600))) return [];
  return [{ kind: 'send', chatId, text: TEXT[topic], replyTo: msg.message_id }];
}

// ---------------------------------------------------------------------------------------------------------------
// Talking to Telegram

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

async function call(token: string, method: string, body: unknown, fetchFn: FetchFn): Promise<boolean> {
  const res = await fetchFn(`${API}/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const out = (await res.json().catch(() => null)) as { ok?: boolean; description?: string } | null;
  if (!out?.ok) console.error(`[telegram] ${method} refused: ${out?.description ?? res.status}`);
  return !!out?.ok;
}

export function sendMessage(token: string, chatId: number, text: string, replyTo: number | undefined, fetchFn: FetchFn = fetch, html = false) {
  return call(token, 'sendMessage', {
    chat_id: chatId,
    text,
    disable_web_page_preview: true,
    ...(html ? { parse_mode: 'HTML' } : {}),
    ...(replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {}),
  }, fetchFn);
}

export function kvCooldowns(store: KVNamespace): Cooldowns {
  return {
    take: async (key, ttl) => {
      const k = `tg:cool:${key}`;
      if (await store.get(k)) return false;
      await store.put(k, '1', { expirationTtl: Math.max(60, ttl) });
      return true;
    },
  };
}

/** The founder's private count. */
export function countText(moneyPeople: number, since: { at: string; moneyPeople: number } | null): string {
  const left = Math.max(0, MONEY_GOAL - moneyPeople);
  const lines = [`People who moved money (cash out or top up): ${moneyPeople}`, `Goal: ${MONEY_GOAL} by ${GOAL_DATE}. ${left > 0 ? `${left} to go.` : 'Reached 🎉'}`];
  if (since) lines.push(`New since ${since.at}: ${Math.max(0, moneyPeople - since.moneyPeople)}`);
  lines.push('', 'Only you see this.');
  return lines.join('\n');
}

export interface BotDeps {
  fetchFn?: FetchFn;
  /** Chain reads for reminders (tests pass a stand-in) */
  chain?: RemindDeps['chain'];
  /** People who moved money so far (from the stats) */
  readMoneyPeople: () => Promise<number | null>;
  now?: () => number;
}

/** POST /telegram/webhook */
export async function handleTelegramWebhook(request: Request, env: TelegramEnv, deps: BotDeps): Promise<Response> {
  if (!telegramOn(env)) return new Response('Not found', { status: 404 });
  const token = env.TELEGRAM_BOT_TOKEN as string;
  if (request.headers.get('X-Telegram-Bot-Api-Secret-Token') !== (await webhookSecret(token))) return new Response('Forbidden', { status: 403 });
  const update = (await request.json().catch(() => null)) as TgUpdate | null;
  if (!update) return new Response('OK');
  try {
    const msg = update.message;
    if (msg && msg.chat.type !== 'private') {
      // Remember the groups the bot is in, for later announcements
      await env.ORDER_STORE.put(`tg:chat:${msg.chat.id}`, JSON.stringify({ title: msg.chat.title ?? '', type: msg.chat.type }));
    }
    const actions = await decide(update, env, kvCooldowns(env.ORDER_STORE));
    for (const a of actions) {
      if (a.kind === 'send') await sendMessage(token, a.chatId, a.text, a.replyTo, deps.fetchFn, a.html === true);
      else if (a.kind === 'remind') {
        await saveReminder(env.ORDER_STORE, a.chatId, a.wallet);
        const chain = deps.chain ?? liveChain(env.CELO_RPC_URL || 'https://forno.celo.org', deps.fetchFn as typeof fetch | undefined);
        const st = (await chain([a.wallet]).catch(() => null))?.get(a.wallet);
        const ready = !!st && st.g >= BigInt(DEFAULT_REMIND_MIN_G) * 10n ** 18n;
        await sendMessage(token, a.chatId, ready ? REMIND_TEXT.okReady : REMIND_TEXT.ok, undefined, deps.fetchFn);
        // Already told they can cash out, so the morning run does not say it again
        if (ready) await env.ORDER_STORE.put(`tg:remind:${a.chatId}`, '1', { metadata: { w: a.wallet, m: 1 } });
      } else if (a.kind === 'stop') {
        await stopReminder(env.ORDER_STORE, a.chatId);
        await sendMessage(token, a.chatId, REMIND_TEXT.stop, undefined, deps.fetchFn);
      } else {
        const n = await deps.readMoneyPeople();
        await sendMessage(token, a.chatId, n === null ? 'The count is not available right now. Try again in a minute.' : countText(n, await lastReport(env.ORDER_STORE)), undefined, deps.fetchFn);
      }
    }
  } catch (e) {
    console.error('[telegram] update failed:', e instanceof Error ? e.message : 'unknown');
  }
  // Always OK, so Telegram does not resend the same update
  return new Response('OK');
}

async function lastReport(store: KVNamespace): Promise<{ at: string; moneyPeople: number } | null> {
  const raw = await store.get('tg:report:last');
  try {
    return raw ? (JSON.parse(raw) as { at: string; moneyPeople: number }) : null;
  } catch {
    return null;
  }
}

/** Lagos date and hour (UTC+1, no daylight saving) */
function lagos(now: number): { date: string; hour: number; label: string } {
  const d = new Date(now + 3600_000);
  const label = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  return { date: d.toISOString().slice(0, 10), hour: d.getUTCHours(), label: `${label} evening` };
}

/** Runs with the server's 10-minute schedule: sets the webhook once, and sends the founder's evening count. */
export async function runTelegramSchedule(env: TelegramEnv, origin: string, deps: BotDeps): Promise<void> {
  if (!telegramOn(env)) return;
  const token = env.TELEGRAM_BOT_TOKEN as string;
  const fetchFn = deps.fetchFn ?? fetch;
  const store = env.ORDER_STORE;

  const secret = await webhookSecret(token);
  const setupKey = `tg:setup:${SETUP_VERSION}:${secret.slice(0, 8)}`;
  if (!(await store.get(setupKey))) {
    const okHook = await call(token, 'setWebhook', { url: `${origin}${WEBHOOK_PATH}`, secret_token: secret, allowed_updates: ['message'], drop_pending_updates: true }, fetchFn);
    const okCmds = await call(token, 'setMyCommands', {
      commands: [
        { command: 'help', description: 'What I can help with' },
        { command: 'cashout', description: 'Cash out G$ to your bank' },
        { command: 'minimum', description: 'The smallest cash out' },
        { command: 'celo', description: 'The network fee and CELO' },
        { command: 'claim', description: 'Your free G$ every day' },
        { command: 'topup', description: 'Add G$ with naira' },
        { command: 'naira', description: 'When your naira lands' },
        { command: 'safety', description: 'Staying safe' },
        { command: 'remind', description: 'Get a message when you can cash out' },
        { command: 'stop', description: 'Stop reminders' },
      ],
    }, fetchFn);
    if (okHook && okCmds) await store.put(setupKey, String(Date.now()));
  }

  // Private reminders, once a day from 09:00 Lagos
  try {
    const r = await runReminders(store, {
      chain: deps.chain ?? liveChain(env.CELO_RPC_URL || 'https://forno.celo.org', fetchFn as typeof fetch),
      now: deps.now,
      send: async (chatId, text) => {
        const res = await fetchFn(`${API}/bot${token}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }) });
        if (res.status === 403) return 'blocked';
        const b = (await res.json().catch(() => null)) as { ok?: boolean } | null;
        return b?.ok ? 'ok' : 'error';
      },
    });
    if (r.checked > 0) console.log(`[telegram] reminders: ${r.cashOut} can cash out, ${r.nudged} claim nudges, ${r.removed} removed`);
  } catch (e) {
    console.error('[telegram] reminders failed:', e instanceof Error ? e.message : 'unknown');
  }

  const owner = Number(env.TELEGRAM_OWNER_ID);
  if (!owner) return;
  const { date, hour, label } = lagos((deps.now ?? Date.now)());
  if (hour < REPORT_HOUR_LAGOS) return;
  const sentKey = `tg:report:${date}`;
  if (await store.get(sentKey)) return;
  const n = await deps.readMoneyPeople();
  if (n === null) return;
  const since = await lastReport(store);
  if (await sendMessage(token, owner, countText(n, since), undefined, fetchFn)) {
    await store.put(sentKey, '1', { expirationTtl: 3 * 86400 });
    await store.put('tg:report:last', JSON.stringify({ at: label, moneyPeople: n }));
  }
}
