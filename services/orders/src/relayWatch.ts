// Relay watch: every scheduled run, ask the swap service (Relay) for a price from dollars on Base to G$ (and CELO) on
// Celo, at a few sizes. Relay keeps quoting even when it cannot deliver: on 6 Dec 2026 a ₦1,029 top-up (about $0.70)
// was quoted about twice the real G$ amount, and the delivery was rejected and refunded. So a price far from the
// normal price at a larger size counts as broken, just like no price at all.
//
// The saved state is used before a customer pays (the top-up quote refuses amounts in a broken range) and before they
// sign the conversion. The support inbox gets one email on every change, like the payout watch.

import type { PayoutHealth } from './payoutWatch';

export type RelayAsset = 'g' | 'celo';

export interface RelayWatchEnv {
  ORDER_STORE: KVNamespace;
  RELAY_API_KEY?: string;
  RESEND_API_KEY?: string;
  SUPPORT_INBOX?: string;
  RESEND_FROM?: string;
}

export const RELAY_WATCH_KEY = 'relay-watch:state';
/** Dollar sizes checked, smallest first. The last one sets the normal price. */
export const RELAY_SIZES = [0.7, 1.5, 3, 20] as const;
/** A price this far from the normal price (either way) is treated as broken */
export const RELAY_MAX_DRIFT = 0.2;

const BASE_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const ASSET_ADDRESS: Record<RelayAsset, string> = { g: '0x62B8B11039FcfE5aB0C56E502b1C372A3d2a9c7A', celo: '0x0000000000000000000000000000000000000000' };
/** Any real-looking wallet works for a price; nothing is ever signed or sent for these checks */
const PRICE_ONLY_USER = '0x8a1bbC438D92802e6883b19CA85C57b55768f3b3';

export interface AssetHealth {
  health: PayoutHealth;
  /** Smallest checked size (dollars) whose price looks right; null when none does */
  minUsd: number | null;
  /** Units of the asset per dollar at the largest size; null when it has no price */
  refPerUsd: number | null;
}
export interface RelayWatchState {
  g: AssetHealth;
  celo: AssetHealth;
  since: number;
}

interface Probe {
  usd: number;
  perUsd: number | null;
  message: string;
}

async function probe(env: RelayWatchEnv, asset: RelayAsset, usd: number, fetchFn: typeof fetch): Promise<Probe> {
  try {
    const res = await fetchFn('https://api.relay.link/quote/v2', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(env.RELAY_API_KEY ? { 'x-api-key': env.RELAY_API_KEY } : {}) },
      body: JSON.stringify({
        user: PRICE_ONLY_USER,
        recipient: PRICE_ONLY_USER,
        originChainId: 8453,
        originCurrency: BASE_USDC,
        destinationChainId: 42220,
        destinationCurrency: ASSET_ADDRESS[asset],
        tradeType: 'EXACT_INPUT',
        amount: String(Math.round(usd * 1e6)),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => ({}))) as { message?: string; details?: { currencyOut?: { amount?: string } } };
    const out = body?.details?.currencyOut?.amount;
    if (res.ok && typeof out === 'string' && /^\d+$/.test(out) && out !== '0') return { usd, perUsd: Number(BigInt(out)) / 1e18 / usd, message: 'ok' };
    return { usd, perUsd: null, message: `${res.status} ${String(body?.message ?? '').slice(0, 160)}` };
  } catch (e) {
    return { usd, perUsd: null, message: `unreachable: ${(e as Error)?.message ?? e}` };
  }
}

/** True when this price is missing or too far from the normal price */
export function priceLooksWrong(perUsd: number | null, refPerUsd: number | null): boolean {
  if (perUsd === null || !Number.isFinite(perUsd) || perUsd <= 0) return true;
  if (refPerUsd === null) return false; // nothing to compare with: trust the price
  return Math.abs(perUsd / refPerUsd - 1) > RELAY_MAX_DRIFT;
}

