/**
 * Browser storage that never throws. Some browsers refuse storage (private windows, blocked cookies, a full disk):
 * even touching `localStorage` can throw there, and an unguarded read while the app starts leaves a blank page.
 */
function store(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export const safeStorage = {
  getItem(key: string): string | null {
    try {
      return store()?.getItem(key) ?? null;
    } catch {
      return null;
    }
  },
  setItem(key: string, value: string): void {
    try {
      store()?.setItem(key, value);
    } catch {
      // refused: the app works without it
    }
  },
  removeItem(key: string): void {
    try {
      store()?.removeItem(key);
    } catch {
      // refused: nothing to remove
    }
  },
};
