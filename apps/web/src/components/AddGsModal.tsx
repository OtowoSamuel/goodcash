import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { startPolling } from '../lib/polling';
import { Modal } from './Modal';
import { useBankAccountVerification } from '../lib/useOffRamp';
import {
  createOnrampOrder,
  fetchOnrampQuote,
  fetchOnrampStatus,
  isOrderGone,
  fetchSwapStatus,
  friendlyAddError,
  formatNaira,
  ONRAMP_MIN_NAIRA,
  isAdultDate,
  ASSET_LABEL,
  type AddAsset,
  reportOnrampArrived,
  saveOnrampEmail,
  convertibleDollars,
  returnToCelo,
  startGasFreeSwap,
  UncertainSwapError,
  type OnrampOrder,
  type OnrampQuote,
  type OnrampStage,
} from '../lib/addGs';
import { reportIssue } from '../lib/diag';
import { BankPicker } from './BankPicker';
import { StepBar } from './StepBar';
import { loadSavedAddGs, saveAddGs, type SavedAddGs } from '../lib/addGsSaved';
import { canRememberId, forgetId, loadRememberedId, rememberId, type SecretStore } from '../lib/savedId';

/**
 * Add G$: pay naira by bank transfer and get G$ in your wallet.
 * Steps: amount -> your details -> check and agree -> pay (the bank account to send to, always shown)
 *        -> waiting for your payment -> one tap to get your G$ -> done.
 * Customer wording only: no partner, token or network names.
 */

const loadSaved = loadSavedAddGs;
const save = saveAddGs;
type Saved = SavedAddGs;

type Step = 'amount' | 'details' | 'confirm' | 'pay' | 'waiting' | 'swap' | 'working' | 'returned' | 'done';

/** GoodCash's Telegram group, for the rare top-up the swap service sends back */
const HELP_URL = 'https://t.me/+-WdbjuIWbwMxNGM0';

interface Props {
  wallet: string;
  onClose: () => void;
  /** Called when G$ has arrived, so the app can refresh the balance. */
  onArrived: (orderId?: string) => void;
  /** Called once the bank details exist, so the order can appear in History straight away. */
  onOrderCreated?: (order: { orderId: string; naira: number; asset: AddAsset; expectedOut?: number; expectedUsd?: number }) => void;
  /** Which one is chosen when the pop-up opens (an open order keeps its own choice) */
  initialAsset?: AddAsset;
  /** Where "Remember my details on this device" keeps them. Left out in the app (the browser's own storage); tests pass a Map. Null turns it off. */
  idStore?: SecretStore | null;
}

/** The server's own messages are already plain; anything else becomes a general line. */
function friendlyOrderError(e: unknown): string {
  const m = (e as Error)?.message ?? '';
  return m && m.length < 160 && !/[{}]|0x|Error|undefined/.test(m) ? m : 'We could not start this order. Please check your details and try again.';
}

/** What happens to the BVN or NIN, in plain words. Must stay true: the server passes it on once and never saves or logs it. */
export const IdPrivacyNote: React.FC<{ idType: 'BVN' | 'NIN' }> = ({ idType }) => (
  <div className="gc-note" data-testid="id-privacy-note">
    <b>What happens to your {idType}:</b> it goes only to the company that takes your naira, for this one payment. GoodCash does not keep it.
  </div>
);

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div>
    <div className="gc-lab mb-1.5">{label}</div>
    {children}
  </div>
);
/** G$ in whole units; CELO with two decimals (it is worth far more per coin). */
function formatAssetAmount(n: number, asset: AddAsset): string {
  return asset === 'celo'
    ? `${(Math.floor(n * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} CELO`
    : `${Math.floor(n).toLocaleString('en-US')} G$`;
}

const stepsFor = (asset: AddAsset) => ['Amount', 'Details', 'Pay', `Get ${ASSET_LABEL[asset]}`] as const;
function stepIndex(step: Step): number {
  if (step === 'amount') return 0;
  if (step === 'details' || step === 'confirm') return 1;
  if (step === 'pay' || step === 'waiting') return 2;
  return 3;
}
const Progress: React.FC<{ step: Step; asset: AddAsset }> = ({ step, asset }) => <StepBar steps={stepsFor(asset)} at={stepIndex(step)} />;

function timeLeft(validUntil: string, now: number): string | null {
  const ms = new Date(validUntil).getTime() - now;
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const m = Math.floor(ms / 60000);
  const sec = Math.floor((ms % 60000) / 1000);
  return `${m}:${String(sec).padStart(2, '0')}`;
}

const INPUT = 'w-full rounded-xl border border-[#e1ddfe] bg-white px-4 py-3 text-base font-bold text-[#1c1434] outline-none';

