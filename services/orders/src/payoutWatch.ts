// Payout price watch: every scheduled run, ask the payout partner for a naira price on Celo at a small and a
// larger amount. When the larger amount has no provider, liquidity is low; when even the small one has none,
// cash out is paused for customers and partners. Email the support inbox once on every change, so we hear about
// it before customers do, and again when it is back.

export type PayoutHealth = 'ok' | 'low' | 'down';

export interface PayoutWatchEnv {
  ORDER_STORE: KVNamespace;
  PAYCREST_BASE_URL?: string;
  RESEND_API_KEY?: string;
  SUPPORT_INBOX?: string;
  RESEND_FROM?: string;
}

export const PAYOUT_WATCH_KEY = 'payout-watch:state';
const SMALL_USDT = 5;
const LARGE_USDT = 100;

interface Probe {
  ok: boolean;
  rate: number | null;
  message: string;
}

async function probe(env: PayoutWatchEnv, amount: number, fetchFn: typeof fetch): Promise<Probe> {
  const base = env.PAYCREST_BASE_URL || 'https://api.paycrest.io';
  try {
    const res = await fetchFn(`${base}/v2/rates/celo/USDT/${amount}/NGN?side=sell`, { headers: { Accept: 'application/json' } });
    const body = (await res.json().catch(() => ({}))) as { message?: string; data?: { sell?: { rate?: unknown } } };
    const rate = Number(body?.data?.sell?.rate);
    if (res.ok && Number.isFinite(rate) && rate > 0) return { ok: true, rate, message: 'ok' };
    return { ok: false, rate: null, message: `${res.status} ${String(body?.message ?? '').slice(0, 160)}` };
  } catch (e) {
    return { ok: false, rate: null, message: `unreachable: ${(e as Error)?.message ?? e}` };
  }
}

export function healthFrom(small: Probe, large: Probe): PayoutHealth {
  if (!small.ok) return 'down';
  if (!large.ok) return 'low';
  return 'ok';
}

const SUBJECTS: Record<PayoutHealth, string> = {
  down: '[GoodCash] Cash out is PAUSED: no naira provider on Celo',
  low: '[GoodCash] Naira liquidity is LOW on Celo',
  ok: '[GoodCash] Cash out is back: naira price on Celo is working',
};

function emailText(health: PayoutHealth, previous: PayoutHealth, small: Probe, large: Probe, now: number): string {
  const when = new Date(now).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  const lines = [
    health === 'down'
      ? 'The payout partner (Paycrest) has no NGN provider on Celo, even for a small amount. Customers and partner apps see "Cash out is paused". Nothing is lost: no order can be made without a price.'
      : health === 'low'
      ? `Small cash outs still work, but a ${LARGE_USDT} USDT cash out has no NGN provider on Celo. Bigger customers may be blocked, and it can turn into a full pause.`
      : 'The NGN price on Celo is back for both small and larger amounts. Cash out works again; the app picks it up within a minute.',
    '',
    `Seen at: ${when} (was: ${previous})`,
    `${SMALL_USDT} USDT: ${small.ok ? `rate ${small.rate}` : small.message}`,
    `${LARGE_USDT} USDT: ${large.ok ? `rate ${large.rate}` : large.message}`,
  ];
  if (health !== 'ok') {
    lines.push('', 'What to do: message the Paycrest team on Telegram with the lines above and ask when an NGN provider will take Celo orders again.');
  }
  return lines.join('\n');
}

export async function watchPayoutPrice(
  env: PayoutWatchEnv,
  now = Date.now(),
  fetchFn: typeof fetch = fetch,
): Promise<{ health: PayoutHealth; changed: boolean }> {
  const [small, large] = await Promise.all([probe(env, SMALL_USDT, fetchFn), probe(env, LARGE_USDT, fetchFn)]);
  const health = healthFrom(small, large);
  const saved = (await env.ORDER_STORE.get(PAYOUT_WATCH_KEY, 'json').catch(() => null)) as { health?: PayoutHealth; since?: number } | null;
  const previous: PayoutHealth = saved?.health ?? 'ok';
  const changed = health !== previous;
  if (changed || !saved) {
    await env.ORDER_STORE.put(PAYOUT_WATCH_KEY, JSON.stringify({ health, since: now }));
  }
  if (!changed) return { health, changed };

  console.error(`[payout-watch] ${previous} -> ${health} (small: ${small.message}, large: ${large.message})`);
  if (env.RESEND_API_KEY && env.SUPPORT_INBOX) {
    try {
      await fetchFn('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: env.RESEND_FROM || 'GoodCash Alerts <onboarding@resend.dev>',
          to: [env.SUPPORT_INBOX],
          subject: SUBJECTS[health],
          text: emailText(health, previous, small, large, now),
        }),
      });
    } catch (e) {
      console.error('[payout-watch] alert email failed:', e);
    }
  }
  return { health, changed };
}

/** The last saved state, for /health: partners and our own checks can see a pause without guessing. */
export async function payoutHealth(env: PayoutWatchEnv): Promise<{ health: PayoutHealth; since: number | null }> {
  const saved = (await env.ORDER_STORE.get(PAYOUT_WATCH_KEY, 'json').catch(() => null)) as { health?: PayoutHealth; since?: number } | null;
  return { health: saved?.health ?? 'ok', since: saved?.since ?? null };
}
