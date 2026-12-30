import { describe, expect, it, vi } from 'vitest';
import { countText, decide, looksLikeSeed, ownerNote, rateText, mentionOf, handleTelegramWebhook, looksLikeQuestion, runTelegramSchedule, TEXT, topicOf, webhookSecret, type Cooldowns, type TgUpdate } from './telegram';

const TOKEN = '123:test-token-made-up';
const OWNER = '555';

function kv() {
  const m = new Map<string, string>();
  return {
    m,
    ns: {
      get: async (k: string) => m.get(k) ?? null,
      put: async (k: string, v: string) => void m.set(k, v),
      delete: async (k: string) => void m.delete(k),
    } as unknown as KVNamespace,
  };
}
const free: Cooldowns = { take: async () => true };
const busy: Cooldowns = { take: async () => false };

const group = (text: string, extra: Partial<NonNullable<TgUpdate['message']>> = {}): TgUpdate => ({
  update_id: 1,
  message: { message_id: 9, chat: { id: -100, type: 'supergroup', title: 'GoodCash' }, from: { id: 7, first_name: 'Ada' }, text, ...extra },
});
const dm = (text: string, from = 7): TgUpdate => ({ update_id: 1, message: { message_id: 3, chat: { id: from, type: 'private' }, from: { id: from, first_name: 'Ada' }, text } });

describe('what the bot understands', () => {
  it('finds the topic, most specific first', () => {
    expect(topicOf('how do I cash out to my bank')).toBe('cashout');
    expect(topicOf('my naira has not arrived since morning')).toBe('naira');
    expect(topicOf('it says I need CELO')).toBe('celo');
    expect(topicOf('what is the minimum?')).toBe('minimum');
    expect(topicOf('how do I claim')).toBe('claim');
    expect(topicOf('can I top up with naira')).toBe('topup');
    expect(topicOf('someone asked for my seed phrase')).toBe('safety');
    expect(topicOf('good morning everyone')).toBeNull();
  });

  it('only treats real questions as questions in groups', () => {
    expect(looksLikeQuestion('How do I cash out')).toBe(true);
    expect(looksLikeQuestion('cash out not working?')).toBe(true);
    expect(looksLikeQuestion('abeg how I go take claim')).toBe(true);
    expect(looksLikeQuestion('I just did my cash out, it landed')).toBe(false);
  });
});

describe('decide', () => {
  it('answers a question in the group as a reply', async () => {
    const out = await decide(group('How do I cash out my G$?'), {}, free);
    expect(out).toEqual([{ kind: 'send', chatId: -100, text: TEXT.cashout, replyTo: 9 }]);
  });

  it('stays quiet in the group on chat that is not a question, or not about GoodCash', async () => {
    expect(await decide(group('I just did my cash out, it landed fast'), {}, free)).toEqual([]);
    expect(await decide(group('how was your weekend?'), {}, free)).toEqual([]);
  });

  it('does not repeat the same answer in a group within the cooldown', async () => {
    expect(await decide(group('How do I cash out?'), {}, busy)).toEqual([]);
  });

  it('welcomes new people by name, skipping bots, at most once per cooldown', async () => {
    const joined = group('', { text: undefined, new_chat_members: [{ id: 1, first_name: 'Tolu' }, { id: 2, first_name: 'Spam', is_bot: true }, { id: 3, first_name: 'Musa' }] });
    const out = await decide(joined, {}, free);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ kind: 'send', chatId: -100 });
    expect((out[0] as { text: string }).text).toContain('Welcome to GoodCash, <a href="tg://user?id=1">Tolu</a>, <a href="tg://user?id=3">Musa</a>');
    expect(out[0]).toMatchObject({ html: true });
    expect(await decide(joined, {}, busy)).toEqual([]);
  });

  it('answers commands, with or without the bot name', async () => {
    expect(await decide(group('/celo@GoodCashSupportBot'), {}, free)).toEqual([{ kind: 'send', chatId: -100, text: TEXT.celo, replyTo: 9 }]);
    expect(await decide(dm('/start'), {}, free)).toEqual([{ kind: 'send', chatId: 7, text: TEXT.help, replyTo: undefined }]);
  });

  it('in a private chat answers anything, with the help list when it does not know', async () => {
    expect(await decide(dm('minimum'), {}, free)).toEqual([{ kind: 'send', chatId: 7, text: TEXT.minimum }]);
    expect(await decide(dm('hello'), {}, free)).toEqual([{ kind: 'send', chatId: 7, text: TEXT.help }]);
  });

  it('gives the count only to the founder, only in private', async () => {
    expect(await decide(dm('/count', 555), { TELEGRAM_OWNER_ID: OWNER }, free)).toEqual([{ kind: 'count', chatId: 555 }]);
    expect(await decide(dm('/count', 7), { TELEGRAM_OWNER_ID: OWNER }, free)).toEqual([]);
    expect(await decide(group('/count', { from: { id: 555 } }), { TELEGRAM_OWNER_ID: OWNER }, free)).toEqual([]);
    expect(await decide(dm('/count', 555), {}, free)).toEqual([]);
  });

  it('tells anyone their id in private, never in a group', async () => {
    expect(await decide(dm('/myid', 42), {}, free)).toEqual([{ kind: 'send', chatId: 42, text: 'Your Telegram id is 42' }]);
    expect(await decide(group('/myid'), {}, free)).toEqual([]);
  });
});