export const AddGsModal: React.FC<Props> = ({ wallet, onClose, onArrived, onOrderCreated, initialAsset = 'g', idStore }) => {
  /** undefined: use the browser's storage (when it can lock the details); null: the box is not offered */
  const rememberAvailable = idStore === undefined ? canRememberId() : idStore !== null;
  const idStoreArg = idStore === undefined ? undefined : idStore;
  const saved = useRef(loadSaved(wallet));
  const [step, setStep] = useState<Step>(
    saved.current ? (saved.current.swapRequestId ? (saved.current.swapFailed ? 'swap' : 'working') : saved.current.sent ? 'waiting' : 'pay') : 'amount'
  );
  const [showBank, setShowBank] = useState(false);
  const [email, setEmail] = useState('');
  const [emailState, setEmailState] = useState<'idle' | 'saving' | 'saved' | 'error'>(saved.current?.emailed ? 'saved' : 'idle');
  const [shareOk, setShareOk] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [order, setOrder] = useState<OnrampOrder | null>(saved.current?.order ?? null);
  const [asset, setAsset] = useState<AddAsset>(saved.current?.asset ?? initialAsset);
  const what = ASSET_LABEL[asset];
  const [naira, setNaira] = useState('');
  const [quote, setQuote] = useState<OnrampQuote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [idType, setIdType] = useState<'BVN' | 'NIN'>('BVN');
  const [idNumber, setIdNumber] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [agree, setAgree] = useState(false);
  /** "Remember my details on this device": off unless the customer ticks it, or they ticked it before */
  const [rememberIdBox, setRememberIdBox] = useState(false);
  /** The customer changed the box themselves: only then does an unticked box remove what was saved earlier */
  const rememberTouched = useRef(false);
  /** The date of birth and ID were filled in from this device */
  const [usedRemembered, setUsedRemembered] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [stage, setStage] = useState<OnrampStage>('waiting');
  const [copied, setCopied] = useState<string | null>(null);
  const bank = useBankAccountVerification('NGN');

  const amount = Math.floor(Number(naira.replace(/,/g, '')) || 0);

  // Details this customer asked us to remember on this device, for this wallet
  useEffect(() => {
    if (!rememberAvailable) return;
    let live = true;
    void loadRememberedId(wallet, idStoreArg).then((d) => {
      if (!live || !d) return;
      setIdType(d.idType);
      setIdNumber(d.idNumber);
      setBirthDate(d.birthDate);
      if (d.bank) {
        savedBank.current = d.bank;
        bank.setInstitutionCode(d.bank.institution);
        bank.setAccountIdentifier(d.bank.accountIdentifier);
      }
      // Saved before the bank account was included: that was not agreed to, so the box starts unticked
      setRememberIdBox(!!d.bank);
      setUsedRemembered(true);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallet, rememberAvailable]);

  // The saved account was the customer's own when they saved it: once its name checks out again, keep it ticked
  const savedBank = useRef<{ institution: string; accountIdentifier: string } | null>(null);
  const sameAsSaved = !!savedBank.current && savedBank.current.institution === bank.institutionCode && savedBank.current.accountIdentifier === bank.accountIdentifier;
  useEffect(() => {
    if (sameAsSaved && bank.verificationStatus === 'verified' && bank.accountName && !bank.confirmed) bank.setConfirmed(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sameAsSaved, bank.verificationStatus, bank.accountName]);
  /** Returning customer: show the saved details as a short summary until they tap Change */
  const [editDetails, setEditDetails] = useState(false);

  const forgetRemembered = async () => {
    savedBank.current = null;
    setEditDetails(true);
    await forgetId(wallet, idStoreArg);
    setIdNumber('');
    setBirthDate('');
    setRememberIdBox(false);
    setUsedRemembered(false);
  };

  // Type the amount in naira (default) or in what they want to receive. The order is always placed in naira:
  // in the second mode we work out the naira from the live price, then show the real quote for that naira.
  const [inputIn, setInputIn] = useState<'naira' | 'asset'>('naira');
  const [target, setTarget] = useState('');
  const targetNum = Number(target.replace(/,/g, '')) || 0;
  const perNaira = useRef<number | null>(null);
  const [haveRate, setHaveRate] = useState(false);
  const refineTries = useRef(0);
  const roundUp10 = (n: number) => Math.ceil(n / 10) * 10;
  // Remember the latest price (what one naira buys) from every quote
  useEffect(() => {
    if (!quote || !quote.naira) return;
    const out = quote.amountOutMin ?? quote.gOutMin;
    if (out > 0) {
      perNaira.current = out / quote.naira;
      setHaveRate(true);
    }
  }, [quote]);
  // No price yet: ask for one at a typical amount, only to learn the rate
  useEffect(() => {
    if (step !== 'amount' || inputIn !== 'asset' || haveRate || targetNum <= 0) return;
    let live = true;
    fetchOnrampQuote(5000, wallet, asset)
      .then((q) => {
        const out = q.amountOutMin ?? q.gOutMin;
        if (live && out > 0 && q.naira) {
          perNaira.current = out / q.naira;
          setHaveRate(true);
        }
      })
      .catch((e: Error) => live && setQuoteError(e.message));
    return () => {
      live = false;
    };
  }, [step, inputIn, haveRate, targetNum, wallet, asset]);
  // From what they want to the naira they pay
  useEffect(() => {
    if (inputIn !== 'asset') return;
    refineTries.current = 0;
    if (targetNum <= 0) {
      setNaira('');
      return;
    }
    if (perNaira.current) setNaira(String(roundUp10(targetNum / perNaira.current)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetNum, inputIn, haveRate]);
  // The fee is partly fixed, so the first guess can fall a little short: nudge the naira up (twice at most)
  useEffect(() => {
    if (inputIn !== 'asset' || !quote || targetNum <= 0 || refineTries.current >= 2) return;
    const out = quote.amountOutMin ?? quote.gOutMin;
    if (out > 0 && out < targetNum * 0.998 && quote.naira === amount) {
      refineTries.current += 1;
      setNaira(String(roundUp10((quote.naira * targetNum) / out)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote]);
  const switchInput = () => {
    if (inputIn === 'naira') {
      const out = quote ? quote.amountOutMin ?? quote.gOutMin : 0;
      setTarget(out > 0 ? (asset === 'celo' ? String(Math.floor(out * 100) / 100) : Math.floor(out).toLocaleString('en-US')) : '');
      setInputIn('asset');
    } else {
      setInputIn('naira');
      setNaira(amount > 0 ? amount.toLocaleString('en-US') : '');
    }
  };

  // Live price while typing
  useEffect(() => {
    if (step !== 'amount') return;
    setQuote(null);
    setQuoteError(null);
    if (amount < ONRAMP_MIN_NAIRA) return;
    let live = true;
    const t = setTimeout(() => {
      fetchOnrampQuote(amount, wallet, asset)
        .then((q) => live && setQuote(q))
        .catch((e: Error) => live && setQuoteError(e.message));
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [amount, step, wallet, asset]);

  // A saved order may have been finished on another device: ask the server once when the pop-up opens on it, and
  // start fresh if so, instead of asking for "Get my G$" again (8 Dec 2026, phone after the laptop finished it)
  useEffect(() => {
    const id = saved.current?.order.orderId;
    if (!id) return;
    let live = true;
    fetchOnrampStatus(id)
      .then((s) => {
        if (!live || s.arrived !== true) return;
        save(null);
        saved.current = null;
        setOrder(null);
        setStage('waiting');
        setStep('amount');
        setNotice('Your last top-up is already finished. Your G$ is in your wallet.');
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A no-signature order (dollars go straight to the swap service): the G$ arrives by itself
  const auto = order?.auto === true;

  // Follow the naira payment (and, for a no-signature order, the G$ arriving)
  useEffect(() => {
    const following = step === 'pay' || step === 'waiting' || (step === 'working' && auto);
    if (!following || !order) return;
    let live = true;
    const tick = async () => {
      try {
        const s = await fetchOnrampStatus(order.orderId);
        if (!live) return;
        setStage(s.stage);
        if (s.stage === 'done' && auto) {
          if (s.arrived === true) {
            save(null);
            saved.current = null;
            setStep('done');
            onArrived(order.orderId);
          } else if (s.convert === 'refund') {
            save(null);
            saved.current = null;
            setStep('returned');
          } else if (step !== 'working') setStep('working');
        } else if (s.stage === 'done') setStep('swap');
        else if ((s.stage === 'received' || s.stage === 'review') && step === 'pay') setStep('waiting');
      } catch (e) {
        // The server no longer knows this order (kept 14 days): never sit on "Waiting for your payment" forever
        if (live && isOrderGone(e)) {
          save(null);
          saved.current = null;
          setOrder(null);
          setStage('waiting');
          setStep('amount');
          setNotice('Your last top-up has ended, so you can start a new one.');
          return;
        }
        // keep trying
      }
    };
    const stop = startPolling(tick, { base: 8000 });
    return () => {
      live = false;
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, order, auto]);

  // Closing the tab mid-way leaves the customer's money waiting. Ask before it happens.
  useEffect(() => {
    if (step !== 'waiting' && step !== 'swap' && step !== 'working') return;
    if (auto) return; // nothing left for the customer to do: closing the tab is fine
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [step, auto]);

  // Countdown on the pay screen
  useEffect(() => {
    if (step !== 'pay') return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [step]);

  // If we reopen with a swap already started, keep following it
  const follow = useCallback(async (requestId: string) => {
    for (let i = 0; i < 120; i++) {
      try {
        const s = await fetchSwapStatus(requestId);
        if (s === 'success') {
          const o = saved.current?.order;
          if (o) void reportOnrampArrived(o.orderId, requestId).catch(() => undefined);
          save(null);
          await returnToCelo();
          setStep('done');
          onArrived(o?.orderId);
          return;
        }
        if (s === 'failure' || s === 'refund') {
          // Remember that this swap is over, so reopening goes straight to "Get my G$" instead of replaying the old failure
          if (saved.current && !saved.current.swapFailed) {
            saved.current = { ...saved.current, swapFailed: true };
            save(saved.current);
          }
          setError('That did not go through. Your money is safe in your wallet. Please try again.');
          setStep('swap');
          return;
        }
      } catch {
        // keep trying
      }
      await new Promise((r) => setTimeout(r, 4000));
    }
    setError('This is taking longer than usual. Your money is safe. Please check back in a few minutes.');
    setStep('swap');
  }, [onArrived]);

  useEffect(() => {
    if (step === 'working' && saved.current?.swapRequestId) void follow(saved.current.swapRequestId);
    // only on first open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Summary only while the saved account checks out; a bank check that fails opens the full form
  const showSummary = usedRemembered && !editDetails && sameAsSaved && bank.verificationStatus !== 'error';
  const detailsOk =
    bank.verificationStatus === 'verified' &&
    !!bank.accountName &&
    bank.confirmed &&
    /^\d{11}$/.test(idNumber) &&
    isAdultDate(birthDate);
  const confirmOk = detailsOk && agree && shareOk;

  const submitDetails = async () => {
    if (!confirmOk || !bank.accountName) return;
    setBusy(true);
    setError(null);
    try {
      const o = await createOnrampOrder({
        naira: amount,
        wallet,
        asset,
        fullName: bank.accountName,
        birthDate,
        idType,
        idNumber,
        expectedOut: quote?.amountOutMin ?? quote?.gOutMin,
        expectedUsd: quote?.usdtDelivered,
        refundAccount: { institution: bank.institutionCode, accountIdentifier: bank.accountIdentifier, accountName: bank.accountName },
      });
      setOrder(o);
      onOrderCreated?.({ orderId: o.orderId, naira: amount, asset, expectedOut: quote?.amountOutMin ?? quote?.gOutMin, expectedUsd: quote?.usdtDelivered });
      save({ order: o, wallet, asset });
      // Only after the order was accepted, so a mistyped ID is never remembered
      if (rememberAvailable) {
        if (rememberIdBox) void rememberId(wallet, { idType, idNumber, birthDate, bank: { institution: bank.institutionCode, accountIdentifier: bank.accountIdentifier } }, idStoreArg);
        else if (usedRemembered && rememberTouched.current) void forgetId(wallet, idStoreArg);
      }
      setIdNumber('');
      setStage('waiting');
      setStep('pay');
    } catch (e) {
      setError(friendlyOrderError(e));
    } finally {
      setBusy(false);
    }
  };

  const getG = async () => {
    setBusy(true);
    setError(null);
    try {
      const have = await convertibleDollars(wallet, order!.orderId);
      if (have < 500_000n) {
        setError(friendlyAddError(new Error('has not shown up')));
        return;
      }
      const r = await startGasFreeSwap(wallet, have, asset, order!.orderId);
      save({ order: order!, wallet, asset, swapRequestId: r.requestId });
      saved.current = { order: order!, wallet, asset, swapRequestId: r.requestId };
      setStep('working');
      void follow(r.requestId);
    } catch (e) {
      if (e instanceof UncertainSwapError) {
        // The signature may have been taken. Keep the request id and follow it; never offer a second signature meanwhile.
        reportIssue('addgs_swap_uncertain', { requestId: e.requestId });
        save({ order: order!, wallet, asset, swapRequestId: e.requestId });
        saved.current = { order: order!, wallet, asset, swapRequestId: e.requestId };
        setStep('working');
        void follow(e.requestId);
        return;
      }
      reportIssue('addgs_swap_failed', { message: String((e as Error)?.message ?? e).slice(0, 300) });
      setError(friendlyAddError(e));
    } finally {
      setBusy(false);
    }
  };

  const saveEmail = async () => {
    if (!order || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) {
      setEmailState('error');
      return;
    }
    setEmailState('saving');
    try {
      await saveOnrampEmail(order.orderId, email.trim(), formatNaira(Number(order.amountToTransfer)));
      setEmailState('saved');
      const next = { ...(saved.current ?? { order, wallet }), emailed: true };
      saved.current = next;
      save(next);
    } catch {
      setEmailState('error');
    }
  };

  const emailBox = order ? (
    emailState === 'saved' ? (
      <div className="gc-note">
        <b>We'll email you</b> when your money arrives, and again when your {what} is in your wallet.
      </div>
    ) : (
      <div className="gc-note">
        <b>Want an email when it's done?</b> We'll tell you when your money arrives and when your {what} is in your wallet. We use your email for nothing else.
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <input
            className={INPUT}
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="you@example.com"
            aria-label="Email me when it's done"
            value={email}
            onChange={(e) => { setEmail(e.target.value); if (emailState === 'error') setEmailState('idle'); }}
            style={{ padding: '8px 12px' }}
          />
          <button type="button" className="gc-pill gc-hit" onClick={() => void saveEmail()} disabled={emailState === 'saving'}>
            {emailState === 'saving' ? 'Saving…' : 'Email me'}
          </button>
        </div>
        {emailState === 'error' && <div className="gc-sm" style={{ color: '#b00020', marginTop: 6 }}>Please enter a valid email address and try again.</div>}
      </div>
    )
  ) : null;

  const copy = (key: string, text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
    });
  };

  const primary = (label: string, onClick: () => void, enabled: boolean) => (
    <button type="button" onClick={onClick} disabled={!enabled || busy} className={`gc-btn gc-hit ${enabled && !busy ? '' : 'gc-btn--dis'}`} style={{ width: '100%' }}>
      {busy ? (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <span className="w-4 h-4 rounded-full border border-current border-t-transparent animate-spin" aria-hidden="true" />
          {step === 'swap' ? `Getting your ${what}…` : 'Please wait…'}
        </span>
      ) : (
        label
      )}
    </button>
  );
  const finish = () => {
    if (step === 'done') save(null);
    onClose();
  };

  let title = `Add ${what}`;
  let body: React.ReactNode;
  let footer: React.ReactNode;

  if (step === 'amount') {
    // Approved board "Add G$: naira or G$ amount": the amount big in the middle, the other side of it in a pill that
    // switches what you type, quick amounts, then Rate, Fee and Arrives in
    const out = quote ? quote.amountOutMin ?? quote.gOutMin : 0;
    const quick: Array<[string, string]> =
      inputIn === 'naira'
        ? [['₦2,000', '2,000'], ['₦5,000', '5,000'], ['₦10,000', '10,000']]
        : asset === 'celo'
          ? [['1 CELO', '1'], ['2 CELO', '2'], ['5 CELO', '5']]
          : [['10,000 G$', '10,000'], ['25,000 G$', '25,000'], ['50,000 G$', '50,000']];
    const perUnit = quote && out > 0 ? quote.naira / out : null;
    const rateText = perUnit === null ? null : `1 ${what} = ₦${perUnit >= 10 ? Math.round(perUnit).toLocaleString('en-US') : perUnit.toLocaleString('en-US', { maximumFractionDigits: perUnit >= 1 ? 2 : 3 })}`;
    const feeNaira = quote ? Math.round(quote.swapFeeUsd * quote.ngnPerUsd) : 0;
    body = (
      <>
        {notice && <div className="gc-note" role="status">{notice}</div>}
        <div className="flex gap-2" role="group" aria-label="What do you want to add?">
          {(['g', 'celo'] as const).map((a) => (
            <button
              key={a}
              type="button"
              aria-pressed={asset === a}
              onClick={() => {
                if (a === asset) return;
                // Another asset has another price: never reuse the old rate or typed amount
                perNaira.current = null;
                setHaveRate(false);
                setTarget('');
                if (inputIn === 'asset') setNaira('');
                setQuote(null);
                setAsset(a);
              }}
              className={`gc-pill gc-hit ${asset === a ? 'gc-pill--on' : ''}`}
            >
              {a === 'g' ? 'G$' : 'CELO (for fees)'}
            </button>
          ))}
        </div>
        {asset === 'celo' && (
          <div className="gc-note">
            CELO pays the network fee when you cash out. A little lasts a long time.
          </div>
        )}
        <section className="gc-amt">
          <span className="gc-amt__lab">{inputIn === 'naira' ? 'Naira you pay' : `${what} you want`}</span>
          <span className="gc-amt__row">
            {inputIn === 'naira' ? (
              <input className="gc-amt__in" inputMode="numeric" placeholder="5,000" value={naira} onChange={(e) => setNaira(e.target.value.replace(/[^\d,]/g, ''))} aria-label="Amount in naira" size={Math.max(4, naira.length || 5)} />
            ) : (
              <input
                className="gc-amt__in"
                inputMode={asset === 'celo' ? 'decimal' : 'numeric'}
                placeholder={asset === 'celo' ? '1.00' : '25,000'}
                value={target}
                onChange={(e) => setTarget(e.target.value.replace(asset === 'celo' ? /[^\d.]/g : /[^\d,]/g, ''))}
                aria-label={`Amount in ${what}`}
                size={Math.max(4, target.length || 5)}
              />
            )}
            <span className="gc-amt__unit">{inputIn === 'naira' ? 'NGN' : what}</span>
          </span>
          <button type="button" className="gc-switch gc-amt__swap gc-hit" onClick={switchInput} aria-label={inputIn === 'naira' ? `Type the amount in ${what} instead` : 'Type the amount in naira instead'}>
            {inputIn === 'naira'
              ? quote ? `You'll receive ${formatAssetAmount(out, asset)}` : `Type in ${what} instead`
              : quote ? `You pay ${formatNaira(quote.naira)}` : 'Type in naira instead'}
            <Icon name="swap" size={18} />
          </button>
          <div className="gc-amt__chips" role="group" aria-label="Quick amounts">
            {quick.map(([label, value]) => (
              <button key={label} type="button" className="gc-amt__chip gc-hit" onClick={() => (inputIn === 'naira' ? setNaira(value) : setTarget(value))}>
                {label}
              </button>
            ))}
          </div>
        </section>
        {!quote && !quoteError && amount >= ONRAMP_MIN_NAIRA && (
          <div className="gc-note" role="status" aria-live="polite">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="w-5 h-5 shrink-0 rounded-full border-4 border-[#e1ddfe] border-t-transparent animate-spin" aria-hidden="true" />
              <b>Working out your {what}…</b>
            </div>
          </div>
        )}
        {quote && (
          <>
            <div className="gc-card gc-cost" style={{ padding: '4px 16px' }}>
              {rateText && <div className="gc-row"><span>Rate</span><b>{rateText}</b></div>}
              <div className="gc-row"><span>Fee</span><b>{feeNaira > 0 ? `${formatNaira(feeNaira)}, included` : 'Included'}</b></div>
              <div className="gc-row"><span>Arrives in</span><b>A few minutes</b></div>
            </div>
            <div className="gc-sm" style={{ textAlign: 'center' }}>
              {inputIn === 'asset' ? <><b>{formatAssetAmount(out, asset)}</b> for {formatNaira(quote.naira)}. Never less than this amount, fees included.</> : 'You never get less than this amount, fees included.'}
              {asset === 'celo' && ` That pays the network fee for roughly ${Math.max(1, Math.floor(out / 0.25))} cash outs.`}
            </div>
          </>
        )}
        {amount > 0 && amount < ONRAMP_MIN_NAIRA && <div className="gc-note">The smallest amount you can add is {formatNaira(ONRAMP_MIN_NAIRA)}.</div>}
        {quoteError && <div className="gc-note">{quoteError}</div>}
        <div className="gc-sm" style={{ textAlign: 'center' }}>Pay by transfer from your own account. Your bank may charge a small fee.</div>
      </>
    );
    footer = primary('Continue', () => setStep('details'), !!quote);
  } else if (step === 'details' && showSummary) {
    // Approved board "Add G$: saved details": a returning customer checks the amount and their saved details on one
    // screen, ticks one box and gets the bank details. The ID is shared only for this order, as the line under it says.
    body = (
      <>
        <div className="gc-card" style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span className="gc-saved__lab" style={{ fontWeight: 600 }}>You pay</span>
          <b style={{ fontSize: 30, letterSpacing: '-0.02em' }}>{formatNaira(amount)}</b>
          {quote && <span className="gc-saved__lab">You'll receive {formatAssetAmount(quote.amountOutMin ?? quote.gOutMin, asset)}</span>}
        </div>
        <div className="gc-card gc-saved" data-testid="saved-details">
          <div className="gc-saved__row">
            <span className="gc-saved__ic"><Icon name="bank" size={20} /></span>
            <span className="gc-saved__body">
              <span className="gc-saved__lab">Paying from</span>
              <b>{`${bank.selectedInstitution?.name?.trim() ?? 'Your bank'} •••• ${bank.accountIdentifier.slice(-4)}`}</b>
              <span className="gc-saved__sub" role="status">
                {bank.verificationStatus === 'verified' && bank.accountName ? bank.accountName : bank.verificationStatus === 'error' ? (bank.verificationError || 'Could not verify this account') : 'Checking your account…'}
              </span>
            </span>
            <button type="button" className="gc-saved__change gc-hit" onClick={() => setEditDetails(true)}>Change</button>
          </div>
          <div className="gc-saved__row">
            <span className="gc-saved__ic"><Icon name="shield" size={20} /></span>
            <span className="gc-saved__body">
              <span className="gc-saved__lab">Your details</span>
              <b>{`${idType} •••• ${idNumber.slice(-4)}, born ${birthDate.slice(0, 4)}`}</b>
              <span className="gc-saved__sub">Saved on this device only</span>
            </span>
            <button type="button" className="gc-saved__change gc-hit" onClick={() => setEditDetails(true)}>Change</button>
          </div>
        </div>
        <label className="gc-sm" style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 14 }}>
          <input
            type="checkbox"
            checked={agree && shareOk}
            onChange={(e) => {
              setAgree(e.target.checked);
              setShareOk(e.target.checked);
            }}
            style={{ marginTop: 3 }}
          />
          <span>I will pay from this account, with my own money.</span>
        </label>
        <div className="gc-sm">
          Used only to check who is paying. GoodCash doesn&apos;t keep them.{' '}
          <button type="button" className="gc-hit" onClick={() => void forgetRemembered()} style={{ padding: 0, background: 'none', border: 0, font: 'inherit', fontWeight: 700, color: 'var(--gc-pu-text, #5b39a9)', textDecoration: 'underline', cursor: 'pointer' }}>
            Forget my details
          </button>
        </div>
        {error && <div className="gc-note" style={{ background: '#ffe1e1' }}>{error}</div>}
      </>
    );
    footer = (
      <>
        <button type="button" onClick={() => setStep('amount')} className="gc-btn gc-btn--white gc-hit" style={{ width: 'auto', flex: '1 1 0' }}>Back</button>
        <div style={{ flex: '2 1 0' }}>{primary('Get bank details to pay', () => void submitDetails(), confirmOk)}</div>
      </>
    );
  } else if (step === 'details') {
    title = 'Your details';
    body = (
      <>
        <div className="gc-note">By law we must know who is paying. You&apos;ll check everything before anything is sent.</div>
        {showSummary ? (
          <div className="gc-card gc-saved" data-testid="saved-details">
            <div className="gc-saved__row">
              <span className="gc-saved__body">
                <span className="gc-saved__lab">Paying from</span>
                <b>{`${bank.selectedInstitution?.name?.trim() ?? 'Your bank'} •••• ${bank.accountIdentifier.slice(-4)}`}</b>
                <span className="gc-saved__sub" role="status">
                  {bank.verificationStatus === 'verified' && bank.accountName ? bank.accountName : bank.verificationStatus === 'error' ? (bank.verificationError || 'Could not verify this account') : 'Checking your account…'}
                </span>
              </span>
              <button type="button" className="gc-saved__change gc-hit" onClick={() => setEditDetails(true)}>Change</button>
            </div>
            <div className="gc-saved__row">
              <span className="gc-saved__body">
                <span className="gc-saved__lab">Your details</span>
                <b>{`${idType} •••• ${idNumber.slice(-4)}, born ${birthDate.slice(0, 4)}`}</b>
                <span className="gc-saved__sub">Saved on this device only</span>
              </span>
              <button type="button" className="gc-saved__change gc-hit" onClick={() => setEditDetails(true)}>Change</button>
            </div>
          </div>
        ) : (
        <>
        <Field label="Bank you will pay from">
          <BankPicker banks={bank.institutions} loading={bank.institutionsLoading} value={bank.institutionCode} onChange={bank.setInstitutionCode} label="Bank you will pay from" />
        </Field>
        <Field label="Account number">
          <input className={INPUT} inputMode="numeric" maxLength={10} value={bank.accountIdentifier} onChange={(e) => bank.setAccountIdentifier(e.target.value.replace(/\D/g, ''))} placeholder="10-digit account number" aria-label="Account number" />
        </Field>
        <div className="gc-note" style={{ background: bank.verificationStatus === 'verified' ? '#d9f9e8' : '#f5f4fd' }}>
          {bank.verificationStatus === 'loading' && 'Checking your account…'}
          {bank.verificationStatus === 'idle' && 'Choose your bank and enter your account number'}
          {bank.verificationStatus === 'error' && (bank.verificationError || 'Could not verify this account')}
          {bank.verificationStatus === 'verified' && bank.accountName && (
            <>
              <div className="gc-lab">Account name</div>
              <b>{bank.accountName}</b>
            </>
          )}
        </div>
        {bank.verificationStatus === 'verified' && (
          <label className="gc-sm" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" checked={bank.confirmed} onChange={(e) => bank.setConfirmed(e.target.checked)} />
            This is my own account
          </label>
        )}
        <Field label="Date of birth">
          <input className={INPUT} type="date" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} aria-label="Date of birth" />
        </Field>
        {birthDate && !isAdultDate(birthDate) && <div className="gc-sm" style={{ color: '#b00020' }}>You must be 18 or older.</div>}
        <Field label="ID number">
          <div className="flex gap-2 mb-2">
            {(['BVN', 'NIN'] as const).map((t) => (
              <button key={t} type="button" onClick={() => setIdType(t)} className={`gc-pill gc-hit ${idType === t ? 'gc-pill--on' : ''}`}>{t}</button>
            ))}
          </div>
          <div style={{ position: 'relative' }}>
            <input
              className={INPUT}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={11}
              value={idNumber}
              onChange={(e) => setIdNumber(e.target.value.replace(/\D/g, ''))}
              placeholder={`11-digit ${idType}`}
              aria-label="ID number"
              autoComplete="off"
              data-1p-ignore
              data-lpignore="true"
              // Shown as typed: a BVN or NIN is an ID number, not a password, and people need to see it to check it
            />
          </div>
        </Field>
        <IdPrivacyNote idType={idType} />
        </>
        )}
        {rememberAvailable && (
          <div className="gc-note" data-testid="remember-id">
            {usedRemembered && (
              <div className="gc-sm" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <span>Filled in from this device.</span>
                <button type="button" className="gc-hit" onClick={() => void forgetRemembered()} style={{ minHeight: 44, background: 'none', border: 0, fontWeight: 700, textDecoration: 'underline', cursor: 'pointer' }}>
                  Forget my details
                </button>
              </div>
            )}
            <label className="gc-sm" style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
              <input type="checkbox" checked={rememberIdBox} onChange={(e) => { rememberTouched.current = true; setRememberIdBox(e.target.checked); }} style={{ marginTop: 3 }} />
              <span>Remember my bank account, date of birth and {idType} on this device</span>
            </label>
            <div className="gc-sm" style={{ marginTop: 6 }}>
              Saved and locked on this phone only. We never get a copy. Don't tick this on a shared phone.
            </div>
          </div>
        )}
      </>
    );
    footer = (
      <>
        <button type="button" onClick={() => setStep('amount')} className="gc-btn gc-btn--white gc-hit" style={{ width: 'auto', flex: '1 1 0' }}>Back</button>
        <div style={{ flex: '2 1 0' }}>{primary('Continue', () => { setError(null); setStep('confirm'); }, detailsOk)}</div>
      </>
    );
  } else if (step === 'confirm') {
    title = 'Check and agree';
    const rows: Array<[string, string]> = [
      ['You pay', formatNaira(amount)],
      ['From', `${bank.selectedInstitution?.name?.trim() ?? 'your bank'} ••• ${bank.accountIdentifier.slice(-4)}`],
      ['Account name', bank.accountName ?? ''],
      ["You'll receive", quote ? formatAssetAmount(quote.amountOutMin ?? quote.gOutMin, asset) : '—'],
      ['To your wallet', `${wallet.slice(0, 6)}…${wallet.slice(-4)}`],
      [idType, `••••••• ${idNumber.slice(-4)}`],
    ];
    body = (
      <>
        <div className="gc-card gc-cost" style={{ padding: '8px 14px' }}>
          {rows.map(([k, v]) => (
            <div key={k} className="gc-row">
              <span>{k}</span>
              <b style={{ textAlign: 'right' }}>{v}</b>
            </div>
          ))}
        </div>
        <label className="gc-sm" style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
          <input type="checkbox" checked={shareOk} onChange={(e) => setShareOk(e.target.checked)} style={{ marginTop: 3 }} />
          <span>I agree that my name, date of birth and {idType} are sent to GoodCash's payment partner to check who is paying, for this order only. GoodCash does not keep them.</span>
        </label>
        <label className="gc-sm" style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} style={{ marginTop: 3 }} />
          <span>I&apos;ll pay from this account with my own money. Payments from other accounts are sent back.</span>
        </label>
        {error && <div className="gc-note" style={{ background: '#ffe1e1' }}>{error}</div>}
      </>
    );
    footer = (
      <>
        <button type="button" onClick={() => setStep('details')} className="gc-btn gc-btn--white gc-hit" style={{ width: 'auto', flex: '1 1 0' }}>Back</button>
        <div style={{ flex: '2 1 0' }}>{primary('Get bank details', () => void submitDetails(), confirmOk)}</div>
      </>
    );
  } else if ((step === 'pay' || step === 'waiting') && order && (stage === 'expired' || stage === 'refund')) {
    title = stage === 'expired' ? 'Time ran out' : 'Payment returned';
    body =
      stage === 'expired' ? (
        <div className="gc-note" style={{ background: '#ffe1e1' }}>Time ran out before your payment arrived. Any money you sent comes back. You can start again.</div>
      ) : (
        <div className="gc-note" style={{ background: '#fff1bf' }}>Your payment is being returned. It came from another account, or the amount was different.</div>
      );
    footer = primary('Start again', () => { save(null); saved.current = null; setOrder(null); setStage('waiting'); setStep('amount'); }, true);
  } else if (step === 'pay' && order) {
    title = 'Send the money';
    const left = timeLeft(order.validUntil, now);
    const details: Array<[string, string]> = [
      ['Bank', order.bank.institution],
      ['Account number', order.bank.accountIdentifier],
      ['Account name', order.bank.accountName],
      ['Amount', String(Number(order.amountToTransfer))],
    ];
    body = (
      <>
        <div className="gc-note" style={{ background: '#fff1bf' }}>
          Open your bank app and send exactly <b>{formatNaira(Number(order.amountToTransfer))}</b> to this account, from <b>your own account</b>.
        </div>
        {details.map(([k, v]) => (
          <div key={k} className="gc-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '10px 14px' }}>
            <div style={{ minWidth: 0 }}>
              <div className="gc-lab">{k}</div>
              <b style={{ fontSize: k === 'Account number' || k === 'Amount' ? 22 : 16, overflowWrap: 'anywhere' }}>{k === 'Amount' ? formatNaira(Number(v)) : v}</b>
            </div>
            <button type="button" className="gc-pill gc-hit" onClick={() => copy(k, v)}>{copied === k ? 'Copied' : 'Copy'}</button>
          </div>
        ))}
        <div className="gc-sm">
          {left ? <>Pay within <b>{left}</b>. </> : null}
          A different amount, or a payment from someone else's account, is sent back.
        </div>
        {emailBox}
      </>
    );
    footer = primary("I've sent the money", () => { save({ order, wallet, asset, sent: true }); saved.current = { order, wallet, asset, sent: true }; setStep('waiting'); }, true);
  } else if (step === 'waiting' && order) {
    title = stage === 'received' ? 'Payment received' : stage === 'review' ? 'Checking your payment' : 'Waiting for your payment';
    body = (
      <>
        {stage === 'received' ? (
          <div className="gc-note" style={{ background: '#d9f9e8' }}>
            <b>We got your {formatNaira(Number(order.amountToTransfer))}.</b>
            <div className="gc-sm" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className="w-4 h-4 shrink-0 rounded-full border border-[#e1ddfe] border-t-transparent animate-spin" aria-hidden="true" />
              <span>
                {auto
                  ? `Your money is being turned into ${what}. It goes to your wallet by itself. Nothing to tap.`
                  : `Your money is being turned into ${what}. Keep this page open. In a few minutes it will ask you to tap once to get your ${what}.`}
              </span>
            </div>
          </div>
        ) : stage === 'review' ? (
          <div className="gc-note" style={{ background: '#fff1bf' }}>
            <b>Your payment arrived and is being checked.</b>
            <div className="gc-sm">This can take longer than usual. You don't need to do anything, and please don't send it again.</div>
          </div>
        ) : (
          <div className="gc-note">
            <b>Waiting for your bank transfer.</b>
            <div className="gc-sm">This page updates when it arrives, usually in a few minutes. Don't send twice.</div>
          </div>
        )}
        {stage === 'waiting' && (
          <button type="button" className="gc-pill gc-hit" style={{ alignSelf: 'flex-start' }} onClick={() => setShowBank((v) => !v)}>
            {showBank ? 'Hide bank details' : 'Show bank details again'}
          </button>
        )}
        {auto ? (
          <div className="gc-note">You can close this page. Your {what} still arrives{emailState === 'saved' ? ", and we'll email you" : ''}.</div>
        ) : (
          <div className="gc-note" style={{ background: '#fff1bf' }}>
            <b>Please keep GoodCash open in this tab.</b> Keep this page open. It moves on by itself when your money arrives.
          </div>
        )}
        {stage !== 'review' && emailBox}
        {stage === 'waiting' && showBank && (
          <div className="gc-card gc-cost" style={{ padding: '8px 14px' }}>
            <div className="gc-row"><span>Bank</span><b>{order.bank.institution}</b></div>
            <div className="gc-row"><span>Account number</span><b>{order.bank.accountIdentifier}</b></div>
            <div className="gc-row"><span>Account name</span><b>{order.bank.accountName}</b></div>
            <div className="gc-row"><span>Amount</span><b>{formatNaira(Number(order.amountToTransfer))}</b></div>
          </div>
        )}
      </>
    );
    footer = <button type="button" onClick={finish} className="gc-btn gc-btn--white gc-hit" style={{ width: '100%' }}>Hide this (keep the tab open)</button>;
  } else if (step === 'swap') {
    title = `Get your ${what} now`;
    body = (
      <>
        <div className="gc-note" style={{ background: '#d9f9e8' }}>
          <b style={{ fontSize: 18 }}>{order ? `Your ${formatNaira(Number(order.amountToTransfer))} has arrived!` : 'Your money has arrived!'}</b>
          <div className="gc-sm" style={{ marginTop: 4 }}>
            It is waiting for you. <b>Tap "Get my {what}" below to receive your {what} in your wallet.</b> Your {what} is only added after you tap.
          </div>
        </div>
        <div className="gc-note">Approve once in your wallet (free). Keep this page open until it&apos;s done.</div>
        {error && <div className="gc-note" style={{ background: '#ffe1e1' }}>{error}</div>}
      </>
    );
    footer = primary(`Get my ${what}`, () => void getG(), true);
  } else if (step === 'working' && auto) {
    title = `Getting your ${what}`;
    body = (
      <>
        <div className="gc-note" style={{ background: '#d9f9e8' }} role="status" aria-live="polite">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span className="w-8 h-8 shrink-0 rounded-full border-4 border-[#e1ddfe] border-t-transparent animate-spin" aria-hidden="true" />
            <b style={{ fontSize: 18 }}>
              {order ? `Turning your ${formatNaira(Number(order.amountToTransfer))} into ${what}…` : `Turning your money into ${what}…`}
            </b>
          </div>
          <div className="gc-sm" style={{ marginTop: 6 }}>It goes to your wallet by itself, usually in a few minutes. Nothing to tap.</div>
        </div>
        <div className="gc-note">You can close this page. Your {what} still arrives{emailState === 'saved' ? ", and we'll email you" : ''}.</div>
      </>
    );
    footer = <button type="button" onClick={finish} className="gc-btn gc-btn--white gc-hit" style={{ width: '100%' }}>Close</button>;
  } else if (step === 'returned') {
    title = 'We sent your money back';
    body = (
      <div className="gc-note" style={{ background: '#fff1bf' }}>
        <b>We couldn&apos;t turn it into {what} this time.</b>
        <div className="gc-sm">Your money is safe. It went back to your wallet as dollars. Message us and we&apos;ll sort it out.</div>
      </div>
    );
    footer = (
      <a href={HELP_URL} target="_blank" rel="noreferrer" className="gc-btn gc-hit" style={{ width: '100%', textDecoration: 'none' }}>
        Message us
      </a>
    );
  } else if (step === 'working') {
    title = `Getting your ${what}`;
    body = (
      <>
        <div className="gc-note" style={{ background: '#d9f9e8' }} role="status" aria-live="polite">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span className="w-8 h-8 shrink-0 rounded-full border-4 border-[#e1ddfe] border-t-transparent animate-spin" aria-hidden="true" />
            <b style={{ fontSize: 18 }}>
              {order ? `Turning your ${formatNaira(Number(order.amountToTransfer))} into ${what}…` : `Turning your money into ${what}…`}
            </b>
          </div>
          <div className="gc-sm" style={{ marginTop: 6 }}>Almost there. It takes about a minute.</div>
        </div>
        <div className="gc-note" style={{ background: '#fff1bf' }}>
          <b>Please keep this tab open.</b> You will see a message here when your {what} arrives.
        </div>
      </>
    );
    footer = <button type="button" onClick={finish} className="gc-btn gc-btn--white gc-hit" style={{ width: '100%' }}>Hide this (keep the tab open)</button>;
  } else {
    title = 'All done';
    body = (
      <div className="gc-note" style={{ background: '#d9f9e8' }}>
        <b style={{ fontSize: 20 }}>Your {what} has arrived.</b>
        <div className="gc-sm">It is in your wallet now. {asset === 'celo' ? 'It will pay the small network fee when you cash out.' : 'You can cash out any time.'}{emailState === 'saved' ? " We've also sent you an email." : ''}</div>
      </div>
    );
    footer = primary('Done', finish, true);
  }

  return (
    <Modal label={`Add ${what}`} title={title} onClose={finish} z={80} tone="white" size="lg" footer={footer}>
      <Progress step={step} asset={asset} />
      {body}
    </Modal>
  );
};

export default AddGsModal;
