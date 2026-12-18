// Top-up price watch: the other side of the payout watch. Every scheduled run, ask the payout partner (Paycrest)
// for a naira-to-dollars price on Base at a few sizes. On 7 Dec 2026 its only NGN provider took top-ups up to about
// $0.90 and none above, so every real top-up was refused with a vague message, and nobody was told: the payout watch
// only checks the cash-out side.
//
// The saved state lets the top-up quote say plainly what works ("the most you can add" or "paused"), and the support
// inbox gets one email on every change.

import type { PayoutHealth } from './payoutWatch';

export interface OnrampWatchEnv {
  ORDER_STORE: KVNamespace;
  PAYCREST_BASE_URL?: string;
  RESEND_API_KEY?: string;
  SUPPORT_INBOX?: string;
  RESEND_FROM?: string;
}

export const ONRAMP_WATCH_KEY = 'onramp-watch:state';
/** Dollar sizes checked, smallest first. The smallest is the least a top-up can deliver; the largest counts as full. */
export const ONRAMP_SIZES = [0.5, 0.75, 1, 2, 5, 20, 100] as const;

export interface OnrampWatchState {
  health: PayoutHealth;
  /** Largest checked size (dollars) with a provider, counting up from the smallest; null when the smallest has none */
  maxUsd: number | null;
  /** Naira per dollar at the smallest size; null when it has no price */
  rate: number | null;
  since: number;
}

interface Probe {
  usd: number;
  rate: number | null;
  message: string;
}

async function probe(env: OnrampWatchEnv, usd: number, fetchFn: typeof fetch): Promise<Probe> {
  const base = env.PAYCREST_BASE_URL || 'https://api.paycrest.io';
  try {
    const res = await fetchFn(`${base}/v2/rates/base/USDC/${usd}/NGN?side=buy`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
    const body = (await res.json().catch(() => ({}))) as { message?: string; data?: { buy?: { rate?: unknown } } };
    const rate = Number(body?.data?.buy?.rate);
    if (res.ok && Number.isFinite(rate) && rate > 0) return { usd, rate, message: 'ok' };
    return { usd, rate: null, message: `${res.status} ${String(body?.message ?? '').slice(0, 160)}` };
  } catch (e) {
    return { usd, rate: null, message: `unreachable: ${(e as Error)?.message ?? e}` };
  }
}

export function onrampHealthFrom(probes: Probe[]): Omit<OnrampWatchState, 'since'> {
  if (probes[0].rate === null) return { health: 'down', maxUsd: null, rate: null };
  let maxUsd = probes[0].usd;
  for (const p of probes.slice(1)) {
    if (p.rate === null) break;
    maxUsd = p.usd;
  }
  return { health: maxUsd === probes[probes.length - 1].usd ? 'ok' : 'low', maxUsd, rate: probes[0].rate };
}

/** The most naira one top-up can be right now, rounded down to ₦100; null when there is no limit or no price */
export function onrampMaxNaira(state: OnrampWatchState | null): number | null {
  if (!state || state.health !== 'low' || state.maxUsd === null || state.rate === null) return null;
  return Math.floor((state.maxUsd * state.rate) / 100) * 100;
}

function emailText(state: OnrampWatchState, previous: PayoutHealth, probes: Probe[]): string {
  const when = new Date(state.since).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  const max = onrampMaxNaira(state);
  const head =
    state.health === 'down'
      ? 'The payout partner (Paycrest) has no provider turning naira into dollars on Base, even for a small amount. Adding G$ or CELO with naira is paused: customers see "paused right now" before paying anything.'
      : state.health === 'low'
      ? `Paycrest only has a provider for top-ups up to about $${state.maxUsd} (about ₦${max?.toLocaleString('en-US')}). Bigger top-ups are refused before anyone pays ("the most you can add is ..."). Small amounts may also be too small for the swap to G$, so G$ top-ups can be fully blocked.`
      : 'Paycrest has a provider for top-ups again at every size checked. Adding G$ with naira works again.';
  const lines = [head, '', `Seen at: ${when} (was: ${previous})`, ...probes.map((p) => `$${p.usd}: ${p.rate === null ? p.message : `rate ${p.rate}`}`)];
  if (state.health !== 'ok') lines.push('', 'What to do: message the Paycrest team on Telegram with the lines above and ask when an NGN to USDC provider on Base will take orders again.');
  return lines.join('\n');
}

const SUBJECTS: Record<PayoutHealth, string> = {
  down: '[GoodCash] Adding G$ with naira is PAUSED: no naira provider (Paycrest)',
  low: '[GoodCash] Adding G$ with naira is LIMITED: naira liquidity is low (Paycrest)',
  ok: '[GoodCash] Adding G$ with naira is back (Paycrest)',
};

export async function watchOnrampPrice(env: OnrampWatchEnv, now = Date.now(), fetchFn: typeof fetch = fetch): Promise<{ state: OnrampWatchState; changed: boolean }> {
  const probes = await Promise.all(ONRAMP_SIZES.map((usd) => probe(env, usd, fetchFn)));
  const previous = (await env.ORDER_STORE.get(ONRAMP_WATCH_KEY, 'json').catch(() => null)) as OnrampWatchState | null;
  const state: OnrampWatchState = { ...onrampHealthFrom(probes), since: now };
  const changed = !previous || previous.health !== state.health || previous.maxUsd !== state.maxUsd;
  // Saved every run: the rate moves, and the top-up quote works out the naira limit from it
  await env.ORDER_STORE.put(ONRAMP_WATCH_KEY, JSON.stringify(changed ? state : { ...state, since: previous.since }));
  // The first run only sets the starting point, unless top-ups are already in trouble
  if (!changed || (!previous && state.health === 'ok')) return { state, changed };

  const was: PayoutHealth = previous?.health ?? 'ok';
  console.error(`[onramp-watch] ${was} -> ${state.health} (up to $${state.maxUsd})`);
  if (env.RESEND_API_KEY && env.SUPPORT_INBOX) {
    try {
      await fetchFn('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: env.RESEND_FROM || 'GoodCash Alerts <onboarding@resend.dev>',
          to: [env.SUPPORT_INBOX],
          subject: SUBJECTS[state.health],
          text: emailText(state, was, probes),
        }),
      });
    } catch (e) {
      console.error('[onramp-watch] alert email failed:', e);
    }
  }
  return { state, changed };
}

export async function readOnrampWatch(store: Pick<KVNamespace, 'get'>): Promise<OnrampWatchState | null> {
  return ((await store.get(ONRAMP_WATCH_KEY, 'json').catch(() => null)) as OnrampWatchState | null) ?? null;
}
