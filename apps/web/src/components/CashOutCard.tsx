import { BankPicker } from './BankPicker';
import { Icon } from './Icon';
import React, { useState, useEffect } from 'react';
import type { Language } from '../lib/i18n';
import { getTranslations } from '../lib/i18n';
import { getNetQuote, type QuoteResult, MAX_PRICE_IMPACT_BPS } from '../lib/quote';
import { LIVE_QUOTES, getLiveNetQuote } from '../lib/liveQuote';
import { fetchPaycrestRate, getCashoutRate, formatNaira, getMinimumCashOutG, MIN_NET_USDT_REQUIRED, gForNaira } from '../lib/rate';
import { IS_DEMO_MODE } from '../lib/router';
import type { BankDetailsState } from '../lib/useBankDetails';
import { useBankAccountVerification } from '../lib/useOffRamp';

interface CashOutCardProps {
  balanceG: number;
  onInitiateCashOut: (
    quote: QuoteResult,
    amountG: number,
    slippageBps: number,
    bankName?: string,
    accountNumber?: string,
    accountHolderName?: string,
    ngnPerUsdt?: number | null,
    bankCode?: string
  ) => void;
  language: Language;
  ngnPerUsdt?: number | null;
  activeCashOutAmount?: string;
  setActiveCashOutAmount?: (amount: string) => void;
  onPreviewUsdtChange?: (usdt: number | null) => void;
  /** The amount typed and the naira it gives, for the costs beside the form */
  onPreviewAmount?: (amountG: number, naira: number | null) => void;
  /** False when no wallet is connected: Review then asks the user to connect first. */
  walletConnected?: boolean;
  onConnectWallet?: () => void;
  savedBankDetails?: BankDetailsState | null;
  setSavedBankDetails?: (details: BankDetailsState | null) => void;
}

