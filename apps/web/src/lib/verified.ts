import { useCallback, useEffect, useState } from 'react';
import { ORDERS_API_BASE } from './rate';

/**
 * Only GoodDollar-verified people can add G$ with naira or cash out. The server enforces it when an order is
 * created; this is the friendly front door, so a person learns it up front instead of at the end of a form.
 * If the check cannot be made, the screen lets them go on: the server still decides.
 */

export type VerifiedStatus = 'checking' | 'verified' | 'not_verified' | 'unknown';

/** The answer and, when not verified, whether GoodDollar verified them before (a second check). Throws when unreadable. */
export async function fetchVerifiedDetail(wallet: string): Promise<{ verified: boolean; again: boolean }> {
  const res = await fetch(`${ORDERS_API_BASE}/verified?wallet=${wallet}`);
  if (!res.ok) throw new Error('verification check unavailable');
  const body = (await res.json()) as { required?: boolean; verified?: boolean; reverify?: boolean };
  // A server that does not require it behaves as "everyone is fine". An answer we do not understand is "could not tell", never "no".
  if (body.required === false) return { verified: true, again: false };
  if (typeof body.verified !== 'boolean') throw new Error('verification check unreadable');
  return { verified: body.verified, again: !body.verified && body.reverify === true };
}

/** true or false; throws when the answer could not be read */
export async function fetchVerified(wallet: string): Promise<boolean> {
  return (await fetchVerifiedDetail(wallet)).verified;
}

/**
 * Follows a wallet's verification. Asks again when the person comes back to the tab (they leave to verify), and
 * on demand. A person already known to be verified is not asked again.
 */
export function useVerified(wallet: string | null): { status: VerifiedStatus; again: boolean; recheck: () => Promise<VerifiedStatus> } {
  const [state, setState] = useState<{ wallet: string | null; status: VerifiedStatus; again?: boolean }>({ wallet: null, status: 'unknown' });

  const check = useCallback(async (): Promise<VerifiedStatus> => {
    if (!wallet) return 'unknown';
    let next: VerifiedStatus;
    let again = false;
    try {
      const d = await fetchVerifiedDetail(wallet);
      next = d.verified ? 'verified' : 'not_verified';
      again = d.again;
    } catch {
      next = 'unknown';
    }
    setState((s) => (s.wallet === wallet && s.status === 'verified' && next === 'unknown' ? s : { wallet, status: next, again }));
    return next;
  }, [wallet]);

  useEffect(() => {
    if (!wallet) return;
    setState({ wallet, status: 'checking' });
    void check();
    const onFocus = () => {
      if (document.visibilityState === 'visible') void check();
    };
    document.addEventListener('visibilitychange', onFocus);
    return () => document.removeEventListener('visibilitychange', onFocus);
  }, [wallet, check]);

  const mine = !!wallet && state.wallet === wallet;
  return { status: mine ? state.status : 'unknown', again: mine && !!state.again, recheck: check };
}
