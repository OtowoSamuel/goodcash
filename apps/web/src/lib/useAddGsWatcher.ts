import { useEffect, useRef, useState } from 'react';
import { startPolling } from './polling';
import { fetchOnrampStatus, isOrderGone } from './addGs';
import { loadSavedAddGs, saveAddGs } from './addGsSaved';

/**
 * Where this device's Add G$ order is, whether or not the pop-up is open.
 *  waiting  - bank details given, naira not seen yet
 *  received - naira arrived at the partner, dollars on the way
 *  working  - the naira is paid and the G$ is on its way by itself (nothing to sign)
 *  problem  - the order ran out of time or is being refunded
 */
export type AddGsPhase = 'waiting' | 'received' | 'working' | 'problem';

interface Options {
  wallet: string | null;
  /** The pop-up has its own live view, so the watcher stays quiet while it is open */
  popupOpen: boolean;
  /** The G$ is in the wallet */
  onArrived: () => void;
  intervalMs?: number;
}

export function useAddGsWatcher({ wallet, popupOpen, onArrived, intervalMs = 8000 }: Options): AddGsPhase | null {
  const [phase, setPhase] = useState<AddGsPhase | null>(null);
  const cb = useRef({ onArrived });
  cb.current = { onArrived };

  useEffect(() => {
    if (!wallet) {
      setPhase(null);
      return;
    }
    let alive = true;
    const tick = async () => {
      const s = loadSavedAddGs(wallet);
      if (!s) {
        if (alive) setPhase(null);
        return;
      }
      if (popupOpen) return; // the pop-up is looking after it
      try {
        // Finished on another device (or the server saw the G$ arrive): this device's saved step is out of date.
        // 8 Dec 2026: a phone kept asking "Get my G$" for a top-up the laptop had already finished.
        const server = await fetchOnrampStatus(s.order.orderId);
        if (!alive) return;
        if (server.arrived === true) {
          saveAddGs(null);
          setPhase(null);
          // The G$ finishes by itself, often while the pop-up is closed: refresh the balance
          cb.current.onArrived();
          return;
        }
        if (server.stage === 'done') setPhase(server.convert === 'refund' ? 'problem' : 'working');
        else if (server.stage === 'received' || server.stage === 'review') setPhase('received');
        else if (server.stage === 'expired' || server.stage === 'refund') setPhase('problem');
        else setPhase('waiting');
      } catch (e) {
        // An order the server no longer knows is over: forget it, so Add G$ starts fresh instead of waiting forever
        if (isOrderGone(e)) {
          saveAddGs(null);
          if (alive) setPhase(null);
          return;
        }
        // try again at the next check
      }
    };
    const stop = startPolling(tick, { base: intervalMs });
    return () => {
      alive = false;
      stop();
    };
  }, [wallet, popupOpen, intervalMs]);

  return phase;
}
