import { ORDERS_API_BASE } from './rate';
import { refFromSearch, savedReferral } from './referral';

/**
 * Tells the server how far someone with a friend's link got, so we can see where people stop (founder's view of invites,
 * 1 Jan 2027). Only a random code, the wallet and the step: no name, email or bank. For counting only: it never holds up
 * the screen, never shows an error, and nothing is paid because of it. The server saves it only while invites are on.
 */
const ID_KEY = 'goodcash_ref_id';
const SENT_KEY = 'goodcash_ref_sent';

/** A random code for this phone, so opening the link twice counts once */
function phoneId(): string {
  const old = localStorage.getItem(ID_KEY);
  if (old && /^[0-9a-f]{16}$/.test(old)) return old;
  const id = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
  localStorage.setItem(ID_KEY, id);
  return id;
}

function send(body: Record<string, string>, once: string | null, fetchFn: typeof fetch): void {
  try {
    const sent = (localStorage.getItem(SENT_KEY) ?? '').split(',');
    if (once && sent.includes(once)) return;
    void fetchFn(`${ORDERS_API_BASE}/invite/step`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true })
      .then(async (res) => {
        // Kept as sent only when the server saved it, so it is tried again once invites are on
        if (once && ((await res.json()) as { ok?: boolean }).ok) localStorage.setItem(SENT_KEY, [...(localStorage.getItem(SENT_KEY) ?? '').split(',').filter(Boolean), once].slice(-10).join(','));
      })
      .catch(() => undefined);
  } catch {
    // Blocked storage or an old browser: this person is simply not counted
  }
}

/** Opened a friend's link, just now */
export function reportInviteLink(search: string = window.location.search, fetchFn: typeof fetch = fetch): void {
  try {
    const ref = refFromSearch(search);
    if (ref && savedReferral()?.toLowerCase() === ref) send({ step: 'link', ref, id: phoneId() }, 'link', fetchFn);
  } catch {
    // as above
  }
}

/** Signed in with an invite waiting */
export function reportInviteSignIn(wallet: string, fetchFn: typeof fetch = fetch): void {
  try {
    const ref = savedReferral(wallet);
    if (ref) send({ step: 'in', wallet, ref, id: phoneId() }, `in:${wallet.toLowerCase()}`, fetchFn);
  } catch {
    // as above
  }
}

/** Went to GoodDollar to verify, or something went wrong. Only for someone who came with an invite */
export function reportInviteStep(wallet: string, step: 'tap', why?: undefined, fetchFn?: typeof fetch): void;
export function reportInviteStep(wallet: string, step: 'join' | 'claim', why: string, fetchFn?: typeof fetch): void;
export function reportInviteStep(wallet: string, step: string, why?: string, fetchFn: typeof fetch = fetch): void {
  if (savedReferral(wallet)) send({ step, wallet, ...(why ? { why } : {}) }, null, fetchFn);
}
