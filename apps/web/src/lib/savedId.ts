/**
 * "Remember my details on this device" for adding G$ with naira.
 *
 * The date of birth and BVN or NIN are kept ONLY in this browser, and only when the customer ticks the box:
 * - encrypted with AES-GCM under a key the browser creates and marks non-extractable, so the key itself can never
 *   be read out or copied, only used by this site in this browser;
 * - stored per wallet, so another wallet on the same device never sees them;
 * - forgotten for real by "Forget my details", and on their own 12 months after they were last used.
 *
 * Nothing here talks to the GoodCash server. The details still go to the payment partner with each order, exactly
 * as when they are typed, and the server still never saves or logs them.
 */

export interface SavedIdDetails {
  idType: 'BVN' | 'NIN';
  idNumber: string;
  birthDate: string;
  /** The bank account they pay from (bank code and 10-digit number). Older saved records have none. */
  bank?: { institution: string; accountIdentifier: string };
}

function validBank(b: unknown): b is { institution: string; accountIdentifier: string } {
  const x = b as { institution?: unknown; accountIdentifier?: unknown } | null;
  return !!x && typeof x.institution === 'string' && /^[A-Za-z0-9]{4,16}$/.test(x.institution) && typeof x.accountIdentifier === 'string' && /^\d{10}$/.test(x.accountIdentifier);
}

/** Where the key and the locked details live. IndexedDB in the app; a plain Map in tests. */
export interface SecretStore {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
}

interface Locked {
  iv: Uint8Array<ArrayBuffer>;
  data: ArrayBuffer;
  savedAt: number;
}

export const SAVED_ID_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;
const KEY_NAME = 'idkey';
const recordName = (wallet: string) => `id:${wallet.toLowerCase()}`;

const DB_NAME = 'goodcash-private';
const DB_STORE = 'kv';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbStore(): SecretStore {
  const run = <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> =>
    openDb().then(
      (db) =>
        new Promise<T>((resolve, reject) => {
          const tx = db.transaction(DB_STORE, mode);
          const req = fn(tx.objectStore(DB_STORE));
          tx.oncomplete = () => {
            db.close();
            resolve(req.result as T);
          };
          tx.onerror = tx.onabort = () => {
            db.close();
            reject(tx.error);
          };
        })
    );
  return {
    get: (k) => run('readonly', (s) => s.get(k)),
    set: (k, v) => run<void>('readwrite', (s) => s.put(v, k)),
    del: (k) => run<void>('readwrite', (s) => s.delete(k)),
  };
}

/** Whether this browser can lock the details safely. Without it, the box is not offered at all. */
export function canRememberId(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && !!globalThis.crypto?.subtle;
  } catch {
    return false;
  }
}

function defaultStore(): SecretStore | null {
  return canRememberId() ? idbStore() : null;
}

async function getKey(store: SecretStore, create: boolean): Promise<CryptoKey | null> {
  const existing = (await store.get(KEY_NAME)) as CryptoKey | undefined;
  if (existing) return existing;
  if (!create) return null;
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  await store.set(KEY_NAME, key);
  return key;
}

function valid(d: unknown): d is SavedIdDetails {
  const x = d as SavedIdDetails;
  return !!x && (x.idType === 'BVN' || x.idType === 'NIN') && /^\d{11}$/.test(x.idNumber) && /^\d{4}-\d{2}-\d{2}$/.test(x.birthDate);
}

/** Lock and keep the details for this wallet. Never throws: if it cannot save, the customer just types them next time. */
export async function rememberId(wallet: string, details: SavedIdDetails, store: SecretStore | null = defaultStore(), now = Date.now()): Promise<boolean> {
  if (!store || !valid(details)) return false;
  try {
    const key = await getKey(store, true);
    if (!key) return false;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plain = new TextEncoder().encode(
      JSON.stringify({
        idType: details.idType,
        idNumber: details.idNumber,
        birthDate: details.birthDate,
        ...(validBank(details.bank) ? { bank: { institution: details.bank.institution, accountIdentifier: details.bank.accountIdentifier } } : {}),
      })
    );
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain);
    const locked: Locked = { iv, data, savedAt: now };
    await store.set(recordName(wallet), locked);
    return true;
  } catch {
    return false;
  }
}

/** The details kept for this wallet, or null. Old (12 months unused) or unreadable records are deleted. */
export async function loadRememberedId(wallet: string, store: SecretStore | null = defaultStore(), now = Date.now()): Promise<SavedIdDetails | null> {
  if (!store) return null;
  try {
    const locked = (await store.get(recordName(wallet))) as Locked | undefined;
    if (!locked) return null;
    if (!(now - locked.savedAt < SAVED_ID_MAX_AGE_MS)) {
      await store.del(recordName(wallet));
      return null;
    }
    const key = await getKey(store, false);
    if (!key) {
      await store.del(recordName(wallet));
      return null;
    }
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: locked.iv }, key, locked.data);
    const d = JSON.parse(new TextDecoder().decode(plain)) as unknown;
    if (!valid(d)) {
      await store.del(recordName(wallet));
      return null;
    }
    // A bank entry that is not well formed is left out (the customer just picks the bank again)
    return { idType: d.idType, idNumber: d.idNumber, birthDate: d.birthDate, ...(validBank(d.bank) ? { bank: d.bank } : {}) };
  } catch {
    try {
      await store.del(recordName(wallet));
    } catch {
      // nothing more we can do
    }
    return null;
  }
}

/** "Forget my details": delete them for this wallet, for real. */
export async function forgetId(wallet: string, store: SecretStore | null = defaultStore()): Promise<void> {
  if (!store) return;
  try {
    await store.del(recordName(wallet));
  } catch {
    // nothing stored, or storage blocked
  }
}
