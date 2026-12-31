import { isPaidOutStatus } from '../lib/useOffRamp';
import { startPolling } from '../lib/polling';
import { GOODCASH_FEE_PERCENT, nairaFromUsdt } from '../lib/units';
import { signedInWithEmail, friendlyPayError, hasInjectedWallet, PLACEHOLDER_DEPOSIT_ADDRESS } from '../lib/router';
import { getWalletLink, openWalletApp } from '../lib/walletLink';
import { reportIssue } from '../lib/diag';
import { maskEmail } from '../lib/magicWallet';
import { ORDERS_API_BASE } from '../lib/rate';
import { SupportModal } from './SupportModal';
import React, { useState, useEffect, useRef } from 'react';
import type { Language } from '../lib/i18n';
import { getTranslations } from '../lib/i18n';

import {
  useOffRamp,
  paycrestOrderAmount,
  fetchOrderDetails,
  fetchOrderStatus,
  type OffRampOrder,
  type OffRampStatus,
} from '../lib/useOffRamp';

/** Plain words for where a payout is, from the partner's status. Never shows partner or token names. */
function payoutStageText(status?: string): string {
  switch (status) {
    case 'initiated':
      return 'Waiting for your payment. It can take a minute or two to show.';
    case 'deposited':
    case 'pending':
      return 'We have your payment. Your bank payout is being arranged.';
    case 'fulfilling':
      return 'Your bank is being paid now. Banks can take a few minutes to show it.';
    case 'fulfilled':
    case 'validated':
    case 'settling':
    case 'settled':
      return 'Your naira has been sent to your bank.';
    default:
      return 'We have your payment. Your bank is being paid now.';
  }
}

export interface CashOutTrackerProps {
  // Swap execution info
  txHash: string;
  usdtReceived: number;
  amountGSwapped: number;
  residualBalanceG?: number;
  residualBalanceUsdt?: number;

  // Bank recipient info (from Cash out screen)
  bankName: string;
  accountNumber: string;
  accountHolderName: string;

  // Rate & currency estimates
  ngnPerUsdt?: number | null;
  estimatedNaira?: number;

  // Wallet
  walletAddress: string;

  // Testing & state overrides
  initialOrder?: Partial<OffRampOrder> | null;
  /** When the wallet is connected: sends the exact USDT deposit in one tap. */
  onSendDeposit?: (to: string, amount: string, orderId: string) => Promise<void>;
  /** The app already paid the partner automatically */
  depositSent?: boolean;
  initialStep?: 1 | 2 | 3 | 4;
  initialFailureState?: 'expired' | 'refunded' | 'delayed' | null;
  delayedTimeoutMinutes?: number;

  // Callbacks
  onDone: () => void;
  onCancel?: () => void;
  /** Paid screen: start another cash out */
  onAgain?: () => void;
  /** When this cash out was made (from History), for the date on Paying and the receipt */
  startedAt?: number | null;
  /** The payment window closed (or the order can't be paid): leave so a fresh payout can be offered. */
  onOrderClosed?: () => void;
  onSettled?: (info: { orderId: string; nairaAmount: number | null }) => void;
  /** Email wallets: the email they signed in with. They get the "naira sent" email without typing it. */
  autoEmail?: string | null;
  language?: Language;
}


const iconProps = {
  width: 18,
  height: 18,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  style: { flex: 'none' },
};
const WarnIcon = () => (
  <svg {...iconProps}><path d="M12 4 2.5 20h19L12 4Z" /><path d="M12 10v4M12 17.5v.01" /></svg>
);
const UndoIcon = () => (
  <svg {...iconProps}><path d="M9 14 4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></svg>
);
const ClockIcon = () => (
  <svg {...iconProps}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
);

