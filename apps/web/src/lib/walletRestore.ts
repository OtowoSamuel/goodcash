import { getWalletProvider } from './router';
import { restoreMagic } from './magicWallet';
import { isWalletConnectProvider, restoreWalletConnect } from './walletConnect';
import { okxProvider, restoreOkx } from './okxWallet';
import { safeStorage } from './safeStorage';
import { reportIssue } from './diag';

/**
 * Reopening a saved wallet when GoodCash starts. Email login is a big download, so it used to slow down everyone,
 * GoodWallet users included. Now the kind of wallet used last time is tried first, and each reopen is timed
 * (one log line) so we know the real wait on people's phones.
 */

export type WalletKind = 'magic' | 'wc' | 'okx';
const KIND_KEY = 'goodcash_last_kind';
/** After this long the app stops waiting and shows Welcome. */
export const RESTORE_TIMEOUT_MS = 8000;

export function readLastKind(): WalletKind | null {
  const k = safeStorage.getItem(KIND_KEY);
  return k === 'magic' || k === 'wc' || k === 'okx' ? k : null;
}

/** Which kind of wallet is connected right now (call after a connect or a restore). */
export function currentKind(): WalletKind {
  const p = getWalletProvider();
  if (isWalletConnectProvider(p)) return 'wc';
  try {
    if (p && p === okxProvider()) return 'okx';
  } catch {
    // no OKX here
  }
  return 'magic';
}

export function saveLastKind(): void {
  safeStorage.setItem(KIND_KEY, currentKind());
}

type Restorer = () => Promise<string | null>;

/** The order to try: last time's kind first, then the rest (email login last unless it was used last time). */
export function restoreOrder(last: WalletKind | null, r: Record<WalletKind, Restorer>): Restorer[] {
  const order: WalletKind[] = last === 'wc' ? ['wc', 'magic', 'okx'] : last === 'okx' ? ['okx', 'wc', 'magic'] : ['magic', 'wc', 'okx'];
  return order.map((k) => r[k]);
}

export async function restoreInOrder(
  onWcDisconnect: () => void,
  r: Record<WalletKind, Restorer> = { magic: restoreMagic, wc: () => restoreWalletConnect(onWcDisconnect), okx: () => restoreOkx() },
  now: () => number = () => Date.now(),
): Promise<string | null> {
  const last = readLastKind();
  const start = now();
  let account: string | null = null;
  for (const step of restoreOrder(last, r)) {
    try {
      account = await step();
    } catch {
      account = null;
    }
    if (account) break;
  }
  const ms = now() - start;
  // One line per app open with a saved wallet: how long reopening took, and what was tried first
  reportIssue('wallet_restore', new Error(`ms=${ms} first=${last ?? 'none'} got=${account ? currentKind() : 'none'}`));
  return account;
}
