// GoodCash Support bot on Telegram (@GoodCashSupportBot).
//
// What it does:
//  - answers common questions in the community group and in private chats (how to cash out, the minimum, CELO,
//    the daily claim, adding G$, adding a bank, the first cash out bonus, voting, when naira lands, staying safe);
//  - welcomes new members with the three steps to cash out;
//  - tells only the founder (TELEGRAM_OWNER_ID), in a private chat, how many people have moved money: once every
//    evening and whenever they send /count. It never posts numbers in a group;
//  - passes questions it cannot answer to the founder in private, so a person is never left waiting on the bot;
//  - warns anyone who pastes what looks like secret words (a seed phrase), and never passes that message on.
//
// Safety:
//  - the bot token is the Worker secret TELEGRAM_BOT_TOKEN. It is never logged, returned or stored;
//  - Telegram must send each update with a secret header derived from the token, so nobody else can feed the bot;
//  - in groups it answers only messages that look like a question about GoodCash, and the same answer at most once
//    every 10 minutes per person, so everyone who asks gets a reply and nobody can make it flood the chat. Welcomes are at most one every 2 minutes per group.
//  - nothing runs unless TELEGRAM_BOT_ENABLED is "true".

import { DEFAULT_REMIND_MIN_G, isWallet, liveChain, REMIND_TEXT, runReminders, saveReminder, stopReminder, type RemindDeps } from './telegramRemind';
import { firstBonusRules, type FirstBonusEnv } from './firstBonus';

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
const SETUP_VERSION = '4';
/** The goal and its date, for the founder's private count only */
export const MONEY_GOAL = 450;
export const GOAL_DATE = '31 January';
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
/bank Add your bank
/bonus Get help with your first cash out
/naira When your naira lands
/problem Something went wrong
/rate Today's rate
/fees What it costs
/send Send G$ to an @name
/ask Ask someone to pay you
/name Your @name and picture
/minimum The smallest cash out
/celo The network fee and CELO
/claim Your free G$ every day
/topup Add G$ with naira
/vote Vote for GoodCash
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

  naira: `Most cash outs reach your bank in a few minutes. Some banks are slower.

You can follow every cash out in GoodCash on the Paying screen and in History.

Shows Paid? Check your bank app, the naira is there.
Not Paid after an hour? In GoodCash, open History, tap the cash out, then tap Contact support. The team gets your order details and emails you back. Never share your secret words with anyone.`,

  problem: `Sorry for the trouble. Here is what to do:

Cash out sent back? The money comes back to your own wallet. Open History, tap the cash out, then tap Send to my bank again.

Cash out stuck or failed? Open History, tap the cash out, then tap Contact support. The team gets your order details and emails you back.

App not loading or you can't sign in? Make sure you are on ${SITE}, refresh the page, and sign in the same way as before (same email or same wallet).

Still stuck? Ask in our community group and an admin will help.`,

  fees: `GoodCash shows every cost before you confirm. On Review you see the GoodCash fee, the network fee, and the naira you receive.

The network fee is a tiny amount of CELO from your wallet (tap /celo). Nothing is taken until you confirm in your wallet.`,

  send: `To send G$ to someone on GoodCash:
1. Open ${SITE} and tap Send
2. Type their @name (or paste a wallet address)
3. Check their picture and name, then tap Review and confirm in your wallet

A send can't be undone, so check the picture and name first. It shows in their wallet in a few seconds.`,

  ask: `To ask someone to pay you in G$:
1. Open ${SITE}, tap Send, then Ask for money
2. Add the amount and what it's for (both optional)
3. Tap Share link and send it on WhatsApp or anywhere

They open the link, connect their wallet, check your name and pay you in G$.`,

  name: `Everyone on GoodCash gets an @name and a profile picture the first time they open the app.

To change them, tap your name at the top, then Edit. Change your picture any time and your name once a month. Names are 3 to 20 small letters or numbers.`,

  wallet: `To use GoodCash, open ${SITE} and connect your wallet, or sign in with your email.

Use the same wallet that holds your G$ and that you verified with GoodDollar. If you signed in with email before, use the same email so you see the same wallet.`,

  seed: `Please delete that message now. It looks like secret words (a seed phrase). Anyone who has them can take everything in your wallet.

GoodCash and our admins will never ask for them. If someone asked you for them, they are not us.`,

  unknownGroup: `I don't have the answer to that one yet, so I've told the team. An admin will reply here. Tap /help to see what I can answer right away.`,

  unknownPrivate: `I don't have the answer to that one yet, so I've passed your question to the team.

For a problem with a cash out, open History in GoodCash, tap the cash out, then tap Contact support. You can also ask in our community group.

Tap /help to see what I can answer right away.`,

  bank: `You add your bank when you cash out:
1. Open ${SITE} and tap Cash out
2. Pick your bank and type your account number
3. Check that the name is yours, then confirm it

Most Nigerian banks work, and so do OPay, PalmPay, Kuda and Moniepoint. You'll see the full list on the Cash out screen.

Doing the first cash out bonus? It asks for your bank after your claims: tap /bonus.`,

  wrongBank: `Not confirmed yet? Go back and change the bank before you confirm in your wallet.

Already sent? Open History, tap the cash out, then tap Contact support right away. We can't reverse a payment to an account you entered, so always check the name before you confirm.`,

  bonus: `Never cashed out on GoodCash before? We add the rest of the G$ you need for your first one.

1. Claim your free G$ in GoodCash for 3 days. The days don't have to be in a row
2. Tap the bonus on Home, follow us on X and join our Telegram or WhatsApp
3. Add your bank

You must be verified with GoodDollar. Once per person. Until 31 January, or when bonuses run out.

Don't see it on Home? It only shows if you're verified, have never cashed out or added G$ with naira, and don't have enough G$ to cash out yet.`,

  bonusOff: `The first cash out bonus has ended. You can still claim free G$ every day: tap /claim`,

  vote: `Thank you for supporting us! To vote:
1. Open ${SITE} and connect your wallet
2. On Home, tap Help, then Vote for GoodCash. On a computer, it's under Questions on Home
3. Confirm in your wallet

It doesn't use any of your G$.`,

  invite: `To invite a friend, open ${SITE}, tap Help on Home, then Invite friends, and share your link. On a computer, Invite friends is on Home.

There is no reward for inviting friends right now.`,

  install: `GoodCash is a website, so there is nothing to download. Open ${SITE} on your phone.

To keep it on your phone like an app, open your browser's menu and tap Add to Home screen.

GoodCash is not on the Play Store or App Store. If you see it there, it is not us.`,

  country: `GoodCash pays out in naira to Nigerian bank accounts only. If you have a Nigerian bank account, you can use it.`,

  id: `You don't need a BVN or NIN to cash out. You only add your bank account.

To add G$ with naira, you give your full name, date of birth, and BVN or NIN. The law asks for this when someone pays in naira. Only type them on ${SITE}, never in a chat.`,

  support: `For a problem with a cash out: open ${SITE}, tap History, tap the cash out, then tap Contact support. The team gets your order details and emails you back.

For anything else, ask in our community group and an admin will help.

Admins never message you first.`,

  maximum: `Type the G$ you want on the Cash out screen. It shows the naira you get, and tells you if the amount is too much for one cash out.`,

  earn: `Ways to get more G$:
• Claim your free G$ every day: tap /claim
• See if Get G$ faster is on your Home screen, and earn with our partners
• Add G$ with naira: tap /topup`,

  history: `Open ${SITE} and tap History to see your cash outs. Tap any of them for the details.

Don't see them? Make sure you are using the same wallet or email as before.`,

  about: `GoodCash turns your G$ into naira in your Nigerian bank, and naira into G$. Your G$ stays in your own wallet until you confirm.

G$ is GoodDollar, free digital money that verified people can claim every day.

To start, open ${SITE}, connect your wallet or sign in with your email, and claim your free G$. Then tap /cashout to see how to cash out.`,

  safety: `Staying safe:
• GoodCash will never ask for your secret words (seed phrase) or private key
• Admins never message you first. Anyone who does is not us
• Only use ${SITE}
• Your G$ stays in your own wallet until you confirm a cash out yourself`,
};