export const CashOutCard: React.FC<CashOutCardProps> = ({
  balanceG,
  onInitiateCashOut,
  language,
  ngnPerUsdt: initialNgnRate = null,
  onPreviewUsdtChange,
  onPreviewAmount,
  walletConnected = true,
  onConnectWallet,
}) => {
  const t = getTranslations(language);

  const [inputAmountG, setInputAmountG] = useState<string>(import.meta.env.PROD ? '' : '1,000');
  const [quickPercent, setQuickPercent] = useState<number | null>(null);
  // Type the G$ you give (default) or the naira you want (board "Cash out: type G$ or naira", 8 Dec 2026)
  const [mode, setMode] = useState<'g' | 'naira'>('g');
  const [inputNaira, setInputNaira] = useState('');
  const [quote, setQuote] = useState<QuoteResult | null>(null);
  const [, setSecondsRemaining] = useState<number>(30);
  const [ngnPerUsdt, setNgnPerUsdt] = useState<number | null>(initialNgnRate);
  useEffect(() => {
    onPreviewUsdtChange?.(quote ? Number(quote.usdtOut) / 1e6 : null);
  }, [quote, onPreviewUsdtChange]);
  const [rateError, setRateError] = useState<string | null>(null);
  const [quoteTick, setQuoteTick] = useState(0);

  const {
    institutions,
    institutionsLoading,
    institutionsError,
    institutionCode,
    setInstitutionCode,
    selectedInstitution,
    accountIdentifier,
    setAccountIdentifier,
    accountName,
    verificationStatus,
    verificationError,
    confirmed,
    setConfirmed,
  } = useBankAccountVerification('NGN');

  // Fetch the naira price on mount; while the payout partner has no price, check again every 60s
  const [payoutPaused, setPayoutPaused] = useState(false);
  const [rateTick, setRateTick] = useState(0);
  useEffect(() => {
    let isMounted = true;

    fetchPaycrestRate()
      .then((rate) => {
        if (isMounted) {
          setNgnPerUsdt(rate);
          setPayoutPaused(false);
        }
      })
      .catch(() => {
        if (isMounted) {
          if (IS_DEMO_MODE) {
            setNgnPerUsdt(1452.6);
            setPayoutPaused(false);
          } else {
            setNgnPerUsdt(null);
            setPayoutPaused(true);
          }
        }
      });

    return () => {
      isMounted = false;
    };
  }, [rateTick]);
  useEffect(() => {
    if (!payoutPaused) return;
    const id = setInterval(() => setRateTick((n) => n + 1), 60_000);
    return () => clearInterval(id);
  }, [payoutPaused]);

  // Update quote when input changes (live on-chain prices in production)
  useEffect(() => {
    const rawAmount = parseFloat(inputAmountG.replace(/,/g, ''));
    if (isNaN(rawAmount) || rawAmount <= 0) {
      setQuote(null);
      return;
    }
    const amountWei = BigInt(Math.floor(rawAmount)) * 10n ** 18n;
    setSecondsRemaining(30);
    if (!LIVE_QUOTES) {
      try {
        setQuote(getNetQuote({ amountIn: amountWei }));
      } catch (err) {
        console.error('Quote calculation error:', err);
      }
      return;
    }
    let cancelled = false;
    setQuote(null);
    const debounce = setTimeout(() => {
      getLiveNetQuote(amountWei)
        .then((q) => {
          if (cancelled) return;
          setQuote(q);
          setRateError(null);
        })
        .catch(() => {
          if (cancelled) return;
          setQuote(null);
          setRateError(t.rateUnavailableTryAgain);
        });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(debounce);
    };
  }, [inputAmountG, quoteTick, t.rateUnavailableTryAgain]);

  // Quote refresh timer: re-reads live prices every 30 seconds
  useEffect(() => {
    const timer = setInterval(() => {
      setSecondsRemaining((prev) => {
        if (prev <= 1) {
          setQuoteTick((n) => n + 1);
          return 30;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Naira mode: the G$ comes from the same price formula that shows "You receive", so the two cards agree
  const targetNaira = parseInt(inputNaira.replace(/[^0-9]/g, ''), 10) || 0;
  const byNaira = mode === 'naira' ? gForNaira(targetNaira, ngnPerUsdt, balanceG) : null;
  useEffect(() => {
    if (mode !== 'naira') return;
    setInputAmountG(byNaira ? byNaira.g.toLocaleString('en-US') : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, targetNaira, ngnPerUsdt, balanceG]);
  const switchMode = () => {
    if (mode === 'g') {
      const n = Number.isFinite(getCashoutRate(parseFloat(inputAmountG.replace(/,/g, '')) || 0, 123.48, ngnPerUsdt).netNaira)
        ? Math.floor(getCashoutRate(parseFloat(inputAmountG.replace(/,/g, '')) || 0, 123.48, ngnPerUsdt).netNaira)
        : 0;
      setInputNaira(n > 0 ? n.toLocaleString('en-US') : '');
      setMode('naira');
    } else {
      setMode('g');
    }
    setQuickPercent(null);
  };

  const handleQuickPercent = (pct: number) => {
    setMode('g');
    const calculated = Math.floor((balanceG * pct) / 100);
    setInputAmountG(calculated.toLocaleString('en-US'));
    setQuickPercent(pct);
  };

  const amountNumber = parseFloat(inputAmountG.replace(/,/g, '')) || 0;
  const rate = getCashoutRate(amountNumber, 123.48, ngnPerUsdt);
  const previewNaira = Number.isFinite(rate.netNaira) ? rate.netNaira : null;
  useEffect(() => {
    onPreviewAmount?.(amountNumber, previewNaira);
  }, [amountNumber, previewNaira, onPreviewAmount]);
  const isHighImpact = quote ? quote.priceImpactBps > MAX_PRICE_IMPACT_BPS : false;
  const isOverBalance = amountNumber > balanceG;
  const minG = getMinimumCashOutG();
  const isBelowMinimum =
    !IS_DEMO_MODE && (!rate.minimumReached || (quote !== null && Number(quote.usdtOut) / 1e6 < MIN_NET_USDT_REQUIRED));
  const isRateUnavailable = payoutPaused || rate.rateUnavailable || Boolean(rateError);
  // Still working out the naira amount: the rate or the live price has not come back yet
  const isCalculating = amountNumber > 0 && !rateError && !payoutPaused && (ngnPerUsdt === null || (LIVE_QUOTES && quote === null));
  const isValidAmount = amountNumber > 0 && !isOverBalance && !isHighImpact && !isBelowMinimum && !isRateUnavailable;

  const isBankValid = institutionCode.trim().length > 0;
  const isAccountNumberValid = /^\d{10}$/.test(accountIdentifier);
  const isAccountHolderValid = verificationStatus === 'verified' && Boolean(accountName);
  const isBankDetailsValid = isBankValid && isAccountNumberValid && isAccountHolderValid && confirmed;
  const slippageBps = 100; // the same fixed 1% as the phone; live cash outs use their own tighter limit
  const shortOfNaira = mode === 'naira' && !!byNaira?.short;
  const canReview = isBankDetailsValid && quote !== null && !shortOfNaira && (IS_DEMO_MODE || isValidAmount);

  return (
    <>
      <h1 className="gc-cash__title">Cash out</h1>
      {/* YOU GIVE Card */}
      <div className={`gc-card gc-cash__card${mode === 'g' ? ' gc-card--typing' : ''}`}>
        <div className="gc-row">
          <span className="gc-lab">{t.youGiveG}</span>
          <span className="gc-cash__note">You have {balanceG.toLocaleString()} G$</span>
        </div>
        <div className="gc-row" style={{ marginTop: '4px' }}>
          <input
            type="text"
            inputMode="decimal"
            min="1"
            aria-label="Amount in G$"
            readOnly={mode === 'naira'}
            onFocus={() => mode === 'naira' && switchMode()}
            value={inputAmountG}
            onChange={(e) => {
              const rawValue = e.target.value.replace(/[^0-9]/g, '');
              const numericValue = parseInt(rawValue, 10) || 0;
              setQuickPercent(null);
              setInputAmountG(numericValue.toLocaleString('en-US'));
            }}
            placeholder="0"
            className="gc-big relative z-10"
            style={{
              width: '100%',
              minWidth: 0,
              flex: 1,
              background: 'transparent',
              border: 'none',
              outline: 'none',
              padding: 0,
            }}
          />
          <span className="gc-pill">G$</span>
        </div>
        <div className="gc-chips">
          {[25, 50, 75, 100].map((pct) => (
            <button
              key={pct}
              type="button"
              className={`gc-pill gc-hit ${quickPercent === pct ? 'gc-pill--on' : 'gc-pill--white'}`}
              onClick={() => handleQuickPercent(pct)}
            >
              {pct === 100 ? 'Max' : `${pct}%`}
            </button>
          ))}
        </div>
        {!IS_DEMO_MODE && isBelowMinimum && amountNumber > 0 && (
          <div className="gc-sm" role="alert" style={{ marginTop: 10, color: '#8a1c1c' }}>Minimum cash out is {minG.toLocaleString()} G$</div>
        )}
      </div>

      <div className="gc-swapwrap">
        <button type="button" className="gc-swapbtn gc-hit" onClick={switchMode} aria-label={mode === 'g' ? 'Type the amount in naira instead' : 'Type the amount in G$ instead'}>
          <Icon name="swap" size={22} />
        </button>
      </div>

      {/* You receive (at today's rate) card */}
      <div className={`gc-card gc-cash__card${mode === 'naira' ? ' gc-card--typing' : ''}`}>
        <span className="gc-lab">{t.youReceiveAbout}</span>
        <div className="gc-row">
          {mode === 'naira' ? (
            <input
              type="text"
              inputMode="numeric"
              aria-label="Amount in naira"
              autoFocus
              value={inputNaira ? `₦${inputNaira}` : ''}
              onChange={(e) => {
                const n = parseInt(e.target.value.replace(/[^0-9]/g, ''), 10) || 0;
                setInputNaira(n > 0 ? n.toLocaleString('en-US') : '');
              }}
              placeholder="₦0"
              className="gc-big relative z-10"
              style={{ width: '100%', minWidth: 0, flex: 1, background: 'transparent', border: 'none', outline: 'none', padding: 0 }}
            />
          ) : (
          <div className="gc-big" role="status" aria-live="polite">
            {isCalculating ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, fontSize: 18 }}>
                <span className="w-5 h-5 shrink-0 rounded-full border-4 border-[#e1ddfe] border-t-transparent animate-spin" aria-hidden="true" />
                Working it out…
              </span>
            ) : Number.isFinite(rate.netNaira) ? (
              formatNaira(rate.netNaira)
            ) : (
              t.nairaUnavailable
            )}
          </div>
          )}
          <span className="gc-pill gc-pill--mint">NGN</span>
        </div>
        <div className="gc-sm" style={{ marginTop: '2px' }}>{t.estimateFinalAmountNote}</div>
        {shortOfNaira && (
          <div className="gc-sm" role="alert" style={{ marginTop: 8, color: '#8a1c1c' }}>
            That is more than your {balanceG.toLocaleString('en-US', { maximumFractionDigits: 1 })} G$ can give right now.
          </div>
        )}
        {payoutPaused ? (
          <div className="gc-sm" role="alert" style={{ marginTop: 8, padding: '10px 12px', borderRadius: 10, background: '#fff1bf', color: '#6b4e00' }}>
            {t.payoutPricePaused}{' '}
            <button type="button" className="gc-hit" onClick={() => setRateTick((n) => n + 1)} style={{ background: 'none', border: 'none', padding: 0, font: 'inherit', fontWeight: 700, color: '#5b39a9', textDecoration: 'underline', cursor: 'pointer' }}>
              {t.tryAgain}
            </button>
          </div>
        ) : rateError ? (
          <div className="gc-sm" style={{ color: '#b91c1c', marginTop: '2px' }}>
            {rateError}
          </div>
        ) : null}
      </div>

      {/* Pay to */}
      {walletConnected && (
        <div className="gc-card gc-cash__card">
          <span className="gc-lab">Pay to</span>
          <div className="gc-cash__payto">
            <BankPicker overlay banks={institutions} loading={institutionsLoading} value={institutionCode} onChange={setInstitutionCode} label="Bank" z={40} />
            <div>
              <label className="sr-only" htmlFor="account-number">Account number</label>
              <input
                id="account-number"
                type="text"
                inputMode="numeric"
                value={accountIdentifier}
                onChange={(e) => setAccountIdentifier(e.target.value)}
                placeholder="10-digit account number"
                className="gc-field"
              />
            </div>
          </div>
          {verificationStatus === 'loading' && <div className="gc-cash__name" role="status">Checking your account…</div>}
          {verificationStatus === 'error' && <div className="gc-cash__name gc-cash__name--bad" role="alert">{verificationError}</div>}
          {verificationStatus === 'verified' && accountName && (
            <>
              <div className="gc-cash__name gc-cash__name--ok"><Icon name="check" size={18} /><span>{accountName}</span></div>
              <label className="gc-sm">
                <input type="checkbox" name="confirmAccountName" value="yes" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
                This is my own account
              </label>
            </>
          )}
          {institutionsError && <p className="gc-sm" style={{ color: '#8a1c1c' }}>{institutionsError}</p>}
        </div>
      )}

      {!walletConnected && (
        <button type="button" onClick={() => onConnectWallet?.()} className="gc-btn gc-hit w-full">Connect wallet to continue</button>
      )}

      {/* Final action — submits the cash out for review */}
      <button
        type="button"
        onClick={() => {
          if (!quote || !canReview) return;
          onInitiateCashOut(
            quote,
            amountNumber,
            slippageBps,
            selectedInstitution?.name ?? '',
            accountIdentifier,
            accountName ?? undefined,
            ngnPerUsdt,
            institutionCode
          );
        }}
        disabled={!canReview}
        className={walletConnected ? `gc-btn gc-hit w-full ${!canReview ? 'gc-btn--dis' : ''}` : 'hidden'}
      >
        {payoutPaused ? 'Cash out is paused for now' : 'Review'}
      </button>

      {walletConnected && !canReview && !payoutPaused && (
        <div className="gc-sm" style={{ textAlign: 'center' }}>
          {!isBankDetailsValid
            ? 'Complete and confirm your bank details'
            : isRateUnavailable
            ? t.rateUnavailableTryAgain
            : isOverBalance
            ? 'Amount exceeds your balance'
            : isBelowMinimum
            ? `Minimum cash out is ${minG.toLocaleString()} G$`
            : isHighImpact
            ? 'Price impact is too high'
            : 'Enter a valid amount'}
        </div>
      )}
    </>
  );
};