export const CashOutTracker: React.FC<CashOutTrackerProps> = ({
  txHash,
  usdtReceived,
  amountGSwapped,
  residualBalanceG = 0,
  residualBalanceUsdt = 0,
  bankName,
  accountNumber,
  accountHolderName,
  ngnPerUsdt = null,
  estimatedNaira: customEstimatedNaira,
  walletAddress,
  initialOrder = null,
  onSendDeposit,
  depositSent = false,
  initialStep,
  initialFailureState = null,
  delayedTimeoutMinutes = 15,
  onDone,
  onCancel,
  onAgain,
  startedAt = null,
  onOrderClosed,
  onSettled,
  autoEmail = null,
  language,
}) => {
  const {
    order: hookOrder,
    status: hookStatus,
    createOrder,
  } = useOffRamp();

  // Translations
  const t = language ? getTranslations(language) : undefined;

  // Internal state
  const [copied, setCopied] = useState(false);
  const [userSent, setUserSent] = useState(depositSent);
  const [sentAt, setSentAt] = useState<number | null>(depositSent ? Date.now() : null);
  const [secondsRemaining, setSecondsRemaining] = useState<number>(900); // 15 mins default
  const [activeFailure, setActiveFailure] = useState<'expired' | 'refunded' | 'delayed' | null>(
    initialFailureState
  );

  // Active order object (falls back to synthetic or initial order)
  const defaultOrderId = `ord-${txHash.slice(2, 10)}`;
  const [localOrder, setLocalOrder] = useState<OffRampOrder>(() => {
    if (initialOrder) {
      return {
        orderId: initialOrder.orderId ?? defaultOrderId,
        receiveAddress: initialOrder.receiveAddress ?? '',
        amountToSend: initialOrder.amountToSend ?? usdtReceived.toFixed(4),
        currency: initialOrder.currency ?? 'USDT',
        network: initialOrder.network ?? 'celo',
        memo: initialOrder.memo,
        amount: initialOrder.amount,
        rate: initialOrder.rate,
        expectedNaira: initialOrder.expectedNaira,
        senderFee: initialOrder.senderFee ?? '0.00',
        transactionFee: initialOrder.transactionFee ?? '0.00',
        validUntil:
          initialOrder.validUntil ?? new Date(Date.now() + 15 * 60 * 1000).toISOString(),
        status: (initialOrder.status as OffRampStatus) ?? 'initiated',
        paymentReference: initialOrder.paymentReference ?? null,
      };
    }
    return {
      orderId: defaultOrderId,
      receiveAddress: '',
      amountToSend: usdtReceived.toFixed(4),
      currency: 'USDT',
      network: 'celo',
      memo: undefined,
      amount: undefined,
      rate: undefined,
      expectedNaira: undefined,
      senderFee: '0.00',
      transactionFee: '0.00',
      validUntil: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      status: 'initiated',
      paymentReference: null,
    };
  });

  // Calculate Naira estimate from actual swap output — never a hardcoded rate.
  // usdtReceived is the real amount from the on-chain swap, so multiply directly
  // by the live NGN/USDT rate rather than re-deriving through getCashoutRate.
  const swapNairaEstimate: number | null = (() => {
    if (customEstimatedNaira && customEstimatedNaira > 0) return customEstimatedNaira;
    if (ngnPerUsdt && ngnPerUsdt > 0 && usdtReceived > 0) {
      return nairaFromUsdt(usdtReceived, ngnPerUsdt);
    }
    return null;
  })();

  // The order response is authoritative when available. amountToSend and fees
  // come from Paycrest; expected NGN is amount × rate from that response.
  const orderNairaEstimate: number | null = (() => {
    if (localOrder.expectedNaira !== undefined) {
      const value = Number(localOrder.expectedNaira);
      return Number.isFinite(value) ? value : null;
    }
    if (localOrder.amount && localOrder.rate) {
      const value = Number(localOrder.amount) * Number(localOrder.rate);
      return Number.isFinite(value) ? value : null;
    }
    return null;
  })();

  const nairaEstimate = orderNairaEstimate ?? swapNairaEstimate;

  // Auto-initiate Paycrest order creation on mount if not provided
  useEffect(() => {
    if (initialOrder) return;

    createOrder({
      amountUsdt: paycrestOrderAmount(usdtReceived),
      usdtReceived,
      swapTxHash: txHash,
      refundAddress: walletAddress,
      recipient: {
        institution: bankName,
        accountIdentifier: accountNumber,
        accountName: accountHolderName,
        memo: 'GoodCash payout',
      },
    }).catch(() => {
      // If backend worker is unreachable, keep localOrder fallback
    });
  }, [initialOrder, createOrder, usdtReceived, txHash, walletAddress, bankName, accountNumber, accountHolderName]);

  // After a reload we may only know the order id. Load the real payment details from the server
  // (never invent them), so the app can pay for the customer.
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadTry, setLoadTry] = useState(0);
  useEffect(() => {
    const id = localOrder.orderId;
    if (localOrder.receiveAddress) return;
    // Give up waiting after a while, so nobody is left looking at a spinner
    const timer = setTimeout(() => setLoadFailed(true), 15000);
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
      return () => clearTimeout(timer);
    }
    let alive = true;
    fetchOrderDetails(id)
      .then((d) => {
        if (!alive || !d.receiveAddress) return;
        setLoadFailed(false);
        setLocalOrder((prev) => ({
          ...prev,
          receiveAddress: d.receiveAddress ?? prev.receiveAddress,
          amountToSend: d.amountToSend ?? prev.amountToSend,
          validUntil: d.validUntil ?? prev.validUntil,
          status: (d.status as OffRampStatus) ?? prev.status,
        }));
      })
      .catch(() => {
        if (alive) setLoadFailed(true);
      });
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [localOrder.orderId, localOrder.receiveAddress, loadTry]);

  // Ask the server where this order is. This must not depend on the hook's own `order`: an order that arrives already
  // created (one tap, or after a reload) is never in the hook, and a check that needs it silently does nothing.
  const [refreshing, setRefreshing] = useState(false);
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const [checkFailed, setCheckFailed] = useState(false);
  const checkNow = React.useCallback(async () => {
    const id = localOrder.orderId;
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return; // a made-up demo id is never asked about
    setRefreshing(true);
    try {
      const fresh = await fetchOrderStatus(id);
      setLocalOrder((prev) => ({
        ...prev,
        status: fresh.status,
        paymentReference: fresh.paymentReference ?? prev.paymentReference,
        receiveAddress: prev.receiveAddress || fresh.receiveAddress,
        amountToSend: prev.amountToSend || fresh.amountToSend,
        validUntil: prev.validUntil || fresh.validUntil,
      }));
      setCheckedAt(Date.now());
      setCheckFailed(false);
    } catch {
      setCheckFailed(true);
    } finally {
      setRefreshing(false);
    }
  }, [localOrder.orderId]);

  // Sync hookOrder updates
  useEffect(() => {
    if (hookOrder) {
      setLocalOrder(hookOrder);
    }
  }, [hookOrder]);

  // Sync failure state from hook status or props
  useEffect(() => {
    if (initialFailureState) {
      setActiveFailure(initialFailureState);
      return;
    }

    const currentStatus = hookOrder?.status ?? localOrder.status ?? hookStatus;
    if (currentStatus === 'expired') {
      setActiveFailure('expired');
    } else if (currentStatus === 'refunded' || currentStatus === 'refunding') {
      setActiveFailure('refunded');
    }
  }, [initialFailureState, hookOrder?.status, localOrder.status, hookStatus]);

  // If order status updates to deposited/pending, auto-set userSent and record sentAt
  useEffect(() => {
    const s = hookOrder?.status ?? localOrder.status;
    if (s === 'deposited' || s === 'pending' || s === 'fulfilling' || isPaidOutStatus(s)) {
      if (!userSent) setUserSent(true);
      if (!sentAt) setSentAt(Date.now());
    }
  }, [hookOrder?.status, localOrder.status, userSent, sentAt]);

  // How long the customer has been waiting, so a slow payout never feels like a frozen screen
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    if (!sentAt) return;
    const iv = setInterval(() => setNowTick(Date.now()), 30_000);
    return () => clearInterval(iv);
  }, [sentAt]);
  const waitedMinutes = sentAt ? Math.floor((nowTick - sentAt) / 60_000) : null;

  // Check delayed payout timer if deposit initiated or user marked sent
  useEffect(() => {
    if (activeFailure || !sentAt) return;

    const interval = setInterval(() => {
      const elapsedMs = Date.now() - sentAt;
      const elapsedMinutes = elapsedMs / (1000 * 60);
      const isSettled = isPaidOutStatus(localOrder.status);

      if (!isSettled && elapsedMinutes >= delayedTimeoutMinutes) {
        setActiveFailure('delayed');
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [sentAt, activeFailure, delayedTimeoutMinutes, localOrder.status]);

  // Countdown timer for validUntil
  useEffect(() => {
    if (!localOrder.validUntil) return;
    const expiryTime = new Date(localOrder.validUntil).getTime();

    const updateTimer = () => {
      const remainingSecs = Math.max(0, Math.floor((expiryTime - Date.now()) / 1000));
      setSecondsRemaining(remainingSecs);

      if (remainingSecs <= 0 && !userSent && !isPaidOutStatus(localOrder.status)) {
        setActiveFailure('expired');
      }
    };

    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [localOrder.validUntil, userSent, localOrder.status]);

  // Poll status on load and on an interval regardless of tapping "I've sent it"
  useEffect(() => {
    if (isPaidOutStatus(localOrder.status) || localOrder.status === 'refunded' || localOrder.status === 'error' || activeFailure) return;

    // Check on load, then every few seconds until the order is finished
    return startPolling(checkNow, { base: 4000 });
  }, [localOrder.status, activeFailure, checkNow]);

  // Format countdown string MM:SS
  const formatCountdown = (totalSecs: number) => {
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  // Format validUntil target time
  const formatTargetTime = (isoString?: string) => {
    if (!isoString) return '15 minutes';
    try {
      const d = new Date(isoString);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch {
      return '15 minutes';
    }
  };

  // Tell the parent when the payout settles so History can show "Paid"
  const settledReported = useRef(false);
  useEffect(() => {
    if (isPaidOutStatus(localOrder.status) && !settledReported.current) {
      settledReported.current = true;
      onSettled?.({ orderId: localOrder.orderId, nairaAmount: nairaEstimate });
    }
  }, [localOrder.status, localOrder.orderId, nairaEstimate, onSettled]);

  // Determine current Step (1, 2, 3, or 4)
  // "Paying to your bank" is only true once a payment exists: our own confirmed transfer, or the
  // payout partner reporting that it has received one. Tapping "I've paid manually" proves nothing.
  const [paidByApp, setPaidByApp] = useState(depositSent);
  const paymentSeen =
    localOrder.status === 'deposited' ||
    localOrder.status === 'pending' ||
    localOrder.status === 'fulfilling' ||
    localOrder.status === 'settling';
  const paymentConfirmed = paidByApp || paymentSeen;
  const currentStep = (() => {
    if (initialStep !== undefined && initialStep > 2) return initialStep;
    if (isPaidOutStatus(localOrder.status)) return 4;
    if (paymentConfirmed) return 3;
    if (initialStep !== undefined) return initialStep;
    return 2; // Step 1 is completed instantly upon swap; default to Step 2 action
  })();

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(localOrder.receiveAddress);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard fallback
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const [supportOpen, setSupportOpen] = useState(false);
  const [notifyEmail, setNotifyEmail] = useState(() => {
    try {
      return localStorage.getItem('goodcash_support_email') ?? '';
    } catch {
      return '';
    }
  });
  const [notifyState, setNotifyState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle');

  // Email wallets: signed up with the email they signed in with, unless they choose another one
  const [useOtherEmail, setUseOtherEmail] = useState(false);
  const autoOn = !!autoEmail && !useOtherEmail;
  const handleNotify = async (typed?: string) => {
    const email = (typed ?? notifyEmail).trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      setNotifyState('error');
      return;
    }
    setNotifyState('sending');
    try {
      const res = await fetch(`${ORDERS_API_BASE}/notify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId, email, ...(nairaEstimate ? { naira: `₦${Math.round(nairaEstimate).toLocaleString('en-US')}` } : {}) }),
      });
      if (!res.ok) throw new Error('notify failed');
      try {
        localStorage.setItem('goodcash_support_email', email);
      } catch {
        // optional convenience only
      }
      setNotifyState('done');
    } catch {
      setNotifyState('error');
    }
  };
  const addressReady =
    Boolean(localOrder.receiveAddress) &&
    localOrder.receiveAddress.toLowerCase() !== PLACEHOLDER_DEPOSIT_ADDRESS.toLowerCase();
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [orderClosed, setOrderClosed] = useState(false);

  const handleSendNow = async () => {
    if (!onSendDeposit) return;
    setSending(true);
    setSendError(null);
    try {
      await onSendDeposit(localOrder.receiveAddress, localOrder.amountToSend, localOrder.orderId);
      setPaidByApp(true);
      handleUserSent();
    } catch (e) {
      const named = String((e as Error)?.name ?? '') + String((e as Error)?.message ?? '');
      if (/DepositPendingError/.test(named)) {
        // Sent, just not confirmed yet: move on and never invite a second payment
        setPaidByApp(true);
        handleUserSent();
        return;
      }
      if (/ORDER_EXPIRED/.test(named)) setOrderClosed(true);
      setSendError(friendlyPayError(e));
      if (!/ORDER_|user rejected|user denied|rejected the request/i.test(String((e as Error)?.message ?? ''))) {
        reportIssue('deposit_failed', e, { orderId, txHash });
      }
    } finally {
      setSending(false);
    }
  };

  const handleUserSent = () => {
    setUserSent(true);
    setSentAt(Date.now());
    void checkNow();
  };

  const emailPrompt = (
    <div className="gc-card gc-trk__email">
      {autoOn && notifyState !== 'error' ? (
        <span>
          {notifyState === 'done' ? <>We&apos;ll email you at <b>{maskEmail(autoEmail!)}</b> when it&apos;s sent.</> : 'Setting up your email…'}{' '}
          <button
            type="button"
            className="gc-linkbtn gc-hit"
            onClick={() => {
              setUseOtherEmail(true);
              setNotifyEmail('');
              setNotifyState('idle');
            }}
          >
            Use another email
          </button>
        </span>
      ) : notifyState === 'done' ? (
        <span><b>We'll email you</b> the moment your naira is sent. You can close the app.</span>
      ) : (
        <>
          <b>Want an email when it is sent?</b>
          <div className="gc-trk__emailrow">
            <input
              type="email"
              inputMode="email"
              autoComplete="email"
              aria-label="Email me when it's sent"
              value={notifyEmail}
              onChange={(e) => { setNotifyEmail(e.target.value); if (notifyState === 'error') setNotifyState('idle'); }}
              placeholder="you@example.com"
              className="gc-field"
            />
            <button type="button" onClick={() => void handleNotify()} disabled={notifyState === 'sending'} className="gc-btn gc-btn--white gc-hit">
              {notifyState === 'sending' ? 'Saving…' : 'Email me'}
            </button>
          </div>
          {notifyState === 'error' && (
            <div role="alert" className="gc-sm" style={{ color: '#b00020' }}>Please enter a valid email address and try again.</div>
          )}
        </>
      )}
    </div>
  );

  const explorerUrl = `https://celo.blockscout.com/tx/${txHash}`;
  const orderId = localOrder.orderId;
  // Only the partner's own reference is ever shown; with none, the row is left out.
  const bankReference = localOrder.paymentReference || null;

  const when = startedAt ? new Date(startedAt) : null;
  const clock = when ? `${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}` : null;
  const doneText = clock ? `Done, ${clock}` : 'Done';
  type StepLook = 'done' | 'current' | 'wait';
  const timeline: { n: number; label: string; st: StepLook; sub: string }[] = [
    { n: 1, label: 'G$ changed to dollars', st: 'done', sub: doneText },
    {
      n: 2,
      label: 'Payment sent',
      st: currentStep > 2 ? 'done' : currentStep === 2 ? 'current' : 'wait',
      sub: currentStep > 2 ? (depositSent ? doneText : 'Done') : 'Waiting for you to confirm',
    },
    {
      n: 3,
      label: 'Sent to your bank',
      st: currentStep === 4 ? 'done' : currentStep === 3 ? 'current' : 'wait',
      sub:
        currentStep !== 3 ? 'Waiting'
        : localOrder.status === 'initiated' ? payoutStageText(localOrder.status)
        : waitedMinutes !== null && waitedMinutes >= 1 ? `Usually a few minutes. Waiting ${waitedMinutes} min so far.`
        : 'Usually a few minutes',
    },
  ];
  const failureCard = 'gc-card gc-trk__alert';
  const failureBtns = 'gc-btn gc-hit';
  const failureBtnsAlt = 'gc-btn gc-btn--white gc-hit';
  const nairaText = nairaEstimate !== null ? `₦${Math.round(nairaEstimate).toLocaleString('en-US')}` : null;
  const last4 = accountNumber ? accountNumber.replace(/\D/g, '').slice(-4) : '';
  const bankLine = [bankName, last4 ? `•••• ${last4}` : ''].filter(Boolean).join(' ');
  const statusTag =
    currentStep === 4 ? { text: 'Paid', cls: 'gc-trk__tag--paid' }
    : currentStep === 3 ? { text: 'Processing', cls: 'gc-trk__tag--wait' }
    : { text: 'One last step', cls: '' };
  const TickIcon = () => (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M9.9997 15.1709L19.1921 5.97852L20.6063 7.39273L9.9997 17.9993L3.63574 11.6354L5.04996 10.2212L9.9997 15.1709Z" /></svg>
  );

  const [shared, setShared] = useState(false);
  const handleShare = async () => {
    const text = [`GoodCash receipt: ${nairaText ?? 'naira'} sent${bankLine ? ` to ${bankLine}` : ' to bank'}.`, txHash ? `Proof: ${explorerUrl}` : ''].filter(Boolean).join('\n');
    try {
      if (navigator.share) {
        await navigator.share({ text });
        return;
      }
      await navigator.clipboard.writeText(text);
      setShared(true);
      setTimeout(() => setShared(false), 2500);
    } catch {
      // closed the share sheet, or copying is not allowed here
    }
  };

  // Sign the email wallet up once the bank payout has started (a real order exists by then)
  useEffect(() => {
    if (!autoOn || notifyState !== 'idle' || currentStep !== 3 || activeFailure) return;
    void handleNotify(autoEmail!);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOn, notifyState, currentStep, activeFailure]);

  return (
    <div className="gc-tracker gc-trk animate-fade-in" aria-live="polite">
      <div className="gc-trk__main">
      {/* Status */}
      {currentStep !== 4 && (
        <div className="gc-card gc-trk__status">
          <span className={`gc-trk__tag ${statusTag.cls}`}>{statusTag.text}</span>
          <h2 className="gc-trk__title gc-title--status">
            {currentStep === 3 ? (nairaText ? `Paying ${nairaText} to your bank` : 'Paying to your bank') : currentStep === 2 && !activeFailure ? 'Confirm the payment' : 'Processing'}
          </h2>
          {bankLine && <p className="gc-trk__sub">{bankLine}{accountHolderName ? `, ${accountHolderName}` : ''}</p>}
          {(currentStep !== 3 || !bankLine) && (
            <p className="gc-trk__sub">
              {currentStep === 3 ? payoutStageText(localOrder.status) : 'We’ll update this page as each step finishes.'}
            </p>
          )}

          {/* Timeline */}
          <ol className="gc-trk__steps">
            {timeline.map((step, idx) => {
              const st = step.st;
              const last = idx === timeline.length - 1;
              return (
                <li className={`gc-trk__step gc-trk__step--${st}`} key={step.n}>
                  <span className="gc-trk__rail">
                    <span className="gc-trk__dot">{st === 'done' ? <TickIcon /> : st === 'current' ? <ClockIcon /> : null}</span>
                    {!last && <span className="gc-trk__line" />}
                  </span>
                  <span className="gc-trk__steptext">
                    <b>{step.label}</b>
                    <span>{step.sub}</span>
                  </span>
                </li>
              );
            })}
          </ol>

          {currentStep === 3 && !activeFailure && (
            <>
              <div className="gc-trk__note">
                Banks can take up to 20 minutes. You can leave this page. It shows in History when paid.
              </div>
              <div className="gc-trk__actions">
                <button type="button" onClick={() => void checkNow()} disabled={refreshing} className="gc-btn gc-hit">
                  {refreshing ? 'Checking…' : 'Check again'}
                </button>
                <button type="button" onClick={onDone} className="gc-btn gc-btn--white gc-hit">Back to Home</button>
              </div>
              {checkFailed ? (
                <div className="gc-sm" role="status" style={{ color: '#b00020' }}>We couldn't check just now. Please try again in a moment.</div>
              ) : checkedAt ? (
                <div className="gc-sm" role="status" style={{ opacity: 0.8 }}>Checked just now. Still waiting for your bank.</div>
              ) : null}
            </>
          )}
        </div>
      )}

      {/* FAILURE STATES */}
      {activeFailure === 'expired' && (
        <div className={failureCard} style={{ background: '#fff1bf' }}>
          <div className="gc-lab" style={{ display: 'flex', alignItems: 'center', gap: 6 }}><WarnIcon /> payment window expired</div>
          <p className="gc-sm" style={{ margin: '6px 0' }}>
            Time ran out before your payment arrived. Nothing was taken. Don't send to the old address.
          </p>
          {/^[0-9a-f-]{36}$/i.test(orderId) && <div className="gc-note" style={{ marginBottom: 10 }}>Order ID: <b>{orderId}</b></div>}
          <div className="flex flex-col gap-2">
            <button type="button" onClick={() => setSupportOpen(true)} className={failureBtns}>Contact support</button>
            <button type="button" onClick={onDone} className={failureBtnsAlt}>Back to Home</button>
          </div>
        </div>
      )}

      {activeFailure === 'refunded' && (
        <div className={failureCard} style={{ background: '#ffe1e1' }}>
          <div className="gc-lab" style={{ display: 'flex', alignItems: 'center', gap: 6 }}><UndoIcon /> order refunded</div>
          <p className="gc-sm" style={{ margin: '6px 0' }}>
            This order was refunded to your Celo wallet. Any deposited funds have been returned.
          </p>
          {/^[0-9a-f-]{36}$/i.test(orderId) && <div className="gc-note" style={{ marginBottom: 10 }}>Order ID: <b>{orderId}</b></div>}
          <div className="flex flex-col gap-2">
            <button type="button" onClick={() => setSupportOpen(true)} className={failureBtns}>Contact support</button>
            <button type="button" onClick={onDone} className={failureBtnsAlt}>Back to Home</button>
          </div>
        </div>
      )}

      {activeFailure === 'delayed' && (
        <div className={failureCard} style={{ background: '#fff1bf' }}>
          <div className="gc-lab" style={{ display: 'flex', alignItems: 'center', gap: 6 }}><ClockIcon /> Payment sent but naira not received after {delayedTimeoutMinutes} minutes</div>
          <p className="gc-sm" style={{ margin: '6px 0' }}>
            We have your payment. Your bank is slower than usual (up to 20 minutes). Still nothing? Tap Contact support.
          </p>
          {/^[0-9a-f-]{36}$/i.test(orderId) && <div className="gc-note" style={{ marginBottom: 10 }}>Order ID: <b>{orderId}</b></div>}
          <div className="flex flex-col gap-2">
            <button type="button" onClick={() => setSupportOpen(true)} className={failureBtns}>Contact support</button>
            <button type="button" onClick={() => void checkNow()} disabled={refreshing} className={failureBtnsAlt}>{refreshing ? 'Checking…' : 'Check again'}</button>
          </div>
        </div>
      )}

      {/* STEP CONTENT */}
      {!activeFailure && currentStep === 1 && (
        <div className="gc-card gc-trk__note" style={{ textAlign: 'center' }}>
          <b>Converted {amountGSwapped.toLocaleString()} G$ to dollars</b>
          <div className="gc-sm">Getting your bank payout ready…</div>
        </div>
      )}

      {!activeFailure && currentStep === 2 && (
        <div className="gc-card gc-trk__pay">
          {userSent && !paymentConfirmed && (
            <div className="gc-note" role="status" style={{ background: '#fff1bf' }}>
              <b>Checking for your payment…</b> Already sent it? Just wait a minute or two.
            </div>
          )}
          {onSendDeposit && (
            <div className="gc-trk__note">
              {signedInWithEmail() ? 'Tap Pay now and your naira is on its way to your bank.' : 'Confirm the payment in your wallet and your naira is on its way to your bank.'}
            </div>
          )}
          {onSendDeposit && (
            <>
              <button type="button" onClick={handleSendNow} disabled={sending || !addressReady} className={`gc-btn gc-hit ${sending || !addressReady ? 'gc-btn--dis' : ''}`}>
                {sending ? (signedInWithEmail() ? 'Sending your payment…' : 'Confirm in your wallet…') : addressReady ? 'Pay now' : 'Getting your payment ready…'}
              </button>
              {sending && !hasInjectedWallet() && getWalletLink() && (
                <button type="button" className="gc-btn gc-btn--white gc-hit" onClick={openWalletApp}>
                  Open {getWalletLink()?.name} to confirm
                </button>
              )}
              {sendError && (
                <div className="gc-note" role="alert" style={{ background: '#ffe1e1', overflowWrap: 'anywhere' }}>{sendError}</div>
              )}
              {orderClosed && onOrderClosed && (
                <button type="button" onClick={onOrderClosed} className="gc-btn gc-btn--white gc-hit">Start a fresh payout</button>
              )}
            </>
          )}
          {addressReady ? (
          <details open={!onSendDeposit} className="gc-fold" style={onSendDeposit ? { marginTop: 4, paddingTop: 10, borderTop: '1px solid #ebe8fe' } : undefined}>
            <summary className="gc-sm gc-hit" style={{ display: onSendDeposit ? 'block' : 'none', cursor: 'pointer', textDecoration: 'underline', textAlign: 'center', padding: '4px 0' }}>
              Having trouble? Pay manually instead
            </summary>
          <div className="gc-trk__manual">
            <div className="gc-row" style={{ marginBottom: 8 }}>
              <div className="gc-lab">Pay manually</div>
              <span className="gc-pill gc-pill--yellow">Expires in {formatCountdown(secondsRemaining)}</span>
            </div>
            <p className="gc-sm" style={{ margin: '0 0 10px' }}>
              Send exactly <b>{localOrder.amountToSend} USDT</b> to this address before{' '}
              <b>{formatTargetTime(localOrder.validUntil)}</b>:
            </p>

            <div className="gc-cost" style={{ marginBottom: 10 }}>
              <div className="gc-row">
                <span>Amount to send</span>
                <span><b>{localOrder.amountToSend} USDT</b></span>
              </div>
              <div className="gc-row"><span>Network</span><span>Celo</span></div>
              <div className="gc-row"><span>Sender fee</span><span>{localOrder.senderFee} USDT</span></div>
              <div className="gc-row"><span>Transaction fee</span><span>{localOrder.transactionFee} USDT</span></div>
              <div className="gc-row">
                <span>Expected naira</span>
                <span>
                  {orderNairaEstimate !== null
                    ? `₦${orderNairaEstimate.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                    : '—'}
                </span>
              </div>
            </div>

            <div className="gc-note" style={{ marginBottom: 10 }}>
              <div className="gc-lab" style={{ marginBottom: 4 }}>Deposit address</div>
              <div className="gc-row" style={{ alignItems: 'flex-start' }}>
                <span className="font-mono break-all select-all" style={{ fontSize: 12 }}>{localOrder.receiveAddress}</span>
                <button type="button" onClick={handleCopy} className="gc-pill gc-pill--white shrink-0">
                  {copied ? 'Copied!' : 'Copy'}
                </button>
              </div>
            </div>

            {localOrder.memo && (
              <div className="gc-note" style={{ marginBottom: 10 }}>
                <div className="gc-lab" style={{ marginBottom: 4 }}>Memo or reference</div>
                <span className="font-mono" style={{ fontSize: 12 }}>{localOrder.memo}</span>
              </div>
            )}

            <div className="gc-note" style={{ background: '#fff1bf' }}>
              <b>Please send the exact amount.</b> A smaller amount is refunded.
            </div>
          </div>

            {onSendDeposit && (
              <button type="button" onClick={handleUserSent} className="gc-btn gc-btn--white gc-hit" style={{ marginTop: 10 }}>
                I've paid manually →
              </button>
            )}
          </details>
          ) : (
            (loadFailed || !onSendDeposit) && (
              loadFailed ? (
                <div className="gc-note" role="alert" style={{ background: '#ffe1e1' }}>
                  <b>We couldn't load your payment.</b> Nothing was sent. Check your connection and try again.
                  <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                    <button type="button" className="gc-pill gc-pill--white gc-hit" onClick={() => { setLoadFailed(false); setLoadTry((n) => n + 1); }}>Try again</button>
                    {onOrderClosed && (
                      <button type="button" className="gc-pill gc-pill--white gc-hit" onClick={onOrderClosed}>Start fresh</button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="gc-note" role="status">
                  <b>Getting your payment ready…</b> This only takes a moment.
                </div>
              )
            )
          )}
          {!onSendDeposit && addressReady && (
            <button type="button" onClick={handleUserSent} className="gc-btn gc-hit">
              I've sent it →
            </button>
          )}
        </div>
      )}

      {!activeFailure && currentStep === 4 && (
        <div className="gc-card gc-trk__paid">
          <span className="gc-trk__ok" aria-hidden="true">
            <svg width="38" height="38" viewBox="0 0 24 24"><path fill="currentColor" d="M12 22C17.5228 22 22 17.5228 22 12C22 6.47715 17.5228 2 12 2C6.47715 2 2 6.47715 2 12C2 17.5228 6.47715 22 12 22ZM17.4571 9.45711L11 15.9142L6.79289 11.7071L8.20711 10.2929L11 13.0858L16.0429 8.04289L17.4571 9.45711Z" /></svg>
          </span>
          <span className="gc-trk__paidlab">{t?.nairaDelivered || 'Your naira has been sent to your bank'}</span>
          <span className="gc-trk__paidamt gc-big--success">{nairaText ?? '—'}</span>
          {(bankLine || when) && <span className="gc-trk__sub">{[bankLine, when ? `${when.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).replace(',', '')}, ${clock}` : ''].filter(Boolean).join(' · ')}</span>}
          <span className="gc-trk__tag gc-trk__tag--paid">Paid</span>
          <div className="gc-trk__acts">
            <button type="button" onClick={() => void handleShare()} className="gc-trk__act">
              <span className="gc-trk__acticon"><svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M13 14H11C7.54202 14 4.53953 15.9502 3.03239 18.8107C3.01093 18.5433 3 18.2729 3 18C3 12.4772 7.47715 8 13 8V2.5L23.5 11L13 19.5V14ZM11 12H15V15.3078L20.3214 11L15 6.69224V10H13C10.5795 10 8.41011 11.0749 6.94312 12.7735C8.20873 12.2714 9.58041 12 11 12Z" /></svg></span>
              <span role="status">{shared ? 'Receipt copied' : 'Share receipt'}</span>
            </button>
            <a href={explorerUrl} target="_blank" rel="noopener noreferrer" className="gc-trk__act">
              <span className="gc-trk__acticon"><svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 1L20.2169 2.82598C20.6745 2.92766 21 3.33347 21 3.80217V13.7889C21 15.795 19.9974 17.6684 18.3282 18.7812L12 23L5.6718 18.7812C4.00261 17.6684 3 15.795 3 13.7889V3.80217C3 3.33347 3.32553 2.92766 3.78307 2.82598L12 1ZM12 3.04879L5 4.60434V13.7889C5 15.1263 5.6684 16.3752 6.7812 17.1171L12 20.5963L17.2188 17.1171C18.3316 16.3752 19 15.1263 19 13.7889V4.60434L12 3.04879ZM16.4524 8.22183L17.8666 9.63604L11.5026 16L7.25999 11.7574L8.67421 10.3431L11.5019 13.1709L16.4524 8.22183Z" /></svg></span>
              See proof
            </a>
            <button type="button" onClick={() => setSupportOpen(true)} className="gc-trk__act">
              <span className="gc-trk__acticon"><svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7.29117 20.8242L2 22L3.17581 16.7088C2.42544 15.3056 2 13.7025 2 12C2 6.47715 6.47715 2 12 2C17.5228 2 22 6.47715 22 12C22 17.5228 17.5228 22 12 22C10.2975 22 8.6944 21.5746 7.29117 20.8242ZM7.58075 18.711L8.23428 19.0605C9.38248 19.6745 10.6655 20 12 20C16.4183 20 20 16.4183 20 12C20 7.58172 16.4183 4 12 4C7.58172 4 4 7.58172 4 12C4 13.3345 4.32549 14.6175 4.93949 15.7657L5.28896 16.4192L4.63416 19.3658L7.58075 18.711Z" /></svg></span>
              Get help
            </button>
          </div>
          <div className="gc-trk__end">
            <button type="button" onClick={onDone} className="gc-btn gc-hit">{t?.doneButton || 'Done'}</button>
            {onAgain && <button type="button" onClick={onAgain} className="gc-btn gc-btn--white gc-hit">Cash out again</button>}
          </div>
        </div>
      )}
      {onCancel && currentStep < 3 && (
        <button onClick={onCancel} className="gc-btn gc-btn--white gc-hit">
          Cancel and start new cash out
        </button>
      )}
      </div>

      <aside className="gc-trk__side">
        {/* DETAILS CARD */}
        <div className="gc-card gc-cost gc-trk__details">
          <div className="gc-trk__h">{currentStep === 4 ? 'Receipt' : 'Details'}</div>
          {currentStep === 4 ? (
            <>
              {amountGSwapped > 0 && (
                <>
                  <div className="gc-row"><span>You sent</span><span>{amountGSwapped.toLocaleString()} G$</span></div>
                  <div className="gc-row"><span>GoodDollar (10%)</span><span>{Math.floor(amountGSwapped * 0.1).toLocaleString('en-US')} G$</span></div>
                </>
              )}
              {GOODCASH_FEE_PERCENT > 0 && nairaEstimate !== null && (
                <div className="gc-row"><span>GoodCash fee ({GOODCASH_FEE_PERCENT}%)</span><span>₦{Math.max(1, Math.round((nairaEstimate * GOODCASH_FEE_PERCENT) / 100)).toLocaleString('en-US')}</span></div>
              )}
              <div className="gc-row"><span>Amount sent</span><span>{nairaText ?? '—'}</span></div>
              {bankLine && <div className="gc-row"><span>Paid to</span><span>{bankLine}</span></div>}
              {bankReference ? (
                <div className="gc-row"><span>Bank reference</span><span className="font-mono">{bankReference}</span></div>
              ) : /^[0-9a-f-]{36}$/i.test(orderId) ? (
                <div className="gc-row"><span>Order reference</span><span className="font-mono select-all" title={orderId}>{orderId.slice(0, 8)}…{orderId.slice(-4)}</span></div>
              ) : null}
            </>
          ) : (
            <>
              {when && <div className="gc-row"><span>Date</span><span>{when.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}, {clock}</span></div>}
              {amountGSwapped > 0 && <div className="gc-row"><span>You gave</span><span>{amountGSwapped.toLocaleString()} G$</span></div>}
              <div className="gc-row"><span>You receive</span><span>{nairaText ?? '—'}</span></div>
              {txHash && <div className="gc-row"><span>Transaction</span><a href={explorerUrl} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline' }}>View on explorer</a></div>}
              {currentStep < 3 && /^[0-9a-f-]{36}$/i.test(orderId) && (
                <div className="gc-row"><span>Order ID</span><span className="font-mono truncate select-all gc-trk__id" title={orderId}>{orderId}</span></div>
              )}
              {orderNairaEstimate === null && (
                <div className="gc-sm" style={{ marginTop: 8, color: '#5c5670' }}>Final amount is set when the payout completes</div>
              )}
            </>
          )}
        </div>
        {currentStep === 3 && !activeFailure && emailPrompt}
      </aside>

      {supportOpen && (
        <SupportModal
          onClose={() => setSupportOpen(false)}
          defaultTopic={activeFailure === 'delayed' ? 'not_arrived' : 'payment_failed'}
          context={{
            orderId,
            txHash,
            wallet: walletAddress && !/^0x0{40}$/.test(walletAddress) ? walletAddress : undefined,
            status: activeFailure ?? localOrder.status,
            amountG: amountGSwapped ? amountGSwapped.toLocaleString() : undefined,
            naira: nairaEstimate !== null ? `₦${Math.round(nairaEstimate).toLocaleString()}` : undefined,
          }}
        />
      )}
    </div>
  );
};

