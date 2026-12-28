/**
 * The @name of a wallet G$ was sent to, for History and Recent activity ("Sent to @tunde" with the address second).
 * Names come from the same lookup Send uses (findProfile by wallet), are kept on this device so each wallet is looked
 * up once, and are re-checked after a week (a day when the wallet had no name). A failed lookup is retried next visit.
 */
import React from 'react';
import { findProfile } from './profile';

const KEY = 'goodcash_sent_names';
const NAME_TTL = 7 * 24 * 3600_000;
const NONE_TTL = 24 * 3600_000;

type Entry = { n: string | null; t: number };
let cache: Record<string, Entry> | null = null;
const inFlight = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;

function load(): Record<string, Entry> {
  if (cache) return cache;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    cache = raw ? (JSON.parse(raw) as Record<string, Entry>) : {};
  } catch {
    cache = {};
  }
  return cache;
}

function save(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(load()));
  } catch {
    /* storage full or blocked: names still show this visit */
  }
}

function changed(): void {
  version += 1;
  listeners.forEach((l) => l());
}

/** The known @name for this wallet (without the @), or null */
export function sentName(wallet: string | undefined | null): string | null {
  if (!wallet) return null;
  return load()[wallet.toLowerCase()]?.n ?? null;
}

/** Remember a name we already know (the person typed @name in Send), so History shows it at once */
export function rememberSentName(wallet: string, name: string | null): void {
  load()[wallet.toLowerCase()] = { n: name, t: Date.now() };
  save();
  changed();
}

/** The short address used next to or instead of a name: 0x12…abcd */
export function shortWallet(wallet: string): string {
  return `${wallet.slice(0, 4)}…${wallet.slice(-4)}`;
}

/** Look up names for these wallets (once each) and re-render when they arrive */
export function useSentNames(wallets: (string | undefined | null)[]): number {
  const [, setTick] = React.useState(0);
  React.useEffect(() => {
    const l = () => setTick((n) => n + 1);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  const key = wallets.filter(Boolean).map((w) => (w as string).toLowerCase()).sort().join(',');
  React.useEffect(() => {
    if (!key) return;
    const now = Date.now();
    const c = load();
    for (const w of new Set(key.split(','))) {
      if (!/^0x[0-9a-f]{40}$/.test(w) || inFlight.has(w)) continue;
      const e = c[w];
      if (e && now - e.t < (e.n ? NAME_TTL : NONE_TTL)) continue;
      inFlight.add(w);
      void findProfile({ wallet: w })
        .then((r) => {
          if (r === null) return; // lookup failed: try again next visit
          c[w] = { n: r === 'none' ? null : r.name, t: Date.now() };
          save();
          changed();
        })
        .finally(() => inFlight.delete(w));
    }
  }, [key]);
  return version;
}