describe('messages follow the copy rules', () => {
  it('no dashes, no "about" on money, no amounts', () => {
    const all = [...Object.values(TEXT).filter((t): t is string => typeof t === 'string'), TEXT.welcome('Ada')].join('\n');
    expect(all).not.toMatch(/[–—]| - /);
    expect(all).not.toMatch(/\babout\b/i);
    expect(all).not.toMatch(/₦\s?\d|\d+\s?G\$/);
    expect(all.toLowerCase()).not.toContain('minipay');
  });
});

describe('webhook', () => {
  const env = (store: KVNamespace) => ({ TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_BOT_ENABLED: 'true', TELEGRAM_OWNER_ID: OWNER, ORDER_STORE: store });
  const post = async (body: unknown, secret?: string) =>
    new Request('https://api.goodcash.xyz/telegram/webhook', { method: 'POST', headers: secret ? { 'X-Telegram-Bot-Api-Secret-Token': secret } : {}, body: JSON.stringify(body) });

  it('refuses updates without the secret header, and is off unless switched on', async () => {
    const { ns } = kv();
    const fetchFn = vi.fn();
    expect((await handleTelegramWebhook(await post(dm('/help')), env(ns), { fetchFn, readMoneyPeople: async () => 1 })).status).toBe(403);
    expect((await handleTelegramWebhook(await post(dm('/help'), 'wrong'), env(ns), { fetchFn, readMoneyPeople: async () => 1 })).status).toBe(403);
    expect((await handleTelegramWebhook(await post(dm('/help'), await webhookSecret(TOKEN)), { ...env(ns), TELEGRAM_BOT_ENABLED: 'false' }, { fetchFn, readMoneyPeople: async () => 1 })).status).toBe(404);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('replies through Telegram and remembers the group', async () => {
    const { ns, m } = kv();
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ ok: true })));
    const res = await handleTelegramWebhook(await post(group('how do I claim?'), await webhookSecret(TOKEN)), env(ns), { fetchFn, readMoneyPeople: async () => 1 });
    expect(res.status).toBe(200);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`);
    expect(JSON.parse(init.body as string)).toMatchObject({ chat_id: -100, text: TEXT.claim, reply_parameters: { message_id: 9 } });
    expect(m.has('tg:chat:-100')).toBe(true);
  });
});

describe('schedule', () => {
  const env = (store: KVNamespace) => ({ TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_BOT_ENABLED: 'true', TELEGRAM_OWNER_ID: OWNER, ORDER_STORE: store });
  const ok = () => vi.fn(async () => new Response(JSON.stringify({ ok: true })));

  it('sets the webhook and commands once', async () => {
    const { ns } = kv();
    const fetchFn = ok();
    const morning = Date.UTC(2026, 11, 10, 8); // 9:00 Lagos: no count yet
    await runTelegramSchedule(env(ns), 'https://api.goodcash.xyz', { fetchFn, readMoneyPeople: async () => 90, now: () => morning });
    const methods = fetchFn.mock.calls.map((c) => (c as unknown as [string])[0].split('/').pop());
    expect(methods).toEqual(['setWebhook', 'setMyCommands']);
    const hook = JSON.parse((fetchFn.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(hook).toMatchObject({ url: 'https://api.goodcash.xyz/telegram/webhook', secret_token: await webhookSecret(TOKEN) });
    await runTelegramSchedule(env(ns), 'https://api.goodcash.xyz', { fetchFn, readMoneyPeople: async () => 90, now: () => morning });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('sends the founder one count each evening, with the change since the last one', async () => {
    const { ns } = kv();
    const fetchFn = ok();
    const evening = (day: number) => Date.UTC(2026, 11, day, 19, 30); // 20:30 Lagos
    await runTelegramSchedule(env(ns), 'https://x', { fetchFn, readMoneyPeople: async () => 90, now: () => evening(10) });
    await runTelegramSchedule(env(ns), 'https://x', { fetchFn, readMoneyPeople: async () => 91, now: () => evening(10) });
    await runTelegramSchedule(env(ns), 'https://x', { fetchFn, readMoneyPeople: async () => 101, now: () => evening(11) });
    const counts = fetchFn.mock.calls
      .map((c) => c as unknown as [string, RequestInit])
      .filter(([u]) => u.endsWith('/sendMessage'))
      .map(([, i]) => JSON.parse(i.body as string));
    expect(counts).toHaveLength(2);
    expect(counts.every((c) => c.chat_id === 555)).toBe(true);
    expect(counts[0].text).toContain('moved money (cash out or top up): 90');
    expect(counts[1].text).toContain('New since 10 December evening: 11');
  });

  it('does nothing when switched off', async () => {
    const { ns } = kv();
    const fetchFn = ok();
    await runTelegramSchedule({ ...env(ns), TELEGRAM_BOT_ENABLED: '' }, 'https://x', { fetchFn, readMoneyPeople: async () => 1 });
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('count text', () => {
  it('says how many to go, and when the goal is reached', () => {
    expect(countText(82, null)).toContain('368 to go');
    expect(countText(82, null)).toContain('by 31 January');
    expect(countText(450, null)).toContain('Reached');
  });
});

describe('tagging new members', () => {
  it('uses @username when there is one, otherwise a mention link with the name made safe', () => {
    expect(mentionOf({ id: 5, first_name: 'Ada', username: 'ada_ng' })).toBe('@ada_ng');
    expect(mentionOf({ id: 6, first_name: '<b>Ola</b> & co' })).toBe('<a href="tg://user?id=6">&lt;b&gt;Ola&lt;/b&gt; &amp; co</a>');
  });
  it('the welcome text itself is safe to send as HTML', () => {
    expect(TEXT.welcome('X')).not.toMatch(/[<>&]/);
  });
});

describe('the questions people really ask (22 Dec 2026)', () => {
  const cases: Array<[string, string]> = [
    ['How do I send G$ to my friend?', 'send'],
    ['How can I change my username?', 'name'],
    ['how do I ask someone to pay me?', 'ask'],
    ['What is the rate today?', 'rate'],
    ['How much is 10000 G$ in naira?', 'rate'],
    ['what are the charges?', 'fees'],
    ['My cash out failed, what do I do?', 'problem'],
    ['I was refunded, how do I get my money?', 'problem'],
    ['The app is not working', 'problem'],
    ['I cannot log in', 'problem'],
    ['e never enter my account o', 'naira'],
    ['I no see my money', 'naira'],
    ['how do I connect my wallet?', 'wallet'],
    ['how do I send my G$ to my bank?', 'cashout'],
    ['my naira has not arrived', 'naira'],
    ['is this legit?', 'safety'],
    ['My name is Tunde, how do I cash out?', 'cashout'],
    ['How do I cash out from my wallet?', 'cashout'],
  ];
  it.each(cases)('%s → %s', (q, t) => expect(topicOf(q)).toBe(t));

  it('Pidgin questions count as questions in groups', () => {
    expect(looksLikeQuestion('e never enter my account o')).toBe(true);
    expect(looksLikeQuestion('I no see my money')).toBe(true);
    expect(looksLikeQuestion('wetin be the rate')).toBe(true);
  });

  it('the rate answer uses the live price, and still helps when it is not available', () => {
    expect(rateText(1486.14)).toContain('$1 = ₦1,486.');
    expect(rateText(null)).not.toContain('₦');
    expect(rateText(null)).toContain('Cash out screen');
  });

  it('/rate and a rate question become a live rate answer', async () => {
    expect(await decide(dm('/rate'), {}, free)).toEqual([{ kind: 'rate', chatId: 7 }]);
    expect(await decide(group('What is the rate today?'), {}, free)).toEqual([{ kind: 'rate', chatId: -100, replyTo: 9 }]);
  });

  it('a GoodCash question with no answer: one reply in the group, and the founder is told', async () => {
    const out = await decide(group('Does GoodCash have a dark colour?'), { TELEGRAM_OWNER_ID: OWNER }, free);
    expect(out[0]).toEqual({ kind: 'send', chatId: -100, text: TEXT.unknownGroup, replyTo: 9 });
    expect(out[1]).toMatchObject({ kind: 'send', chatId: 555 });
    expect((out[1] as { text: string }).text).toContain('Does GoodCash have a dark colour?');
    expect((out[1] as { text: string }).text).toContain('the group GoodCash');
  });

  it('stays quiet on group questions that are not about GoodCash', async () => {
    expect(await decide(group('who is watching the match tonight?'), { TELEGRAM_OWNER_ID: OWNER }, free)).toEqual([]);
  });

  it('a private question with no answer says the team was told, and tells the founder', async () => {
    const out = await decide(dm('Does GoodCash have a dark colour?'), { TELEGRAM_OWNER_ID: OWNER }, free);
    expect(out[0]).toEqual({ kind: 'send', chatId: 7, text: TEXT.unknownPrivate });
    expect(out[1]).toMatchObject({ kind: 'send', chatId: 555 });
  });

  it('the founder is not told twice within a minute from the same chat, and never about their own messages', async () => {
    expect(await decide(dm('Does GoodCash have a dark colour?'), { TELEGRAM_OWNER_ID: OWNER }, busy)).toEqual([{ kind: 'send', chatId: 7, text: TEXT.unknownPrivate }]);
    const own = await decide(dm('Does GoodCash have a dark colour?', 555), { TELEGRAM_OWNER_ID: OWNER }, free);
    expect(own).toEqual([{ kind: 'send', chatId: 555, text: TEXT.unknownPrivate }]);
  });

  it('never answers our own channel posts copied into the group', async () => {
    const post = 'Someone owes you G$? Send them a link instead of your 0x address.';
    expect(await decide(group(post, { is_automatic_forward: true, from: { id: 777000, first_name: 'Telegram' }, sender_chat: { id: -1001 } }), { TELEGRAM_OWNER_ID: OWNER }, free)).toEqual([]);
    expect(await decide(group(post, { sender_chat: { id: -1001 } }), { TELEGRAM_OWNER_ID: OWNER }, free)).toEqual([]);
  });

  it('pasted secret words get a warning and are never passed on', async () => {
    const seed = 'apple river stone cloud happy tiger lemon music paper green window orange';
    expect(looksLikeSeed(seed)).toBe(true);
    expect(looksLikeSeed('how do I cash out my G$ to my bank account today please help me')).toBe(false);
    expect(looksLikeSeed('apple river stone')).toBe(false);
    expect(await decide(dm(seed), { TELEGRAM_OWNER_ID: OWNER }, free)).toEqual([{ kind: 'send', chatId: 7, text: TEXT.seed }]);
    expect(await decide(group(seed), { TELEGRAM_OWNER_ID: OWNER }, free)).toEqual([{ kind: 'send', chatId: -100, text: TEXT.seed, replyTo: 9 }]);
  });

  it('the note to the founder is plain and short', () => {
    const n = ownerNote({ chat: { type: 'private' }, from: { id: 9, first_name: 'Ada' } }, 'x'.repeat(900));
    expect(n).toContain('a private chat');
    expect(n).toContain('Ada (id 9)');
    expect(n.length).toBeLessThan(700);
  });

  it('the old "reply here and an admin will check" promise is gone', () => {
    expect(TEXT.naira).not.toMatch(/reply here/i);
    expect(TEXT.naira).toContain('Contact support');
  });
});

describe('everyday questions it used to miss (30 Dec 2026)', () => {
  const cases: Array<[string, string]> = [
    ['Where can I add my bank details in the app?', 'bank'], ['How do I add my bank?', 'bank'], ['how do i change my bank account', 'bank'],
    ['which banks do you support', 'bank'], ['Is Opay supported?', 'bank'], ['can i use palmpay', 'bank'],
    ['I sent to the wrong bank', 'wrongBank'],
    ['How do I get the bonus?', 'bonus'], ['what is the first cash out bonus', 'bonus'], ['I have claimed 3 days where is my bonus', 'bonus'], ['i no see the bonus', 'bonus'],
    ['how can i vote', 'vote'], ['where do i vote for goodcash', 'vote'],
    ['How do I invite friends?', 'invite'], ['is there referral', 'invite'],
    ['What is G$?', 'about'], ['what is goodcash', 'about'], ['how to start', 'about'], ['wetin be goodcash', 'about'],
    ['is this app safe', 'safety'], ['how do i download the app', 'install'], ['is there an app on play store', 'install'],
    ['where is my history', 'history'], ['how long does it take', 'naira'], ['how long does cash out take', 'naira'], ['how long before I can claim again', 'claim'],
    ['how do i contact support', 'support'], ['is it available in ghana', 'country'], ['can i use it outside nigeria', 'country'],
    ['where can i see my balance', 'wallet'], ['my balance is zero', 'wallet'], ['how can i earn more g$', 'earn'],
    ['how many G$ can i cash out', 'maximum'], ['what is the maximum', 'maximum'], ['do i need bvn', 'id'], ['do you need kyc', 'id'],
    // Still right after the new topics
    ['my opay has not received the money', 'naira'], ['how do I cash out to my bank account', 'cashout'], ['what is the minimum', 'minimum'], ['How do I cash out?', 'cashout'],
  ];
  it.each(cases)('%s → %s', (q, t) => {
    expect(topicOf(q)).toBe(t);
    expect(looksLikeQuestion(q)).toBe(true);
  });

  it('two people asking the same thing both get an answer; the same person is not answered twice', async () => {
    const taken = new Set<string>();
    const cool: Cooldowns = { take: async (k) => !taken.has(k) && !!taken.add(k) };
    const ask = (id: number) => decide(group('How do I add my bank?', { from: { id, first_name: 'Ada' } }), {}, cool);
    expect(await ask(1)).toHaveLength(1);
    expect(await ask(2)).toHaveLength(1);
    expect(await ask(1)).toEqual([]);
  });

  it('talks about the bonus only while it is running', async () => {
    const on = { FIRST_BONUS_ENABLED: 'true', FIRST_BONUS_UNTIL: '2027-01-31T22:59:59Z' };
    const said = async (env: object, at: string) => ((await decide(dm('/bonus'), env, free, Date.parse(at)))[0] as { text: string }).text;
    expect(await said(on, '2026-12-30T12:00:00Z')).toBe(TEXT.bonus);
    expect(await said(on, '2027-02-01T00:00:00Z')).toBe(TEXT.bonusOff);
    expect(await said({ ...on, FIRST_BONUS_ENABLED: 'false' }, '2026-12-30T12:00:00Z')).toBe(TEXT.bonusOff);
  });

  it('never says how many bonuses there are', () => expect(TEXT.bonus).not.toMatch(/50/));

  it('happy messages in the group stay unanswered', async () => {
    for (const m of ['I just cashed out and got my money in my bank, thank you', 'Voted for GoodCash!', 'Got my bonus, thanks']) expect(await decide(group(m), {}, free)).toEqual([]);
  });
});
