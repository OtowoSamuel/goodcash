import { nairaFromUsdt } from '../lib/units';
import { getNetQuote } from '../lib/quote';
import { getMinimumCashOutG, gForNaira } from '../lib/rate';
import { Icon } from './Icon';
import { IS_DEMO_MODE } from '../lib/router';
import { StepBar, CASH_OUT_STEPS } from './StepBar';
import React, { useEffect, useState } from 'react';
import { LIVE_QUOTES, getLiveNetQuote } from '../lib/liveQuote';

export interface MobileCashOutProps {
  balanceG: number;
  ngnPerUsdt?: number | null;
  onClose: () => void;
  onReview: (amountG: number, nairaEstimate: number | null, usdtEstimate: number) => void;
  /** The payout partner has no naira price right now: say cash out is paused and block Review */
  payoutPaused?: boolean;
  onRetryPrice?: () => void;
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'];

// Matches the live rate used elsewhere: ~0.0001129 USDT per G$ after the
// 10% exit contribution, at the reserve→Uniswap route.
const USDT_PER_G = 0.0001129;

export const MobileCashOut: React.FC<MobileCashOutProps> = ({
  balanceG,
  ngnPerUsdt,
  onClose,
  onReview,
  payoutPaused = false,
  onRetryPrice,
}) => {
  const [rawInput, setRawInput] = useState(import.meta.env.PROD ? '' : '1000');
  // Type the G$ you give (default) or the naira you want (board "Cash out: type G$ or naira", 8 Dec 2026).
  // The money always moves as G$: in naira mode the G$ is worked out from today's price.
  const [mode, setMode] = useState<'g' | 'naira'>('g');
  const [rawNaira, setRawNaira] = useState('');
  /** A little more G$ when the live price gave less naira than typed (at most twice per amount) */
  const [nudgeG, setNudgeG] = useState<number | null>(null);
  const nudges = React.useRef(0);

  const maxG = Math.max(0, Math.floor(balanceG * 10) / 10);
  const targetNaira = parseFloat(rawNaira || '0') || 0;
  const byNaira = mode === 'naira' ? gForNaira(targetNaira, ngnPerUsdt, maxG) : null;
  useEffect(() => {
    setNudgeG(null);
    nudges.current = 0;
  }, [targetNaira, mode]);
  const amountG =
    mode === 'naira'
      ? Math.min(nudgeG ?? byNaira?.g ?? 0, maxG)
      : Math.min(parseFloat(rawInput || '0') || 0, maxG);

  // Fixed prices in dev and tests; live on-chain prices in production (the same quote the desktop screen uses)
  const fixedUsdt = (() => {
    if (amountG <= 0) return 0;
    try {
      return Number(getNetQuote({ amountIn: BigInt(Math.floor(amountG)) * 10n ** 18n }).usdtOut) / 1e6;
    } catch {
      return amountG * USDT_PER_G;
    }
  })();
  const [liveUsdt, setLiveUsdt] = useState<{ amountG: number; usdt: number } | null>(null);
  const [liveFailed, setLiveFailed] = useState(false);
  useEffect(() => {
    if (!LIVE_QUOTES || amountG <= 0) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      getLiveNetQuote(BigInt(Math.floor(amountG)) * 10n ** 18n)
        .then((q) => {
          if (cancelled) return;
          setLiveUsdt({ amountG, usdt: Number(q.usdtOut) / 1e6 });
          setLiveFailed(false);
        })
        .catch(() => {
          if (!cancelled) setLiveFailed(true);
        });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [amountG]);
  const usdtEstimate = !LIVE_QUOTES ? fixedUsdt : liveUsdt && liveUsdt.amountG === amountG ? liveUsdt.usdt : 0;
  const pricing = LIVE_QUOTES && amountG > 0 && usdtEstimate === 0 && !liveFailed;
  const nairaEstimate =
    ngnPerUsdt && ngnPerUsdt > 0 && usdtEstimate > 0
      ? Math.round(nairaFromUsdt(usdtEstimate, ngnPerUsdt))
      : null;

  // The live price can differ a little from the quick estimate: never leave them with less naira than they typed
  useEffect(() => {
    if (mode !== 'naira' || !LIVE_QUOTES || nairaEstimate === null || targetNaira <= 0 || byNaira?.short) return;
    if (nairaEstimate < targetNaira && nudges.current < 2 && amountG < maxG) {
      nudges.current += 1;
      setNudgeG(Math.min(maxG, Math.ceil((amountG * targetNaira) / nairaEstimate)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nairaEstimate]);

  const switchMode = () => {
    if (mode === 'g') {
      setRawNaira(nairaEstimate !== null && amountG > 0 ? String(nairaEstimate) : '');
      setMode('naira');
    } else {
      setRawInput(amountG > 0 ? String(Math.ceil(amountG)) : '');
      setMode('g');
    }
  };

  const handleKey = (key: string) => {
    if (mode === 'naira') {
      // Whole naira only
      if (key === '.') return;
      if (key === '⌫') {
        setRawNaira((prev) => prev.slice(0, -1));
        return;
      }
      setRawNaira((prev) => (prev === '0' ? key : (prev + key).slice(0, 9)));
      return;
    }
    if (key === '⌫') {
      setRawInput((prev) => (prev.length > 1 ? prev.slice(0, -1) : '0'));
      return;
    }
    if (key === '.') {
      if (rawInput.includes('.')) return;
      setRawInput((prev) => prev + '.');
      return;
    }
    setRawInput((prev) => {
      const next = prev === '0' ? key : prev + key;
      const nextVal = parseFloat(next);
      if (Number.isFinite(nextVal) && nextVal > maxG) return String(maxG);
      return next;
    });
  };

  const handleMax = () => {
    setMode('g');
    setRawInput(String(maxG));
  };

  const minG = getMinimumCashOutG();
  const belowMinimum = !IS_DEMO_MODE && amountG > 0 && amountG < minG;
  const shortOfNaira = mode === 'naira' && !!byNaira?.short;
  const canReview = amountG > 0 && amountG <= maxG && !belowMinimum && !payoutPaused && !shortOfNaira;

  return (
    <div className="gc--mobile-shell fixed inset-0 bg-[#f5f4fd] z-40 overflow-y-auto">
      {/* Header */}
      <header className="gc-top relative">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close cash out"
          className="gc-back relative z-10"
        >
          ✕
        </button>
        <span className="gc-title absolute left-1/2 -translate-x-1/2 text-[#1c1434]">
          Cash out
        </span>
        <div className="w-10" />
      </header>

      <StepBar steps={CASH_OUT_STEPS} at={0} />

      {/* YOU GIVE card */}
      <div className={`gc-card${mode === 'g' ? ' gc-card--typing' : ''}`}>
        <div className="gc-row mb-2">
          <span className="gc-lab">
            You give
          </span>
          <button
            type="button"
            onClick={handleMax}
            className="gc-pill gc-hit gc-pill--max"
          >
            Max
          </button>
        </div>
        <div className="gc-row">
          <span className="gc-big tabular-nums" aria-label={mode === 'g' ? 'Amount in G$' : 'G$ you give'}>
            {mode === 'naira' && targetNaira > 0 && !ngnPerUsdt ? '…' : amountG.toLocaleString('en-US', { maximumFractionDigits: 4 })}
          </span>
          <span className="gc-pill">
            G$
          </span>
        </div>
        <div className="gc-sm gc-cash__have">
          You have {maxG.toLocaleString('en-US', { maximumFractionDigits: 1 })} G$
        </div>
      </div>

      <div className="gc-swapwrap">
        <button type="button" className="gc-swapbtn gc-hit" onClick={switchMode} aria-label={mode === 'g' ? 'Type the amount in naira instead' : 'Type the amount in G$ instead'}>
          <Icon name="swap" size={22} />
        </button>
      </div>


      <div className={`gc-card${mode === 'naira' ? ' gc-card--typing' : ''}`}>
        <div className="gc-lab mb-1">
          You receive at today's rate
        </div>
        <div className="gc-row">
          <span className="gc-big" aria-label={mode === 'naira' ? 'Amount in naira' : 'Naira you receive'}>
            {mode === 'naira'
              ? `₦${targetNaira.toLocaleString('en-US')}`
              : pricing && !payoutPaused ? 'Working it out…' : nairaEstimate !== null ? `₦${nairaEstimate.toLocaleString()}` : '₦—'}
          </span>
          <span className="gc-pill gc-pill--mint">
            NGN
          </span>
        </div>
        {payoutPaused ? (
          <div className="gc-sm mt-1" role="alert" style={{ padding: '10px 12px', borderRadius: 10, background: '#fff1bf', color: '#6b4e00' }}>
            Cash out is paused for now. Our bank partner can't give today's naira price, so nothing can be sent. Your G$ is safe in your wallet. We'll keep checking.{' '}
            {onRetryPrice && (
              <button type="button" className="gc-hit" onClick={onRetryPrice} style={{ background: 'none', border: 'none', padding: 0, font: 'inherit', fontWeight: 700, color: '#5b39a9', textDecoration: 'underline', cursor: 'pointer' }}>
                Try again
              </button>
            )}
          </div>
        ) : (
        <div className="gc-sm mt-1 gc-cash__floor">
          {liveFailed && usdtEstimate === 0
            ? 'We could not get today\'s price. Check your connection and try again.'
            : 'The exact amount is fixed on the next screen, before you confirm.'}
        </div>
        )}
      </div>

      <p
        className="gc-sm"
        role={belowMinimum || shortOfNaira ? 'alert' : undefined}
        style={{ margin: '10px 4px 0', textAlign: 'center', fontWeight: 800, color: belowMinimum || shortOfNaira ? '#b00020' : '#333' }}
      >
        {shortOfNaira
          ? `That is more than your ${maxG.toLocaleString('en-US', { maximumFractionDigits: 1 })} G$ can give right now.`
          : belowMinimum
          ? `Minimum cash out is ${minG.toLocaleString()} G$. Enter a bit more to continue.`
          : `Minimum cash out is ${minG.toLocaleString()} G$`}
      </p>

      {/* Number pad */}
      <div className="gc-keys mt-auto">
        {KEYS.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => handleKey(k)}
            aria-label={k === '⌫' ? 'Backspace' : k}
            className="gc-keys__key"
          >
            {k}
          </button>
        ))}
      </div>

      {/* Sticky Review button */}
      <div className="fixed bottom-0 left-0 right-0 px-4 pt-2 pb-6 bg-[#f5f4fd]">
        <button
          type="button"
          disabled={!canReview}
          onClick={() => onReview(amountG, nairaEstimate, usdtEstimate)}
          className="gc-btn"
          style={{ background: canReview ? '#7145d2' : '#b9a6e6' }}
        >
          {payoutPaused ? 'Cash out is paused for now' : 'Review'}
        </button>
      </div>
    </div>
  );
};

export default MobileCashOut;