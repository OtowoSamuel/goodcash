import { useEffect, useState } from 'react';

// Hide balance: one choice for every balance AND every amount in your history (phone and desktop), remembered on this device
const HIDE_KEY = 'goodcash_hide_balance';
const HIDE_EVENT = 'goodcash-hide-balance';
// Kept in memory too, so the choice holds (and stays in step across cards) when the browser refuses storage
let hiddenInMemory = false;
function readHidden(): boolean {
  try {
    const saved = localStorage.getItem(HIDE_KEY);
    return saved === null ? hiddenInMemory : saved === '1';
  } catch {
    return hiddenInMemory;
  }
}
export function useHiddenBalance(): [boolean, () => void] {
  const [hidden, setHidden] = useState(readHidden);
  useEffect(() => {
    const sync = () => setHidden(readHidden());
    window.addEventListener(HIDE_EVENT, sync);
    return () => window.removeEventListener(HIDE_EVENT, sync);
  }, []);
  const toggle = () => {
    const next = !hidden;
    hiddenInMemory = next;
    setHidden(next);
    try {
      localStorage.setItem(HIDE_KEY, next ? '1' : '0');
    } catch {
      /* storage can be refused; the choice still holds until reload */
    }
    window.dispatchEvent(new Event(HIDE_EVENT));
  };
  return [hidden, toggle];
}


/** Shown instead of an amount while the balance is hidden */
export const HIDDEN_AMOUNT = '••••';