export type Topic = 'cashout' | 'minimum' | 'celo' | 'claim' | 'topup' | 'naira' | 'safety' | 'problem' | 'fees' | 'send' | 'ask' | 'name' | 'wallet' | 'rate'
  | 'bank' | 'wrongBank' | 'bonus' | 'vote' | 'invite' | 'install' | 'country' | 'id' | 'support' | 'maximum' | 'earn' | 'history' | 'about';

/** Most specific first: "my naira has not arrived" is about naira landing, not about cashing out. */
const TOPICS: Array<[Topic, RegExp]> = [
  ['safety', /\b(scam|scammer|seed|phrase|private key|secret words?|hack(ed)?|fake|legit|safe|trust(ed)?)\b/i],
  ['wrongBank', /\bwrong (bank|account|acct)\b/i],
  ['bonus', /\bbonus(es)?\b/i],
  ['problem', /\b(fail(ed|s|ing)?|refund(ed)?|sent back|reversed|error|not working|no dey work|doesn'?t work|isn'?t working|broken|can'?t (log ?in|sign ?in|open|load|connect)|cannot (log ?in|sign ?in|open|load|connect)|won'?t (load|open)|not loading|problem|issue|bug)\b/i],
  ['naira', /\b(not (yet )?(arrive|arrived|receive|received|come|came|land|landed|paid|credited)|pending|stuck|delay(ed)?|still waiting|when will (my|i)|haven'?t (got|gotten|received)|credited|no see (my )?(money|naira|alert)|never (enter|land|reach|come)|no (enter|reach|land)|no alert|e never)\b/i],
  ['id', /\b(bvn|nin|kyc)\b/i],
  ['bank', /\b((add|adding|change|edit|update|remove|save|put|enter|link|connect|set)\b.{0,30}\bbank|(which|what) banks?|banks? (details|account number)|account number|bank.{0,20}\bsupport(ed)?|opay|palm ?pay|kuda|moniepoint)\b/i],
  ['vote', /\b(vote|votes|voting)\b/i],
  ['country', /\b(ghana|kenya|cameroon|uganda|tanzania|south africa|benin|togo|which countr(y|ies)|my country|other countries|outside nigeria|abroad)\b/i],
  ['install', /\b(download|install|play ?store|app ?store|apk)\b/i],
  ['invite', /\b(invite|inviting|referrals?|refer)\b/i],
  ['support', /\b(contact|customer (care|service|support)|support team|(talk|speak) to (someone|a person|an admin|admin|support))\b/i],
  ['celo', /\b(celo|gas|network fee)\b/i],
  ['rate', /\b(rate|exchange|price|how much is|worth|value)\b/i],
  ['fees', /\b(fee|fees|charge|charges|cost|costs|commission)\b/i],
  ['maximum', /\b(maximum|max|highest|how (much|many) (g\$ |naira |money )?can i (cash ?out|withdraw))\b/i],
  ['minimum', /\b(minimum|smallest|lowest|too small|not enough|reach the)\b/i],
  ['name', /\b(user ?name|change (my )?(name|picture|avatar|photo)|profile|avatar|@ ?name)\b/i],
  ['ask', /\b(ask (for|someone)|request (money|payment|g\$?)|pay ?link|payment link|link to pay|get paid|pay me)\b/i],
  ['send', /\b(send|transfer)\b(?![^.?!]*\b(to (my )?bank|naira)\b)/i],
  ['claim', /\b(claim|claiming|free g\$?|ubi|verify|verification|face ?(check|verification|scan))\b/i],
  ['topup', /\b(top ?up|add g\$?|buy g\$?|buy celo|deposit|fund my)\b/i],
  ['naira', /\bhow (long|soon|fast|many (minutes|hours))\b/i],
  ['earn', /\b(earn|earning|get more|g\$ faster)\b/i],
  ['cashout', /\b(cash ?out|withdraw|withdrawal|convert|sell|to (my )?bank|to naira|into naira)\b/i],
  ['about', /\b(what('?s| is| be|s)?|wetin (is|be)|about|explain) (goodcash|good cash|gooddollar|good dollar|this app)\b|\b(what('?s| is| be|s)?|wetin (is|be)) g\$|\bhow (do i|to|can i|i go) (start|begin|join|use (goodcash|good cash|this app|the app|it))\b|\bget(ting)? started\b/i],
  ['history', /\b(history|past cash ?outs|transactions)\b/i],
  ['wallet', /\b(connect|log ?in|sign ?in|wallet|balance)\b/i],
];

/** 12 to 24 short lowercase words and nothing else: very likely a pasted seed phrase */
export function looksLikeSeed(text: string): boolean {
  const words = text.trim().split(/\s+/);
  return words.length >= 12 && words.length <= 24 && words.every((w) => /^[a-z]{3,8}$/.test(w));
}

/** A question that is plainly about GoodCash, even when the bot has no answer for it */
function aboutGoodCash(text: string): boolean {
  return /\b(goodcash|good cash|g\$|gooddollar|good dollar|naira|wallet|app|cash ?out|bank|send|transfer|pay|paid|money|account)\b/i.test(text);
}

export function topicOf(text: string): Topic | null {
  for (const [topic, re] of TOPICS) if (re.test(text)) return topic;
  return null;
}

/** In groups the bot speaks only when someone is clearly asking something. */
export function looksLikeQuestion(text: string): boolean {
  return /\?/.test(text) || /^\s*(how|what|when|why|where|which|who|can|could|pls|please|plz|abeg|help|i can'?t|i cannot|i couldn'?t|my|is|does|do|anyone|any one|wetin|una|i no|e never|how i go|how far|admin)\b/i.test(text)
    // The question can come after a few words: "I have claimed 3 days, where is my bonus"
    || /\b(where (is|are|can|do)|how (do|can|to)|why (is|are|did|was|can'?t))\b/i.test(text)
    || /\bwrong (bank|account|acct)\b/i.test(text);
}

// ---------------------------------------------------------------------------------------------------------------
// Updates

interface TgUser { id: number; is_bot?: boolean; first_name?: string; username?: string }
interface TgChat { id: number; type: 'private' | 'group' | 'supergroup' | 'channel'; title?: string }
interface TgMessage { message_id: number; chat: TgChat; from?: TgUser; text?: string; new_chat_members?: TgUser[]; is_automatic_forward?: boolean; sender_chat?: { id: number } }
export interface TgUpdate { update_id: number; message?: TgMessage }

export type Action =
  | { kind: 'send'; chatId: number; text: string; replyTo?: number; html?: boolean }
  | { kind: 'count'; chatId: number }
  | { kind: 'invites'; chatId: number; arg: string }
  | { kind: 'stopmail'; chatId: number; arg: string }
  | { kind: 'rate'; chatId: number; replyTo?: number }
  | { kind: 'remind'; chatId: number; wallet: string }
  | { kind: 'stop'; chatId: number };

export interface Cooldowns {
  /** True when the key was free (and is now taken for ttlSeconds) */
  take: (key: string, ttlSeconds: number) => Promise<boolean>;
}

const COMMANDS: Record<string, Topic | 'help'> = {
  start: 'help', help: 'help', cashout: 'cashout', minimum: 'minimum', celo: 'celo', claim: 'claim', topup: 'topup', naira: 'naira', safety: 'safety',
  problem: 'problem', fees: 'fees', send: 'send', ask: 'ask', name: 'name', rate: 'rate', wallet: 'wallet',
  bank: 'bank', bonus: 'bonus', vote: 'vote', support: 'support',
};

/** Today's rate, with the live dollar price when it can be read */
export function rateText(ngnPerUsd: number | null): string {
  const live = ngnPerUsd && ngnPerUsd > 0 ? `Today's rate: $1 = ₦${Math.round(ngnPerUsd).toLocaleString('en-US')}.\n\n` : '';
  return `${live}To see what your G$ is worth in naira, open ${SITE}. Home shows it at today's price, and the Cash out screen shows exactly what you get before you confirm.`;
}

/** What the founder gets about a question the bot could not answer. Plain text, never HTML. */
export function ownerNote(msg: { chat: { type: string; title?: string }; from?: { username?: string; first_name?: string; id: number } }, text: string): string {
  const where = msg.chat.type === 'private' ? 'a private chat' : `the group ${msg.chat.title ?? ''}`.trim();
  const who = msg.from?.username ? `@${msg.from.username}` : `${(msg.from?.first_name ?? 'someone').slice(0, 40)} (id ${msg.from?.id ?? '?'})`;
  return `Question the bot could not answer, in ${where}, from ${who}:\n\n${text.slice(0, 500)}`;
}

/** One answer for a topic: a fixed text, or the live rate */
function answer(topic: Topic, chatId: number, replyTo: number | undefined, bonusOn: boolean): Action {
  if (topic === 'bonus' && !bonusOn) return { kind: 'send', chatId, text: TEXT.bonusOff, replyTo };
  if (topic === 'rate') return { kind: 'rate', chatId, ...(replyTo ? { replyTo } : {}) };
  return { kind: 'send', chatId, text: TEXT[topic], replyTo };
}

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
export async function decide(update: TgUpdate, env: Pick<TelegramEnv, 'TELEGRAM_OWNER_ID'> & Pick<FirstBonusEnv, 'FIRST_BONUS_ENABLED' | 'FIRST_BONUS_UNTIL'>, cool: Cooldowns, now = Date.now()): Promise<Action[]> {
  const msg = update.message;
  if (!msg || msg.chat.type === 'channel') return [];
  const chatId = msg.chat.id;
  const isPrivate = msg.chat.type === 'private';
  const bonusOn = firstBonusRules(env as FirstBonusEnv, now) !== null;
  // Cooldowns are per person, so the second person to ask is never ignored
  const asker = msg.from?.id ?? 0;

  // New members: one welcome naming everyone who joined, at most every 2 minutes per group
  const joined = (msg.new_chat_members ?? []).filter((u) => !u.is_bot);
  if (joined.length > 0) {
    if (!(await cool.take(`welcome:${chatId}`, 120))) return [];
    // The welcome tags each person, so Telegram notifies them; it is the only message sent as HTML
    return [{ kind: 'send', chatId, text: TEXT.welcome(joined.slice(0, 10).map(mentionOf).join(', ')), html: true }];
  }

  const text = (msg.text ?? '').trim();
  if (!text || msg.from?.is_bot) return [];
  // Our own channel posts, copied into the linked group by Telegram (or anything sent as a channel): never answered
  if (msg.is_automatic_forward || msg.sender_chat || msg.from?.id === 777000) return [];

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
    if (cmd === 'invites') {
      const owner = env.TELEGRAM_OWNER_ID && msg.from && String(msg.from.id) === env.TELEGRAM_OWNER_ID;
      return isPrivate && owner ? [{ kind: 'invites', chatId, arg: text.split(/\s+/).slice(1).join(' ') }] : [];
    }
    if (cmd === 'stopmail') {
      const owner = env.TELEGRAM_OWNER_ID && msg.from && String(msg.from.id) === env.TELEGRAM_OWNER_ID;
      return isPrivate && owner ? [{ kind: 'stopmail', chatId, arg: text.split(/\s+/).slice(1).join(' ') }] : [];
    }
    const t = COMMANDS[cmd];
    if (!t) return isPrivate ? [{ kind: 'send', chatId, text: TEXT.help }] : [];
    if (t === 'help') return [{ kind: 'send', chatId, text: TEXT.help, replyTo: isPrivate ? undefined : msg.message_id }];
    return [answer(t, chatId, isPrivate ? undefined : msg.message_id, bonusOn)];
  }

  // Pasted secret words: warn at once, everywhere, and never pass the message on
  if (looksLikeSeed(text)) return [{ kind: 'send', chatId, text: TEXT.seed, replyTo: isPrivate ? undefined : msg.message_id }];

  const owner = Number(env.TELEGRAM_OWNER_ID);
  const tellOwner = async (): Promise<Action[]> =>
    owner && msg.from?.id !== owner && (await cool.take(`owner:${chatId}`, 60)) ? [{ kind: 'send', chatId: owner, text: ownerNote(msg, text) }] : [];

  const topic = topicOf(text);
  if (isPrivate) {
    if (topic) return [answer(topic, chatId, undefined, bonusOn)];
    // A real question it can't answer goes to the founder; a greeting gets the menu
    if (looksLikeQuestion(text)) return [{ kind: 'send', chatId, text: TEXT.unknownPrivate }, ...(await tellOwner())];
    return [{ kind: 'send', chatId, text: TEXT.help }];
  }

  // Groups: only clear questions about GoodCash, and the same answer to the same person at most every 10 minutes
  if (!looksLikeQuestion(text)) return [];
  if (!topic) {
    if (!aboutGoodCash(text)) return [];
    const reply: Action[] = (await cool.take(`answer:${chatId}:${asker}:unknown`, 600)) ? [{ kind: 'send', chatId, text: TEXT.unknownGroup, replyTo: msg.message_id }] : [];
    return [...reply, ...(await tellOwner())];
  }
  if (!(await cool.take(`answer:${chatId}:${asker}:${topic}`, 600))) return [];
  return [answer(topic, chatId, msg.message_id, bonusOn)];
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

export function sendMessage(token: string, chatId: number, text: string, replyTo: number | undefined, fetchFn: FetchFn = fetch, html = false, pages?: Array<{ text: string; url: string }>) {
  return call(token, 'sendMessage', {
    chat_id: chatId,
    text,
    disable_web_page_preview: true,
    ...(html ? { parse_mode: 'HTML' } : {}),
    // A button that opens a page inside Telegram, signed in as the person who taps it (private chats only)
    ...(pages?.length ? { reply_markup: { inline_keyboard: pages.map((p) => [{ text: p.text, web_app: { url: p.url } }]) } } : {}),
    ...(replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {}),
  }, fetchFn);
}

/** A private message to the founder. False when the bot is off or Telegram refused it. */
export async function tellOwner(env: TelegramEnv, text: string, fetchFn: FetchFn = fetch): Promise<boolean> {
  const owner = Number(env.TELEGRAM_OWNER_ID);
  return telegramOn(env) && owner ? sendMessage(env.TELEGRAM_BOT_TOKEN as string, owner, text, undefined, fetchFn) : false;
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

/** The founder's view. The page shows nothing unless it was opened by the founder from Telegram */
export const INVITES_PAGE = 'https://goodcash.xyz/invites';
export const REFERRALS_PAGE = 'https://goodcash.xyz/referrals';

export interface BotDeps {
  fetchFn?: FetchFn;
  /** Chain reads for reminders (tests pass a stand-in) */
  chain?: RemindDeps['chain'];
  /** People who moved money so far (from the stats) */
  readMoneyPeople: () => Promise<number | null>;
  /** The founder's private "/invites" (inviteFounder.ts) */
  invites?: (arg: string) => Promise<{ text: string; button: boolean }>;
  /** The founder's private "/stopmail": no more reminder emails to that address (stepEmail.ts) */
  stopMail?: (arg: string) => Promise<string>;
  /** Naira per dollar right now, for /rate (null when unavailable) */
  readRate?: () => Promise<number | null>;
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
      else if (a.kind === 'rate') {
        const r = deps.readRate ? await deps.readRate().catch(() => null) : null;
        await sendMessage(token, a.chatId, rateText(r), a.replyTo, deps.fetchFn);
      } else if (a.kind === 'remind') {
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
      } else if (a.kind === 'stopmail') {
        const reply = deps.stopMail ? await deps.stopMail(a.arg).catch(() => null) : null;
        await sendMessage(token, a.chatId, reply ?? 'That did not work. Try again in a minute.', undefined, deps.fetchFn);
      } else if (a.kind === 'invites') {
        const reply = deps.invites ? await deps.invites(a.arg).catch(() => null) : null;
        await sendMessage(token, a.chatId, reply?.text ?? 'That did not work. Try again in a minute.', undefined, deps.fetchFn, false, reply?.button ? [{ text: 'See everyone', url: INVITES_PAGE }, { text: 'See who is inviting', url: REFERRALS_PAGE }] : undefined);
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
        { command: 'bank', description: 'Add your bank' },
        { command: 'bonus', description: 'Help with your first cash out' },
        { command: 'naira', description: 'When your naira lands' },
        { command: 'problem', description: 'Something went wrong' },
        { command: 'rate', description: "Today's rate" },
        { command: 'fees', description: 'What it costs' },
        { command: 'send', description: 'Send G$ to an @name' },
        { command: 'ask', description: 'Ask someone to pay you' },
        { command: 'name', description: 'Your @name and picture' },
        { command: 'minimum', description: 'The smallest cash out' },
        { command: 'celo', description: 'The network fee and CELO' },
        { command: 'claim', description: 'Your free G$ every day' },
        { command: 'topup', description: 'Add G$ with naira' },
        { command: 'vote', description: 'Vote for GoodCash' },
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