export function assetHealth(probes: Probe[]): AssetHealth {
  const ref = probes[probes.length - 1];
  if (ref.perUsd === null) return { health: 'down', minUsd: null, refPerUsd: null };
  // The smallest size from which every larger size also looks right
  let minUsd: number | null = ref.usd;
  for (let i = probes.length - 2; i >= 0; i--) {
    if (priceLooksWrong(probes[i].perUsd, ref.perUsd)) break;
    minUsd = probes[i].usd;
  }
  return { health: minUsd === probes[0].usd ? 'ok' : 'low', minUsd, refPerUsd: ref.perUsd };
}

const LABEL: Record<RelayAsset, string> = { g: 'G$', celo: 'CELO' };

function emailText(state: RelayWatchState, previous: RelayWatchState | null, lines: string[]): string {
  const when = new Date(state.since).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  const part = (a: RelayAsset) => {
    const h = state[a];
    const was = previous?.[a].health ?? 'ok';
    if (h.health === 'down') return `${LABEL[a]}: PAUSED. Relay gives no price even for $20, so customers cannot add ${LABEL[a]}. (was ${was})`;
    if (h.health === 'low') return `${LABEL[a]}: LIMITED. Prices below $${h.minUsd} look wrong, so top-ups smaller than that are refused before anyone pays. (was ${was})`;
    return `${LABEL[a]}: working at every size checked. (was ${was})`;
  };
  return [
    'Relay, the swap service that turns the dollars from a naira top-up into G$ or CELO on Celo, changed.',
    '',
    part('g'),
    part('celo'),
    '',
    `Seen at: ${when}`,
    ...lines,
    '',
    'Customers who already paid keep their dollars safe in their own wallet and can tap "Get my G$" again later.',
    'If it stays like this, ask Relay (relay.link) about the G$ route on Celo.',
  ].join('\n');
}

export async function watchRelay(env: RelayWatchEnv, now = Date.now(), fetchFn: typeof fetch = fetch): Promise<{ state: RelayWatchState; changed: boolean }> {
  const run = (asset: RelayAsset) => Promise.all(RELAY_SIZES.map((usd) => probe(env, asset, usd, fetchFn)));
  const [g, celo] = await Promise.all([run('g'), run('celo')]);
  const previous = (await env.ORDER_STORE.get(RELAY_WATCH_KEY, 'json').catch(() => null)) as RelayWatchState | null;
  const state: RelayWatchState = { g: assetHealth(g), celo: assetHealth(celo), since: now };
  const changed = !previous || previous.g.health !== state.g.health || previous.celo.health !== state.celo.health || previous.g.minUsd !== state.g.minUsd || previous.celo.minUsd !== state.celo.minUsd;
  // Saved every run: the normal price moves, and the checks before paying and signing compare against it
  await env.ORDER_STORE.put(RELAY_WATCH_KEY, JSON.stringify(changed || !previous ? state : { ...state, since: previous.since }));
  if (!changed || !previous) return { state, changed };

  const lines = [...g, ...celo].map((p, i) => `${i < g.length ? 'G$' : 'CELO'} $${p.usd}: ${p.perUsd === null ? p.message : `${Math.round(p.perUsd)} per dollar`}`);
  console.error(`[relay-watch] G$ ${previous.g.health} -> ${state.g.health} (from $${state.g.minUsd}), CELO ${previous.celo.health} -> ${state.celo.health}`);
  if (env.RESEND_API_KEY && env.SUPPORT_INBOX) {
    const worst = state.g.health === 'down' || state.celo.health === 'down' ? 'PAUSED' : state.g.health === 'low' || state.celo.health === 'low' ? 'LIMITED' : 'back to normal';
    try {
      await fetchFn('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: env.RESEND_FROM || 'GoodCash Alerts <onboarding@resend.dev>',
          to: [env.SUPPORT_INBOX],
          subject: `[GoodCash] Adding G$ with naira is ${worst} (Relay)`,
          text: emailText(state, previous, lines),
        }),
      });
    } catch (e) {
      console.error('[relay-watch] alert email failed:', e);
    }
  }
  return { state, changed };
}

export async function readRelayWatch(store: Pick<KVNamespace, 'get'>): Promise<RelayWatchState | null> {
  return ((await store.get(RELAY_WATCH_KEY, 'json').catch(() => null)) as RelayWatchState | null) ?? null;
}
