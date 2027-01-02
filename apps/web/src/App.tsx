import { BLOCKSCOUT_URL } from './components/SafetyBanner';
import { isPaidOutStatus } from './lib/useOffRamp';
import { startPolling } from './lib/polling';
import { useAddGsWatcher, type AddGsPhase } from './lib/useAddGsWatcher';
import { gToWei, nairaFromUsdt, GOODCASH_FEE_PERCENT } from './lib/units';
import { Modal } from './components/Modal';
import { VerifyGate } from './components/VerifyGate';
import { useVerified } from './lib/verified';
import { VerifyReturn } from './components/VerifyReturn';
import { VoteModal } from './components/VoteModal';
import { SupportPrompt } from './components/SupportPrompt';
import { useVotePrompt } from './lib/votePrompt';
import { FirstBonusFlow, FirstBonusRow, useFirstBonus } from './components/FirstBonus';
import type { FirstBonus } from './lib/firstBonus';
import { takeVerifyReturn, type PendingVerify, type VerifyIntent } from './lib/goodid';
import { getWalletLink, openWalletApp } from './lib/walletLink';
import React, { useState, useEffect, useRef } from 'react';
import { Navbar } from './components/Navbar';
import { SendModal } from './components/SendModal';
import { OpeningWallet } from './components/OpeningWallet';
import { restoreInOrder, saveLastKind, RESTORE_TIMEOUT_MS } from './lib/walletRestore';
import { CopyButton } from './components/CopyButton';
import { ReadinessCard } from './components/ReadinessCard';
import { StatusStrip, pickNotice, type StatusNotice } from './components/StatusStrip';
import { HomeLinks } from './components/HomeLinks';
import { ClaimCard } from './components/ClaimCard';
import { BonusRow, FreeFeeModal, useBonus } from './components/CashOutWeek';
import { askCashOutFee, cashOutWeekLive } from './lib/cashOutWeek';
import { waitForFee } from './lib/vote';
import { endedSeen, InviteAcceptRow, InviteAcceptScreen, useFriendInvite } from './components/InviteAccept';
const AddGsModal = React.lazy(() => import('./components/AddGsModal'));
const ResendModal = React.lazy(() => import('./components/ResendModal'));
/** Naira -> G$ is parked (it needs the customer's BVN/NIN). Only builds that set VITE_ADDG_ENABLED=true show it. */
const ADDG_ENABLED = import.meta.env.VITE_ADDG_ENABLED === 'true';
import { CashOutCard } from './components/CashOutCard';
import { MobileCashOut } from './components/MobileCashOut';
import { MobileReviewView } from './components/MobileReviewView';
import { MobileProcessingView } from './components/MobileProcessingView';
import { MobileSuccessView } from './components/MobileSuccessView';
import { MobileHistoryView } from './components/MobileHistoryView';
import { MobileBottomNav } from './components/MobileBottomNav';
import { DesktopRail } from './components/DesktopRail';
import { RecentActivity } from './components/RecentActivity';
import { Icon } from './components/Icon';
import { safeStorage } from './lib/safeStorage';
import { loadSavedAddGs } from './lib/addGsSaved';
import { WelcomeScreen } from './components/WelcomeScreen';
import { ConfirmModal } from './components/ConfirmModal';
import { CashOutTracker } from './components/CashOutTracker';
import { HistoryCard, getHistoryNaira, type SwapHistoryItem, isCashOut } from './components/HistoryCard';
import { fetchResendInfo } from './lib/useOffRamp';
import type { BankDetailsState } from './lib/useBankDetails';
import type { Language } from './lib/i18n';
import { getTranslations } from './lib/i18n';
import { fetchPaycrestRate, MIN_NET_USDT_REQUIRED, ORDERS_API_BASE, getMinimumCashOutG, formatNaira, getCashoutRate } from './lib/rate';
import { getNetQuote, type QuoteResult } from './lib/quote';
import { LIVE_QUOTES, getLiveNetQuote, refreshLivePrice } from './lib/liveQuote';
import { useLivePrice } from './lib/livePrice';
import { decodeCashOutEvent, emitAnalyticsEvent } from './lib/analytics';
import { executeRouterSwap, IS_DEMO_MODE, fetchGBalance, friendlySwapError, friendlyConnectError, disconnectInjectedWallet, hasInjectedWallet, fetchSwapForRecovery, sendUsdtDeposit, DepositPendingError, SwapPendingError, fetchUsdtBalance, subscribeWalletEvents, ONE_TAP_ENABLED, activeProviderKind, computeOneTapMinOut, executeOneTapCashOut, isOneTapRouterPaused, chooseCashOutFlow, getNetworkFeeInfo, SwapUncertainError, type NetworkFeeInfo } from './lib/router';
import { recordSendOnServer, findOneTapPayment, findRecentCashOut, fetchWalletHistoryFull, createPaycrestOrder, createOneTapOrder, linkOneTapSwap, fetchOrderDetails, fetchOrderStatus, fetchUnfinishedSwaps, fetchWalletHistory, paycrestOrderAmount, type OffRampOrder, type OneTapOrder } from './lib/useOffRamp';
import { mergeServerHistory, isHiddenSwap } from './lib/historySync';
import { connectGoodWallet, disconnectWalletConnect, restoreWalletConnect, WALLETCONNECT_ENABLED } from './lib/walletConnect';
import { disconnectOkx, restoreOkx } from './lib/okxWallet';
import { MAGIC_ENABLED, finishMagicLogin, restoreMagic, disconnectMagic, magicEmail, type MagicLoginResult } from './lib/magicWallet';
import { PendingPayoutCard } from './components/PendingPayoutCard';
import { GetFasterCard, GetFasterModal, useCampaigns } from './components/GetFaster';
import { WrappedHomeCard, WrappedStory } from './components/Wrapped';
import { GoalCard, GoalModal } from './components/GoalCard';
import { MilestonesRow } from './components/Milestones';
import { readGoal, saveGoal, type Goal } from './lib/goal';
import { cashedOutThisYear, hideWrapped, wrappedHidden, wrappedOpen } from './lib/wrapped';
import { reportIssue } from './lib/diag';
import { Avatar, ProfileIntro, ProfileModal } from './components/Profile';
import { cachedProfile, cleanAskAmount, countVisit, fetchProfile, introSeen, markIntroSeen, type Profile } from './lib/profile';

export const PENDING_PAYOUT_KEY = 'goodcash_pending_payout';

export interface PendingPayoutRecord {
  txHash: string;
  usdtReceived: number;
  amountG?: number;
}

function readPendingPayout(): PendingPayoutRecord | null {
  const saved = safeStorage.getItem(PENDING_PAYOUT_KEY);
  if (!saved) return null;
  try {
    const parsed = JSON.parse(saved) as Partial<PendingPayoutRecord>;
    if (typeof parsed?.txHash === 'string' && typeof parsed?.usdtReceived === 'number') {
      return {
        txHash: parsed.txHash,
        usdtReceived: parsed.usdtReceived,
        ...(typeof parsed.amountG === 'number' ? { amountG: parsed.amountG } : {}),
      };
    }
  } catch {
    // Ignore malformed records.
  }
  return null;
}

function savePendingPayout(record: PendingPayoutRecord): void {
  safeStorage.setItem(PENDING_PAYOUT_KEY, JSON.stringify(record));
}

const DISMISSED_KEY = 'goodcash_dismissed_swaps';

function readDismissedSwaps(): Set<string> {
  try {
    const saved = JSON.parse(safeStorage.getItem(DISMISSED_KEY) ?? '[]') as unknown;
    return new Set(Array.isArray(saved) ? saved.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

function dismissSwap(txHash: string): void {
  try {
    const set = readDismissedSwaps();
    set.add(txHash.toLowerCase());
    safeStorage.setItem(DISMISSED_KEY, JSON.stringify([...set].slice(-50)));
  } catch {
    // optional convenience only
  }
}

function clearPendingPayout(): void {
  safeStorage.removeItem(PENDING_PAYOUT_KEY);
}

/** Saved history rows that are whole enough to show; anything damaged is left out. */
function readSavedHistory(saved: string): SwapHistoryItem[] {
  try {
    const rows = JSON.parse(saved) as unknown;
    if (!Array.isArray(rows)) return [];
    return rows
      .filter((h): h is SwapHistoryItem => !!h && typeof h === 'object' && typeof h.id === 'string' && Number.isFinite(h.timestamp))
      .map((h) => ({ ...h, txHash: typeof h.txHash === 'string' ? h.txHash : '', amountInG: Number(h.amountInG) || 0, amountOutUsdt: Number(h.amountOutUsdt) || 0 }));
  } catch {
    return [];
  }
}

const INITIAL_HISTORY: SwapHistoryItem[] = [
  {
    id: 'tx-mainnet-test',
    txHash: '0x1f73b2d4af5cd391f0eb1d319f262a1cad73a47ade16f03612eea89948b5e705',
    timestamp: Date.now() - 3600000,
    amountInG: 1000,
    amountOutUsdt: 0.114107,
    route: 'GoodDollar Reserve → Uniswap V3 (fee 100)',
    steps: {
      swapped: 'completed',
      sentToPartner: 'unknown',
      paidInNaira: 'unknown',
    },
  },
];

/** Read once when the page opens (not inside React, which may run setup twice): "Pay with G$" from a /@name link */
const PAY_LINK: { to: string; amount: string } | null = (() => {
  if (typeof window === 'undefined') return null;
  const q = new URLSearchParams(window.location.search);
  const name = (q.get('pay') ?? '').toLowerCase();
  if (!/^[a-z0-9]{3,20}$/.test(name)) return null;
  const amount = cleanAskAmount(q.get('amount'));
  q.delete('pay');
  q.delete('amount');
  const rest = q.toString();
  window.history.replaceState(window.history.state, '', window.location.pathname + (rest ? `?${rest}` : '') + window.location.hash);
  return { to: `@${name}`, amount: amount ? String(amount) : '' };
})();

export interface AppProps {
  isDemoMode?: boolean;
  walletAddress?: string | null;
}

/** Set when someone disconnects their wallet on this device (cleared when a wallet connects again) */
const SIGNED_OUT_KEY = 'goodcash_signed_out';

export function App({
  isDemoMode = IS_DEMO_MODE,
  walletAddress: initialWalletAddress = !import.meta.env.PROD ? '0xDeaDbeefdEAdbeefdEadbEEFdeadbeEFdEaDbeeF' : null,
}: AppProps = {}) {
  const [currentTab, setCurrentTab] = useState<'home' | 'cashout' | 'history' | 'offramp'>('home');
  const [language] = useState<Language>('en');
  const [walletAddress, setWalletAddress] = useState<string | null>(initialWalletAddress);
  /** The automatic reconnect after a reload has finished (found a wallet or not) */
  const [restoreDone, setRestoreDone] = useState(false);
  // A wallet saved here at start: Home waits for it with "Opening your wallet…" instead of showing Connect wallet
  const [lastWalletAtStart] = useState<string | null>(() => {
    try {
      return safeStorage.getItem(SIGNED_OUT_KEY) !== '1' ? safeStorage.getItem('goodcash_last_wallet') : null;
    } catch {
      return null;
    }
  });
  // When the placeholder appeared (null: not shown). It waits 0.3 s before showing, so a fast reopen never flickers,
  // and once shown it stays at least 0.4 s.
  const [openingShownAt, setOpeningShownAt] = useState<number | null>(null);
  const [swapError, setSwapError] = useState<string | null>(null);
  const [pendingSwapResult, setPendingSwapResult] = useState<{
    txHash: string;
    usdtReceived: number;
    amountG?: number;
  } | null>(() => readPendingPayout());

  // Local development only: lets a designer preview real states (big balance, CELO needed, not verified) with
  // window.__gcPreview({ bal: 173752, celo: true, verify: 'not_verified' }). Never set in the live build.
  const [devPreview, setDevPreview] = useState<{ bal?: number; celo?: boolean; verify?: string }>({});
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __gcPreview?: typeof setDevPreview }).__gcPreview = setDevPreview;
  }, []);
  const [realBalanceG, setBalanceG] = useState<number>(() => {
    if (import.meta.env.PROD) return 0;
    const cached = safeStorage.getItem('goodcash_balance_g');
    const parsed = cached !== null ? parseFloat(cached) : NaN;
    if (Number.isFinite(parsed) && (parsed > 0 || !isDemoMode)) return parsed;
    return isDemoMode ? 50000 : 0;
  });
  const balanceG = import.meta.env.DEV && devPreview.bal !== undefined ? devPreview.bal : realBalanceG;
  const [balanceUpdatedAt, setBalanceUpdatedAt] = useState<number>(() => {
    const cached = safeStorage.getItem('goodcash_balance_updated_at');
    return cached ? Number(cached) : Date.now();
  });
  const [activeCashOutAmount, setActiveCashOutAmount] = useState<string>('');
  const [savedBankDetails, setSavedBankDetails] = useState<BankDetailsState | null>(null);

  const [history, setHistory] = useState<SwapHistoryItem[]>(() => {
    const cached = safeStorage.getItem('goodcash_history');
    if (!cached) return import.meta.env.PROD ? [] : INITIAL_HISTORY;
    // Damaged records are skipped, never allowed to stop the app from opening (the server's history fills in again)
    const parsed = readSavedHistory(cached);
    // The sample row was a developer test swap; real users must never see it
    const visible = import.meta.env.PROD ? parsed.filter((h) => h.id !== 'tx-mainnet-test') : parsed;
    // Older versions saved a row for every payout order; keep one row per swap (the paid one if any)
    const bySwap = new Map<string, SwapHistoryItem>();
    for (const h of visible) {
      const key = (h.txHash || h.id).toLowerCase();
      const existing = bySwap.get(key);
      if (!existing) {
        bySwap.set(key, h);
        continue;
      }
      const keepNew = h.steps?.paidInNaira === 'completed' && existing.steps?.paidInNaira !== 'completed';
      const base = keepNew ? h : existing;
      bySwap.set(key, { ...base, amountInG: base.amountInG || existing.amountInG || h.amountInG, nairaAmount: base.nairaAmount ?? existing.nairaAmount ?? h.nairaAmount });
    }
    return [...bySwap.values()];
  });

  // A swap is one cash out, however many times its payout order is retried
  const upsertHistory = (item: SwapHistoryItem) => {
    setHistory((prev) => {
      const i = prev.findIndex((h) => h.txHash.toLowerCase() === item.txHash.toLowerCase());
      if (i === -1) return [item, ...prev];
      const old = prev[i];
      const merged: SwapHistoryItem = {
        ...old,
        ...item,
        id: old.id,
        timestamp: old.timestamp,
        amountInG: item.amountInG || old.amountInG,
        steps: old.steps?.paidInNaira === 'completed' ? old.steps : item.steps,
      };
      return prev.map((h, idx) => (idx === i ? merged : h));
    });
  };

  const [pendingQuote, setPendingQuote] = useState<{
    quote: QuoteResult;
    amountG: number;
    slippageBps: number;
    bankName?: string;
    accountNumber?: string;
    accountHolderName?: string;
    ngnPerUsdt?: number | null;
    bankCode?: string;
  } | null>(null);

  /** The naira actually paid: the partner's own order amount × its locked rate, else what this cash out converted at */
  const paidNaira = (): number | null => {
    const fromOrder = Number(trackerData?.initialOrder?.expectedNaira);
    if (Number.isFinite(fromOrder) && fromOrder > 0) return Math.round(fromOrder);
    return trackerData?.ngnPerUsdt ? nairaFromUsdt(trackerData.usdtReceived, trackerData.ngnPerUsdt) : null;
  };
  const [trackerData, setTrackerData] = useState<{
    txHash: string;
    usdtReceived: number;
    amountGSwapped: number;
    bankName?: string;
    accountNumber?: string;
    accountHolderName?: string;
    ngnPerUsdt?: number | null;
    orderId?: string;
    initialOrder?: OffRampOrder;
    depositSent?: boolean;
  } | null>(() => {
    {
      const saved = safeStorage.getItem('goodcash_active_tracker');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          // An unpaid order's payment window is short. Drop a stale one so the swap is offered again fresh.
          if (parsed && typeof parsed === 'object' && !parsed.depositSent && parsed.savedAt && Date.now() - parsed.savedAt > 25 * 60 * 1000) {
            return null;
          }
          if (parsed && typeof parsed === 'object') {
            if (typeof parsed.txHash !== 'string' || (!parsed.txHash && typeof parsed.orderId !== 'string')) return null;
            return {
              txHash: parsed.txHash || '',
              orderId: parsed.orderId,
              usdtReceived: Number(parsed.usdtReceived) || 0,
              amountGSwapped: Number(parsed.amountGSwapped) || 0,
              ngnPerUsdt: parsed.ngnPerUsdt || null,
              depositSent: Boolean(parsed.depositSent),
            };
          }
        } catch {}
      }
    }
    return null;
  });


  // Live NGN rate for Home / History so naira figures are not blank
  const [confirmStage, setConfirmStage] = useState<'swap' | 'order' | 'pay' | null>(null);
  // Which wallet confirmation is the customer being asked for right now (shown as plain words)
  const [walletStep, setWalletStep] = useState<{ kind: 'approve' | 'swap' | 'order' | 'pay'; n: number; total: number } | null>(null);
  const stepTotalRef = useRef(3);
  useEffect(() => {
    if (!confirmStage) setWalletStep(null);
  }, [confirmStage]);
  const phoneWallet = !hasInjectedWallet() ? getWalletLink() : null;
  const walletName = phoneWallet?.name ?? 'your wallet';
  const walletStepTitle = walletStep
    ? walletStep.kind === 'order'
      ? 'Setting up your payout'
      : activeProviderKind() === 'magic'
      ? walletStep.total === 1 ? 'Sending your cash out' : `Sending, step ${walletStep.n} of ${walletStep.total}`
      : walletStep.total === 1
      ? 'Confirm in your wallet'
      : `Step ${walletStep.n} of ${walletStep.total}`
    : null;
  const walletStepBody = walletStep
    ? walletStep.kind !== 'order' && activeProviderKind() === 'magic'
      ? 'This only takes a moment.'
      : walletStep.kind === 'approve'
      ? 'Allow GoodCash to use your G$ for this cash out.'
      : walletStep.kind === 'swap' && walletStep.total === 1
      ? 'Confirm once and your naira is on its way.'
      : walletStep.kind === 'swap'
      ? 'Confirm the cash out. Your G$ is converted to dollars in your wallet.'
      : walletStep.kind === 'order'
      ? 'Nothing to confirm yet. This only takes a moment.'
      : 'Send the payment. Then your naira is on its way.'
    : null;
  const [walletMessage, setWalletMessage] = useState<string | null>(null);
  const [okNotice, setOkNotice] = useState<string | null>(null);
  /** "Your naira has been sent" card, shown wherever the customer is when a payout lands */
  const [paidNotice, setPaidNotice] = useState<{ naira: number | null; key: string; bankName?: string; accountNumber?: string; accountHolderName?: string } | null>(null);
  useEffect(() => {
    if (!paidNotice) return;
    const t = setTimeout(() => setPaidNotice(null), 15000);
    return () => clearTimeout(t);
  }, [paidNotice]);
  const [previewUsdt, setPreviewUsdt] = useState<number | null>(null);
  const [preview, setPreview] = useState<{ g: number; naira: number | null }>({ g: 0, naira: null });
  const onPreviewAmount = React.useCallback((g: number, naira: number | null) => setPreview({ g, naira }), []);
  const [liveNgnRate, setLiveNgnRate] = useState<number | null>(null);
  // True while the payout partner has no naira price: cash out shows "paused" instead of a made-up amount
  const [ngnRateFailed, setNgnRateFailed] = useState(false);
  const [ngnRateTick, setNgnRateTick] = useState(0);
  useEffect(() => {
    let alive = true;
    fetchPaycrestRate()
      .then((r) => { if (alive) { setLiveNgnRate(r); setNgnRateFailed(false); } })
      .catch(() => {
        if (!alive) return;
        if (IS_DEMO_MODE) setLiveNgnRate(1452.6);
        else setNgnRateFailed(true);
      });
    return () => { alive = false; };
  }, [ngnRateTick]);
  useEffect(() => {
    if (!ngnRateFailed) return;
    const id = setInterval(() => setNgnRateTick((n) => n + 1), 60_000);
    return () => clearInterval(id);
  }, [ngnRateFailed]);

  // Debug view toggle for mobile testing
  const [mobileView, setMobileView] = useState<
    'home' | 'cashout' | 'history' | 'offramp' | 'review' | 'processing' | 'success' | 'finish'
  >('home');

  const t = getTranslations(language);

  // Mobile has no tracker screen: watch the order and move to Success when it settles
  useEffect(() => {
    const orderId = trackerData?.orderId;
    if (mobileView !== 'processing' || !orderId) return;
    let alive = true;
    const finish = () => {
      if (!alive) return;
      const naira = paidNaira();
      setHistory((prev) =>
        prev.map((h) =>
          h.kind !== 'onramp' && h.orderId === orderId
            ? {
                ...h,
                ...(naira !== null ? { nairaAmount: naira } : {}),
                steps: { swapped: 'completed', sentToPartner: 'completed', paidInNaira: 'completed' },
              }
            : h
        )
      );
      setMobileView('success');
    };
    const check = async () => {
      if (isPaidOutStatus(trackerData?.initialOrder?.status)) return finish();
      try {
        const order = await fetchOrderStatus(orderId);
        if (isPaidOutStatus(order.status)) finish();
      } catch {
        // Demo mode has no payout API: treat the mock order as settled after a short wait
        if (isDemoMode) finish();
      }
    };
    const first = setTimeout(check, 2500);
    const stopPolling = startPolling(check, { base: 6000, immediate: false });
    return () => {
      alive = false;
      clearTimeout(first);
      stopPolling();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mobileView, trackerData?.orderId]);

  // Auto-navigate to cashout tab if there's a pending payout on mount
  // Only on first load: jump straight to the unfinished payout. Never again after that,
  // or the Home tab would bounce the user back to Cash out and trap them there.
  useEffect(() => {
    if (pendingSwapResult) setCurrentTab('cashout');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    {
      if (trackerData && (trackerData.orderId || trackerData.txHash)) {
        safeStorage.setItem(
          'goodcash_active_tracker',
          JSON.stringify({
            orderId: trackerData.orderId,
            txHash: trackerData.txHash,
            usdtReceived: trackerData.usdtReceived,
            amountGSwapped: trackerData.amountGSwapped,
            ngnPerUsdt: trackerData.ngnPerUsdt ?? null,
            depositSent: trackerData.depositSent ?? false,
            savedAt: (() => {
              try {
                const prev = JSON.parse(safeStorage.getItem('goodcash_active_tracker') ?? '{}') as { orderId?: string; savedAt?: number };
                return prev.orderId === trackerData.orderId && prev.savedAt ? prev.savedAt : Date.now();
              } catch {
                return Date.now();
              }
            })(),
          })
        );
      } else {
        safeStorage.removeItem('goodcash_active_tracker');
      }
    }
  }, [trackerData]);

  useEffect(() => {
    {
      safeStorage.setItem('goodcash_balance_g', balanceG.toString());
      safeStorage.setItem('goodcash_balance_updated_at', String(Date.now()));
      setBalanceUpdatedAt(Date.now());
    }
  }, [balanceG]);

  useEffect(() => {
    {
      safeStorage.setItem('goodcash_history', JSON.stringify(history));
    }
  }, [history]);

  // Pick up where the customer left off after a reload (a wallet they connected, or their Magic email wallet)
  useEffect(() => {
    if (isDemoMode || initialWalletAddress) return;
    // Nobody has connected a wallet on this device (or they signed out): nothing to pick up, so don't download the
    // wallet libraries and the email-login service at start. On a slow phone that was about 900 KB before Welcome settled.
    let hadWallet = false;
    try {
      hadWallet = !!safeStorage.getItem('goodcash_last_wallet') && safeStorage.getItem(SIGNED_OUT_KEY) !== '1';
    } catch {
      hadWallet = false;
    }
    if (!hadWallet) {
      setRestoreDone(true);
      return;
    }
    let alive = true;
    // The wallet kind used last time is tried first; after RESTORE_TIMEOUT_MS the app stops waiting and shows Welcome
    // (a wallet that still opens after that is let in).
    const timer = window.setTimeout(() => {
      if (!alive) return;
      setWalletMessage("We couldn't open your wallet. Sign in again.");
      setRestoreDone(true);
    }, RESTORE_TIMEOUT_MS);
    restoreInOrder(() => setWalletAddress(null))
      .then((acct) => {
        if (alive && acct) {
          setWalletMessage(null);
          setWalletAddress(acct);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        window.clearTimeout(timer);
        if (alive) setRestoreDone(true);
      });
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // "Opening your wallet…": appears after 0.3 s of waiting, then stays at least 0.4 s
  const restoringSaved = !isDemoMode && !walletAddress && !restoreDone && !!lastWalletAtStart;
  useEffect(() => {
    if (restoringSaved) {
      if (openingShownAt !== null) return;
      const t = window.setTimeout(() => setOpeningShownAt(Date.now()), 300);
      return () => window.clearTimeout(t);
    }
    if (openingShownAt === null) return;
    const t = window.setTimeout(() => setOpeningShownAt(null), Math.max(0, openingShownAt + 400 - Date.now()));
    return () => window.clearTimeout(t);
  }, [restoringSaved, openingShownAt]);

  // Wallet connection is Magic's Wallet Kit panel (loaded on demand). It reports back through onMagicConnected.
  // Whether the one-tap router is paused right now (decides what the review screen promises)
  const [oneTapPaused, setOneTapPaused] = useState(false);
  useEffect(() => {
    if (!ONE_TAP_ENABLED || isDemoMode || !pendingQuote) return;
    let alive = true;
    isOneTapRouterPaused().then((p) => alive && setOneTapPaused(p)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [pendingQuote, isDemoMode]);

  const [magicOpen, setMagicOpen] = useState(false);
  const [magicStart, setMagicStart] = useState<'magic' | 'wallet' | undefined>(undefined);
  const MagicConnect = React.useMemo(() => React.lazy(() => import('./components/MagicConnect')), []);

  const handleConnectWallet = async (start?: 'magic' | 'wallet') => {
    setMagicStart(start);
    if (isDemoMode) {
      setWalletAddress('0xDeaDbeefdEAdbeefdEadbEEFdeadbeEFdEaDbeeF');
      setWalletMessage(null);
      return;
    }
    if (!MAGIC_ENABLED) {
      setWalletMessage('Wallet connection is not set up in this build yet.');
      return;
    }
    setWalletMessage(null);
    setMagicOpen(true);
  };

  // Welcome's "Use GoodWallet": no pop-up first, so GoodWallet's tab can open inside the tap
  const handleGoodWallet = async () => {
    setWalletMessage(null);
    try {
      const address = await connectGoodWallet();
      setWalletAddress(address);
      setWalletMessage(null);
      emitAnalyticsEvent('wallet_connected', { wallet: address, wallet_type: 'other', referral_tag: 'direct' });
    } catch (e) {
      setWalletMessage(friendlyConnectError(e));
    }
  };

  const onMagicConnected = async (result: MagicLoginResult) => {
    setMagicOpen(false);
    try {
      reportIssue('magic_login_ok', new Error(`method=${result.method}`));
      const address = await finishMagicLogin(result);
      setWalletAddress(address);
      setWalletMessage(null);
      emitAnalyticsEvent('wallet_connected', {
        wallet: address,
        wallet_type: result.method === 'wallet' ? 'other' : 'other',
        referral_tag: 'direct',
      });
    } catch (err) {
      onMagicError(err, 'after-login');
    }
  };

  const onMagicError = (err: unknown, stage: 'panel' | 'after-login' = 'panel') => {
    setMagicOpen(false);
    setWalletMessage(friendlyConnectError(err));
    const code = (err as { code?: unknown } | null)?.code;
    // The customer simply closing or cancelling is not worth a report
    if (code !== 4001) {
      const e = err as { name?: string; message?: string; rawMessage?: string; data?: unknown; stack?: string } | null;
      const where = String(e?.stack ?? '').split('\n').slice(1, 3).map((l) => l.trim().replace(/https?:\/\/[^/]+/, '')).join(' < ');
      reportIssue(
        'wallet_connect_failed',
        new Error(`kind=magic stage=${stage} code=${String(code ?? '-')} name=${e?.name ?? '-'} ${e?.message ?? ''} raw=${e?.rawMessage ?? '-'} data=${JSON.stringify(e?.data ?? null)?.slice(0, 80)} at=${where}`)
      );
    }
  };

  useEffect(() => {
    if (!okNotice) return;
    const t = setTimeout(() => setOkNotice(null), 12000);
    return () => clearTimeout(t);
  }, [okNotice]);

  useEffect(() => {
    if (!walletMessage) return;
    const t = setTimeout(() => setWalletMessage(null), 8000);
    return () => clearTimeout(t);
  }, [walletMessage]);

  // No wallet, no balance (production)
  useEffect(() => {
    if (!isDemoMode && !walletAddress) setBalanceG(0);
  }, [isDemoMode, walletAddress]);

  /** The wallet whose real balance has been read from Celo. Until then the balance is a placeholder (0), so nothing
   *  that depends on "below / above the minimum" may show: the Get G$ faster card flashed and vanished on 8 Dec. */
  const [balanceReadFor, setBalanceReadFor] = useState<string | null>(null);
  // Real G$ balance from Celo (production only; demo keeps its mock balance)
  useEffect(() => {
    if (isDemoMode || !walletAddress) return;
    let alive = true;
    const load = () =>
      fetchGBalance(walletAddress)
        .then((b) => { if (alive) { setBalanceG(Math.floor(b * 100) / 100); setBalanceReadFor(walletAddress.toLowerCase()); } })
        .catch(() => {});
    load();
    const iv = setInterval(load, 30000);
    return () => { alive = false; clearInterval(iv); };
  }, [isDemoMode, walletAddress]);

  // Today's G$ and naira prices, read for their own balance and again every minute while the app is open, so Home
  // always shows the same naira as Cash out and Review
  const livePrice = useLivePrice();
  useEffect(() => {
    if (!LIVE_QUOTES) return;
    void refreshLivePrice(balanceG);
    const iv = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void refreshLivePrice(balanceG);
      setNgnRateTick((n) => n + 1);
    }, 60_000);
    return () => clearInterval(iv);
  }, [balanceG]);

  // The network fee is paid in CELO. Check it while a cash out is being reviewed, so the customer is told
  // before they press Confirm, not by a failed swap.
  const [networkFee, setNetworkFee] = useState<NetworkFeeInfo | null>(null);
  /** Cash Out Week: the "We pay your network fee" pop-up, and a tick that re-reads the fee and the bonus row */
  const [freeFeeOpen, setFreeFeeOpen] = useState<false | 'home' | 'review'>(false);
  const [feeTick, setFeeTick] = useState(0);
  /** GoodCash has paid this person's network fee (this visit): Review shows the fee as Free */
  const [feeCovered, setFeeCovered] = useState(false);
  /** Bumped by "See breakdown" on the balance card to open "What it costs" */
  const [costsTick, setCostsTick] = useState(0);
  /** Bumped by the help button on the phone Home to open the "More" sheet */
  const [moreTick, setMoreTick] = useState(0);
  /** The free G$ card is actually on screen, so the phone's Claim button has somewhere to go */
  const [claimShown, setClaimShown] = useState(false);
  /** Set once the Support GoodCash pop-up is ready; the claim card calls it after a claim */
  const afterClaimRef = useRef<(() => void) | null>(null);
  /** Get G$ faster: partner campaigns, shown only while the balance is below the cash out minimum */
  const campaigns = useCampaigns(!!walletAddress && !isDemoMode);
  const [fasterOpen, setFasterOpen] = useState(false);
  /** Phone Home "Claim" button: bring the free G$ card into view and put focus on its button */
  const goToClaim = () => {
    const card = document.querySelector<HTMLElement>('.gc--mobile-shell [data-testid="claim-card"]');
    if (!card) return;
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
  };
  const celoShort = import.meta.env.DEV && devPreview.celo ? { needCelo: 0.2, haveCelo: 0, celoUsd: 0.13 } : networkFee && !networkFee.enough ? { needCelo: networkFee.needCelo, haveCelo: networkFee.haveCelo, celoUsd: networkFee.celoUsd } : null;
  const freeFeeOn = !!walletAddress && !isDemoMode && cashOutWeekLive();
  const bonusState = useBonus(walletAddress && !isDemoMode ? walletAddress : null, feeTick);
  const [firstBonusTick, setFirstBonusTick] = useState(0);
  /** The bonus as it was when they opened it, so a refresh never swaps the pop-up under them */
  const [firstBonusOpen, setFirstBonusOpen] = useState<FirstBonus | null>(null);
  const firstBonus = useFirstBonus(walletAddress && !isDemoMode ? walletAddress : null, firstBonusTick);
  const cashOutReady = getCashoutRate(balanceG, 123.48, liveNgnRate).minimumReached;
  // Only once the real balance and the G$ price are both known: a placeholder balance of 0 must not count as "below"
  const standingKnown = !!walletAddress && !isDemoMode && balanceReadFor === walletAddress.toLowerCase() && (!!livePrice || !LIVE_QUOTES) && getMinimumCashOutG() > 0;
  // Founder, 8 Dec 2026: partner campaigns show for everyone with a wallet, whatever the balance
  const showFaster = !!walletAddress && !isDemoMode && campaigns.length > 0;


  const reviewing = !!pendingQuote || mobileView === 'review';
  useEffect(() => {
    if (isDemoMode || !walletAddress) {
      setNetworkFee(null);
      return;
    }
    let alive = true;
    const picked = chooseCashOutFlow(ONE_TAP_ENABLED, oneTapPaused);
    const flow = picked === 'paused' ? 'one-tap' : picked;
    const load = () => void getNetworkFeeInfo(walletAddress, flow).then((info) => alive && setNetworkFee(info));
    load();
    const iv = reviewing ? setInterval(load, 20000) : undefined;
    return () => {
      alive = false;
      if (iv) clearInterval(iv);
    };
  }, [isDemoMode, walletAddress, oneTapPaused, reviewing, feeTick]);
  const [addOpen, setAddOpen] = useState(false);
  const realVerified = useVerified(walletAddress && !isDemoMode ? walletAddress : null);
  const verified = import.meta.env.DEV && devPreview.verify ? ({ ...realVerified, status: devPreview.verify } as typeof realVerified) : realVerified;
  const [verifyGateOpen, setVerifyGateOpen] = useState(false);
  /** A friend's invite waiting to be accepted. Accepting comes before verifying or claiming, or the claim may not count for it */
  const friendInvite = useFriendInvite(walletAddress && !isDemoMode ? walletAddress : null);
  const [inviteAsk, setInviteAsk] = useState<{ from: NonNullable<typeof friendInvite>; intent: VerifyIntent; then?: () => void } | null>(null);
  const [inviteShownFor, setInviteShownFor] = useState<string | null>(null);
  const inviteGated = useRef<string | null>(null);
  useEffect(() => setInviteAsk(null), [walletAddress]);
  /** True when the invite is shown first. Once per visit, and closing it carries on with `then`, so it never blocks anyone */
  const inviteFirst = (then: () => void, intent: VerifyIntent) => {
    if (!friendInvite?.open || history.length > 0 || inviteGated.current === walletAddress) return false;
    inviteGated.current = walletAddress;
    setInviteAsk({ from: friendInvite, intent, then });
    return true;
  };
  /** Only GoodDollar-verified people can add G$ with naira or cash out. True when we stopped them and showed why. */
  const verifiedStatus = useRef(verified.status);
  verifiedStatus.current = verified.status;
  const afterVerify = useRef<(() => void) | null>(null);
  /**
   * Verifying is a step inside adding G$ and cashing out, shown only to someone who still needs it (a verified
   * person never sees it). `then` is what they were doing: it runs by itself once they are verified.
   */
  const [verifyIntent, setVerifyIntent] = useState<VerifyIntent>('cashout');
  const needsVerifying = (then: () => void, intent: VerifyIntent) => {
    if (!walletAddress || isDemoMode || verifiedStatus.current !== 'not_verified') return false;
    const openGate = () => {
      afterVerify.current = then;
      setVerifyIntent(intent);
      setVerifyGateOpen(true);
    };
    if (!inviteFirst(openGate, intent)) openGate();
    return true;
  };
  /** The daily free G$ card on Home (real wallets only). Claiming refreshes the balance at once. */
  const inviteCard = friendInvite?.open && history.length === 0 ? <InviteAcceptRow from={friendInvite.from} onOpen={() => setInviteAsk({ from: friendInvite, intent: 'claim' })} /> : null;
  const claimCard = walletAddress && !isDemoMode ? (
    <ClaimCard
      wallet={walletAddress}
      verified={verified.status}
      onVerify={() => {
        const openGate = () => {
          afterVerify.current = null;
          setVerifyIntent('claim');
          setVerifyGateOpen(true);
        };
        if (!inviteFirst(openGate, 'claim')) openGate();
      }}
      onBeforeClaim={(go) => inviteFirst(go, 'claim')}
      onClaimed={() => {
        // Read the balance now, and again shortly after in case the first read came before the claim reached the node
        const refresh = () => void fetchGBalance(walletAddress).then((b) => setBalanceG(Math.floor(b * 100) / 100)).catch(() => undefined);
        refresh();
        setTimeout(refresh, 4000);
        // Right after a claim, someone who has not voted for GoodCash yet may be asked to support it
        afterClaimRef.current?.();
        setProfileMoment(true);
        // The claim is counted once the server has seen it on the chain, which can take a minute. Keep looking for 2, so
        // the bonus row moves by itself and nobody has to reload
        [3, 8, 15, 25, 40, 55, 70, 90, 120].map((sec) => sec * 1000).forEach((ms) => setTimeout(() => setFirstBonusTick((n) => n + 1), ms));
      }}
      onAddCelo={ADDG_ENABLED ? () => handleAddClick('celo') : undefined}
      onShownChange={setClaimShown}
    />
  ) : null;
  /** The Claim button on screen now (phone and laptop each have one), when there is something to claim */
  const claimButton = () => [...document.querySelectorAll<HTMLButtonElement>('[data-testid="claim-card"] button.gc-free__btn')].find((b) => b.offsetParent !== null && !b.disabled);
  const continueAfterVerify = () => {
    setVerifyGateOpen(false);
    const go = afterVerify.current;
    afterVerify.current = null;
    go?.();
  };
  // Back from GoodDollar's face check: check until verified, offer the optional vote, then carry on
  const [verifyReturn, setVerifyReturn] = useState<PendingVerify | null>(null);
  const [appVoteOpen, setAppVoteOpen] = useState(false);
  const afterVote = useRef<VerifyIntent | null>(null);
  const returnChecked = useRef(false);
  useEffect(() => {
    if (!walletAddress || isDemoMode || returnChecked.current) return;
    returnChecked.current = true;
    const back = takeVerifyReturn(walletAddress);
    if (back) setVerifyReturn(back);
  }, [walletAddress, isDemoMode]);
  /** Take a newly verified customer to what they were doing before they left for GoodDollar. */
  const continueIntent = (intent: VerifyIntent) => {
    if (intent === 'vote') return setAppVoteOpen(true);
    if (intent === 'claim') {
      setCurrentTab('home');
      setMobileView('home');
      return;
    }
    if (intent === 'cashout') {
      setCurrentTab('cashout');
      setMobileView('cashout');
      return;
    }
    setAddAsset(intent === 'add-celo' ? 'celo' : 'g');
    setAddOpen(true);
  };
  useEffect(() => {
    if (verifyGateOpen && verified.status === 'verified') continueAfterVerify();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verifyGateOpen, verified.status]);
  const [addAsset, setAddAsset] = useState<'g' | 'celo'>('g');
  const handleAddClick = (asset: 'g' | 'celo' = 'g') => {
    if (isDemoMode) {
      setWalletMessage('Adding G$ works with a real wallet. Connect your wallet to try it.');
      return;
    }
    if (!walletAddress) {
      handleConnectWallet();
      return;
    }
    // An order already paid for or in progress is always let through to finish
    if (!loadSavedAddGs(walletAddress) && needsVerifying(() => handleAddClick(asset), asset === 'celo' ? 'add-celo' : 'add-g')) return;
    setAddAsset(asset);
    setAddOpen(true);
  };
  // Add G$: follow this device's open order even when the pop-up is closed, and tell the customer when to act
  const refreshGBalance = () => {
    if (!walletAddress) return;
    void fetchGBalance(walletAddress).then((b) => setBalanceG(Math.floor(b * 100) / 100)).catch(() => undefined);
  };
  // A naira order belongs in History the moment it starts, even before the next server sync.
  const recordOnrampOrder = (o: { orderId: string; naira: number; asset: 'g' | 'celo'; expectedOut?: number; expectedUsd?: number }) => {
    setHistory((prev) =>
      mergeServerHistory(prev, [], [
        {
          orderId: o.orderId,
          naira: o.naira,
          asset: o.asset,
          at: Math.floor(Date.now() / 1000),
          stage: 'waiting',
          out: o.expectedOut,
          usd: o.expectedUsd,
        },
      ])
    );
  };
  const markOnrampArrived = (orderId?: string) => {
    if (!orderId) return;
    setHistory((prev) =>
      prev.map((h) =>
        h.kind === 'onramp' && h.orderId === orderId
          ? { ...h, arrived: true, onrampStage: 'done' as const }
          : h
      )
    );
  };
  const addPhase = useAddGsWatcher({
    wallet: ADDG_ENABLED && !isDemoMode ? walletAddress : null,
    popupOpen: addOpen,
    onArrived: () => {
      setOkNotice('Your G$ is in your wallet.');
      setProfileMoment(true);
      refreshGBalance();
    },
  });

  const [walletSheetOpen, setWalletSheetOpen] = useState(false);
  // Send G$ to another wallet: only email wallets, which have no wallet app of their own to send from
  const [sendOpen, setSendOpen] = useState(false);
  const [sendTab, setSendTab] = useState<'send' | 'ask'>('send');
  // Came from a goodcash.xyz/@name link's "Pay with G$": open Send filled in once a wallet is connected
  const [payLink, setPayLink] = useState<{ to: string; amount: string } | null>(PAY_LINK);
  // Profiles (board "Your avatar and @name", 21 Dec 2026): given automatically, shown in the wallet button
  const [profile, setProfile] = useState<Profile | null>(null);
  useEffect(() => {
    if (payLink && walletAddress && !isDemoMode) setSendOpen(true);
  }, [payLink, walletAddress, isDemoMode]);
  const [profileOpen, setProfileOpen] = useState(false);
  // Your 2026 with GoodCash: on Home from 27 Dec to 7 Jan (board Wrapped v3)
  const [wrappedStory, setWrappedStory] = useState(false);
  const [wrappedGone, setWrappedGone] = useState(false);
  // Save for something: one goal, kept on this device (board Six ideas)
  const [goal, setGoal] = useState<Goal | null>(null);
  const [goalOpen, setGoalOpen] = useState(false);
  useEffect(() => setGoal(walletAddress ? readGoal(walletAddress) : null), [walletAddress]);
  const [introOpen, setIntroOpen] = useState(false);
  /** A claim or a top-up just finished: a good moment for "This is you" */
  const [profileMoment, setProfileMoment] = useState(false);
  const visitsRef = useRef(0);
  useEffect(() => {
    setProfile(null);
    setIntroOpen(false);
    setProfileMoment(false);
    if (!walletAddress || isDemoMode) return;
    setProfile(cachedProfile(walletAddress));
    visitsRef.current = countVisit(walletAddress);
    let live = true;
    void fetchProfile(walletAddress).then((p) => live && p && setProfile(p));
    return () => {
      live = false;
    };
  }, [walletAddress, isDemoMode]);
  // Email wallets: the email they signed in with, so a cash out emails them without typing it
  const [signInEmail, setSignInEmail] = useState<string | null>(null);
  useEffect(() => {
    setSignInEmail(null);
    if (!walletAddress || activeProviderKind() !== 'magic') return;
    let live = true;
    void magicEmail().then((e) => live && setSignInEmail(e));
    return () => {
      live = false;
    };
  }, [walletAddress]);
  const handleDisconnectWallet = () => {
    // Sign out of Magic (closes a Magic email wallet or a connected wallet); a browser wallet is also asked to forget this site
    void disconnectMagic();
    void disconnectWalletConnect();
    disconnectOkx();
    if (hasInjectedWallet()) void disconnectInjectedWallet();
    setWalletAddress(null);
    setWalletMessage(null);
    setWalletSheetOpen(false);
    if (!isDemoMode) setBalanceG(0);
    // Signed out on purpose: next time this device shows the Welcome screen, not Home with the old wallet's history
    try {
      safeStorage.setItem(SIGNED_OUT_KEY, '1');
    } catch {
      /* storage can be refused; the Welcome still shows for this visit */
    }
  };

  const balanceIsStale = Date.now() - balanceUpdatedAt > 1000 * 60 * 10;

  useEffect(() => {
    if (!walletAddress) return;

    const balanceBucket = balanceG >= 5000 ? '5k+' : balanceG >= 1000 ? '1k-5k' : balanceG >= 100 ? '100-1k' : 'under-100';
    emitAnalyticsEvent('balance_viewed', { balance_bucket: balanceBucket });

    if (currentTab === 'home') {
      emitAnalyticsEvent('readiness_viewed', {
        balance_bucket: balanceBucket,
        days_to_minimum_bucket: '36d',
        state: 'ready',
      });
    }
  }, [balanceG, currentTab, walletAddress]);

  const handleInitiateCashOut = (
    quote: QuoteResult,
    amountG: number,
    slippageBps: number,
    bankName?: string,
    accountNumber?: string,
    accountHolderName?: string,
    ngnPerUsdt?: number | null,
    bankCode?: string
  ) => {
    if (needsVerifying(() => handleInitiateCashOut(quote, amountG, slippageBps, bankName, accountNumber, accountHolderName, ngnPerUsdt, bankCode), 'cashout')) return;
    setPendingQuote({ quote, amountG, slippageBps, bankName, accountNumber, accountHolderName, ngnPerUsdt, bankCode });
    emitAnalyticsEvent('quote_shown', {
      amount: amountG,
      route: quote.route,
      price_impact: Number(quote.priceImpactBps),
      exit_contribution: 10,
      swap_fee: 0,
      ...(Number.isFinite(ngnPerUsdt) ? { estimated_naira: (Number(quote.usdtOut) / 1e6) * (ngnPerUsdt as number) } : {}),
    });
  };

  const handleRefreshQuote = async () => {
    if (!pendingQuote) return;
    const amountWei = gToWei(pendingQuote.amountG);
    try {
      const quote = LIVE_QUOTES ? await getLiveNetQuote(amountWei) : getNetQuote({ amountIn: amountWei });
      setPendingQuote((prev) => (prev ? { ...prev, quote } : prev));
    } catch {
      setSwapError("We couldn't get a live price right now. Please try again.");
    }
  };

  // One-tap cash out: ONE wallet confirmation swaps the G$ and pays the payout partner exactly what the order asks.
  // The order is created first, sized to the swap's guaranteed minimum. Any leftover dollars go back to the customer.
  const handleConfirmOneTap = async () => {
    if (!pendingQuote || !walletAddress) return;
    const wallet = walletAddress;
    const { amountG } = pendingQuote;
    let quote = pendingQuote.quote;

    setSwapError(null);
    setConfirmStage('order');
    setWalletStep({ kind: 'order', n: 0, total: 1 });
    emitAnalyticsEvent('swap_submitted', { amount: amountG, slippage_setting: 0.5, route: quote.route });

    let order: OneTapOrder | null = null;
    try {
      // Re-read live prices right before asking for the order, so the guaranteed minimum reflects the market now
      if (LIVE_QUOTES) {
        quote = await getLiveNetQuote(gToWei(amountG));
        if (Number(quote.usdtOut) / 1e6 < MIN_NET_USDT_REQUIRED) {
          throw new Error(`Minimum cash out is ${getMinimumCashOutG().toLocaleString()} G$.`);
        }
      }
      if (await isOneTapRouterPaused()) {
        throw new Error('Cash out is paused. Nothing was sent. Try again later.');
      }
      const minOut = computeOneTapMinOut(quote);
      order = await createOneTapOrder({
        minUsdt: `${minOut / 1_000_000n}.${(minOut % 1_000_000n).toString().padStart(6, '0')}`,
        amountG: String(Math.floor(amountG * 1e6) / 1e6),
        refundAddress: wallet,
        recipient: {
          institution: pendingQuote.bankCode || pendingQuote.bankName || '',
          accountIdentifier: pendingQuote.accountNumber || '',
          accountName: pendingQuote.accountHolderName || '',
          memo: 'GoodCash payout',
        },
      });

      setConfirmStage('swap');
      const placed = order;
      let result: { txHash: string; usdtOut: number; usdtPaid: number } | null = null;
      let unconfirmedHash: string | null = null;
      try {
        result = await executeOneTapCashOut({
          amountG,
          quote,
          minOut,
          walletAddress: wallet,
          order: placed,
          onStep: (info) => setWalletStep(info),
        });
      } catch (e) {
        // Sent to the network but not confirmed yet: it may still go through, so show progress rather than an error
        if (e instanceof SwapPendingError) unconfirmedHash = e.hash;
        else if (e instanceof SwapUncertainError) {
          // The wallet's reply was lost (a phone wallet's request can time out while the customer approves). The
          // transaction may have gone through, so look for it before telling the customer anything.
          reportIssue('swap_uncertain', e.cause, { orderId: placed.orderId });
          const found = await findOneTapPayment(placed.orderId, wallet);
          if (found) unconfirmedHash = found;
          else throw e;
        } else throw e;
      }

      const txHash = result?.txHash ?? unconfirmedHash ?? '';
      const naira = placed.expectedNaira && Number(placed.expectedNaira) > 0 ? Number(placed.expectedNaira) : undefined;
      setBalanceG((prev) => Math.max(0, prev - amountG));
      upsertHistory({
        id: `tx-${Date.now()}`,
        txHash,
        timestamp: Date.now(),
        amountInG: amountG,
        amountOutUsdt: result?.usdtOut ?? Number(quote.usdtOut) / 1e6,
        route: 'GoodCash one-tap',
        orderId: placed.orderId,
        nairaAmount: naira,
        steps: { swapped: result ? 'completed' : 'pending', sentToPartner: result ? 'completed' : 'pending', paidInNaira: 'pending' },
      });
      // The payment to the partner happened inside the same transaction, so nothing is left to pay by hand
      setTrackerData({
        txHash,
        usdtReceived: result?.usdtPaid ?? Number(placed.payAmountAtomic) / 1e6,
        amountGSwapped: amountG,
        bankName: pendingQuote.bankName || '',
        accountNumber: pendingQuote.accountNumber || '',
        accountHolderName: pendingQuote.accountHolderName || '',
        ngnPerUsdt: pendingQuote.ngnPerUsdt ?? null,
        orderId: placed.orderId,
        initialOrder: placed,
        depositSent: true,
      });
      if (txHash) void linkOneTapSwap(placed.orderId, txHash, wallet).catch(() => undefined);
      setPendingQuote(null); // the Review pop-up closes and the Paying page takes over
      setConfirmStage(null);
    } catch (err: unknown) {
      setSwapError(friendlySwapError(err));
      if (!/user rejected|user denied|rejected the request/i.test(String((err as Error)?.message ?? ''))) {
        reportIssue('swap_failed', err, order ? { orderId: order.orderId } : {});
      }
      setConfirmStage(null);
      throw err;
    }
  };

  const handleConfirmSwap = async () => {
    // When this attempt started, so a lost wallet reply can be matched to the swap it made
    const swapStartedAt = Math.floor(Date.now() / 1000) - 60;
    if (!pendingQuote) return;
    if (!walletAddress) {
      setSwapError('Connect your wallet before cashing out.');
      return;
    }
    if (ONE_TAP_ENABLED && !isDemoMode) {
      // One-tap is the only live path. If its router is paused, nothing is sent (the original router is not used)
      let paused: boolean;
      try {
        paused = await isOneTapRouterPaused();
      } catch {
        // If we cannot tell, send nothing: a guess could ask for a transaction that fails and costs the network fee
        setSwapError("Can't check cash out now. Nothing was sent. Try again soon.");
        return;
      }
      const flow = chooseCashOutFlow(true, paused);
      if (flow === 'one-tap') return handleConfirmOneTap();
      setSwapError('Cash out is paused. Nothing was sent. Try again later.');
      return;
    }
    const refundAddress = walletAddress;
    const { amountG, slippageBps } = pendingQuote;
    let quote = pendingQuote.quote;

    setSwapError(null);
    setConfirmStage('swap');

    emitAnalyticsEvent('swap_submitted', {
      amount: amountG,
      slippage_setting: slippageBps / 100,
      route: quote.route,
    });

    try {
      // Re-read live prices right before sending, so the minimum payout reflects the market now
      if (LIVE_QUOTES) {
        quote = await getLiveNetQuote(gToWei(amountG));
        if (Number(quote.usdtOut) / 1e6 < MIN_NET_USDT_REQUIRED) {
          throw new Error(`Minimum cash out is ${getMinimumCashOutG().toLocaleString()} G$.`);
        }
      }
      const swapResult = await executeRouterSwap({
        amountG,
        quote,
        slippageBps,
        walletAddress: refundAddress,
        isDemoMode,
        onStep: (info) => {
          stepTotalRef.current = info.total;
          setWalletStep(info);
        },
      });

      const realUsdtReceived = swapResult.usdtReceived;
      const realTxHash = swapResult.txHash;

      savePendingPayout({ txHash: realTxHash, usdtReceived: realUsdtReceived, amountG });
      setPendingSwapResult({ txHash: realTxHash, usdtReceived: realUsdtReceived, amountG });
      setConfirmStage('order');
      setWalletStep({ kind: 'order', n: 0, total: stepTotalRef.current });

      let order: OffRampOrder;
      try {
        order = await createPaycrestOrder({
          amountUsdt: paycrestOrderAmount(realUsdtReceived),
          usdtReceived: realUsdtReceived,
          swapTxHash: realTxHash,
          refundAddress,
          recipient: {
            institution: pendingQuote.bankCode || pendingQuote.bankName || '',
            accountIdentifier: pendingQuote.accountNumber || '',
            accountName: pendingQuote.accountHolderName || '',
            memo: 'GoodCash payout',
          },
        });
      } catch (orderErr: unknown) {
        setPendingSwapResult({ txHash: realTxHash, usdtReceived: realUsdtReceived, amountG });
        setSwapError("Your bank wasn't paid yet. Your money is safe. Tap Try the payout again.");
        setConfirmStage(null);
        return;
      }

      clearPendingPayout();
      setPendingSwapResult(null);

      setBalanceG((prev) => Math.max(0, prev - amountG));

      const newHistoryItem: SwapHistoryItem = {
        id: `tx-${Date.now()}`,
        txHash: realTxHash,
        timestamp: Date.now(),
        amountInG: amountG,
        amountOutUsdt: realUsdtReceived,
        route:
          quote.route === 'reserve'
            ? 'GoodDollar Reserve → Uniswap V3 (fee 100)'
            : 'Uniswap V3 (G$/USDm) → Uniswap V3 (USDm/USDT)',
        orderId: order.orderId,
        nairaAmount: order.expectedNaira && Number(order.expectedNaira) > 0 ? Number(order.expectedNaira) : undefined,
        steps: {
          swapped: 'completed',
          sentToPartner: 'pending',
          paidInNaira: 'pending',
        },
      };

      upsertHistory(newHistoryItem);

      emitAnalyticsEvent(
        'CashOut',
        decodeCashOutEvent({
          user: walletAddress ?? '0x0000000000000000000000000000000000000000',
          recipient: '0x0000000000000000000000000000000000000000',
          tokenOut: '0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e',
          amountIn: gToWei(amountG),
          amountOut: BigInt(Math.floor(realUsdtReceived * 1e6)),
          route: quote.route,
          ref: 'goodcash-ui',
          source: 'contract',
        })
      );

      setTrackerData({
        txHash: realTxHash,
        usdtReceived: realUsdtReceived,
        amountGSwapped: amountG,
        bankName: pendingQuote.bankName || '',
        accountNumber: pendingQuote.accountNumber || '',
        accountHolderName: pendingQuote.accountHolderName || '',
        ngnPerUsdt: pendingQuote.ngnPerUsdt ?? null,
        orderId: order.orderId,
        initialOrder: order,
      });

      // The customer never handles the dollar token: pay the partner automatically,
      // so their only wallet prompts are approve, convert and pay.
      setConfirmStage('pay');
      await autoPayDeposit(order, realUsdtReceived);

      setPendingQuote(null); // the Review pop-up closes and the Paying page takes over
      setConfirmStage(null);
    } catch (err: unknown) {
      if (err instanceof SwapUncertainError && walletAddress && pendingQuote) {
        // The wallet's reply was lost. Look for the swap before saying anything; if it went through, offer to finish.
        reportIssue('swap_uncertain', err.cause);
        const found = await findRecentCashOut(walletAddress, pendingQuote.amountG, swapStartedAt);
        if (found) {
          savePendingPayout(found);
          setPendingSwapResult(found);
          setSwapError('Your cash out went through. Tap "Try the payout again" to finish getting your naira.');
          setConfirmStage(null);
          return;
        }
      }
      if (err instanceof SwapPendingError && walletAddress) {
        // The swap was sent but not confirmed yet. Keep watching for it, then offer to finish the payout.
        const hash = err.hash;
        const wallet = walletAddress;
        void (async () => {
          for (let i = 0; i < 30; i++) {
            await new Promise((r) => setTimeout(r, 6000));
            try {
              const found = await fetchSwapForRecovery(hash, wallet);
              savePendingPayout({ txHash: hash, usdtReceived: found.usdtReceived, amountG: found.amountG });
              setPendingSwapResult({ txHash: hash, usdtReceived: found.usdtReceived, amountG: found.amountG });
              return;
            } catch {
              // not confirmed yet
            }
          }
        })();
      }
      setSwapError(friendlySwapError(err));
      if (!/user rejected|user denied|rejected the request/i.test(String((err as Error)?.message ?? ''))) {
        reportIssue('swap_failed', err);
      }
      setConfirmStage(null);
      throw err;
    }
  };

  const handleRetryPayout = async () => {
    if (!pendingSwapResult || !pendingQuote) return;
    if (!walletAddress) {
      setSwapError('Connect your wallet before retrying the payout.');
      return;
    }
    setSwapError(null);

    try {
      const order = await createPaycrestOrder({
        amountUsdt: paycrestOrderAmount(pendingSwapResult.usdtReceived),
        usdtReceived: pendingSwapResult.usdtReceived,
        swapTxHash: pendingSwapResult.txHash,
        refundAddress: walletAddress,
        recipient: {
          institution: pendingQuote.bankCode || pendingQuote.bankName || '',
          accountIdentifier: pendingQuote.accountNumber || '',
          accountName: pendingQuote.accountHolderName || '',
          memo: 'GoodCash payout',
        },
      });

      const amountGSwapped = pendingSwapResult.amountG ?? 0;
      if (amountGSwapped > 0) {
        setBalanceG((prev) => Math.max(0, prev - amountGSwapped));
      }

      const newHistoryItem: SwapHistoryItem = {
        id: `tx-${Date.now()}`,
        txHash: pendingSwapResult.txHash,
        timestamp: Date.now(),
        amountInG: amountGSwapped,
        amountOutUsdt: pendingSwapResult.usdtReceived,
        route: pendingQuote.quote.route === 'reserve'
          ? 'GoodDollar Reserve \u2192 Uniswap V3 (fee 100)'
          : 'Uniswap V3 (G$/USDm) \u2192 Uniswap V3 (USDm/USDT)',
        orderId: order.orderId,
        nairaAmount: order.expectedNaira && Number(order.expectedNaira) > 0 ? Number(order.expectedNaira) : undefined,
        steps: { swapped: 'completed', sentToPartner: 'pending', paidInNaira: 'pending' },
      };
      upsertHistory(newHistoryItem);

      setTrackerData({
        txHash: pendingSwapResult.txHash,
        usdtReceived: pendingSwapResult.usdtReceived,
        amountGSwapped,
        bankName: pendingQuote.bankName || '',
        accountNumber: pendingQuote.accountNumber || '',
        accountHolderName: pendingQuote.accountHolderName || '',
        ngnPerUsdt: pendingQuote.ngnPerUsdt ?? null,
        orderId: order.orderId,
        initialOrder: order,
      });

      clearPendingPayout();
      stepTotalRef.current = 1;
      const recoveredUsdt = pendingSwapResult.usdtReceived;
      setPendingSwapResult(null);
      setConfirmStage('pay');
      await autoPayDeposit(order, recoveredUsdt);
      setConfirmStage(null);
      setPendingQuote(null);
    } catch (retryErr: unknown) {
      setSwapError("Payout still didn't start. Your money is safe. Try again soon.");
    }
  };

  // Everything saved on this device (history, unfinished payout, tracker) belongs to one wallet.
  // If a different wallet connects, start clean so nobody sees or finishes someone else's cash out.
  useEffect(() => {
    if (!walletAddress || isDemoMode) return;
    const now = walletAddress.toLowerCase();
    try {
      const last = safeStorage.getItem('goodcash_last_wallet');
      if (last && last !== now) {
        setHistory([]);
        setTrackerData(null);
        setPendingSwapResult(null);
        setPendingQuote(null);
        setMobileView('home');
        setCurrentTab('home');
        ['goodcash_history', 'goodcash_active_tracker', PENDING_PAYOUT_KEY, 'goodcash_pending_swap', DISMISSED_KEY].forEach((k) => safeStorage.removeItem(k));
      }
      safeStorage.setItem('goodcash_last_wallet', now);
      saveLastKind();
      safeStorage.removeItem(SIGNED_OUT_KEY);
    } catch {
      // optional convenience only
    }
  }, [walletAddress, isDemoMode]);

  // Follow the wallet: switching account or network inside it must never leave the app out of step
  useEffect(() => {
    if (isDemoMode || !walletAddress) return;
    return subscribeWalletEvents(
      (accounts) => {
        const next = accounts[0] ?? null;
        if (!next) {
          setWalletAddress(null);
          setWalletMessage('Your wallet was disconnected. Connect it again to continue.');
        } else if (next.toLowerCase() !== walletAddress.toLowerCase()) {
          setWalletAddress(next);
          setWalletMessage('You switched wallets. GoodCash is now showing the new one.');
        }
      },
      (chainId) => {
        if (chainId !== 42220) setWalletMessage("We'll switch your wallet to Celo when you cash out.");
      }
    );
  }, [walletAddress, isDemoMode]);

  // The payment window closed or the order can't be paid: drop it so a fresh payout is offered
  const handleOrderClosed = () => {
    setTrackerData(null);
    try { safeStorage.removeItem('goodcash_active_tracker'); } catch { /* optional */ }
    setCurrentTab('home');
    setMobileView('home');
  };

  // Remove swaps the owner asked to scrap from this device's saved state
  useEffect(() => {
    setHistory((prev) => (prev.some((h) => isHiddenSwap(h.txHash)) ? prev.filter((h) => !isHiddenSwap(h.txHash)) : prev));
    if (pendingSwapResult && isHiddenSwap(pendingSwapResult.txHash)) {
      setPendingSwapResult(null);
      clearPendingPayout();
    }
    if (trackerData && isHiddenSwap(trackerData.txHash)) {
      setTrackerData(null);
      try { safeStorage.removeItem('goodcash_active_tracker'); } catch { /* optional */ }
    }
  }, [pendingSwapResult, trackerData]);

  const reportedSends = useRef<Set<string>>(new Set());
  // Same wallet, same History on every device: pull this wallet's swaps from our service and merge them in
  useEffect(() => {
    if (isDemoMode || !walletAddress) return;
    let alive = true;
    let quickTries = 0;
    let quick: ReturnType<typeof setTimeout> | undefined;
    const sync = () =>
      fetchWalletHistoryFull(walletAddress)
        .then(({ swaps, onramps, sends, complete }) => {
          if (!alive) return;
          setHistory((prev) => {
            // Sends made on this device before our service kept them: report each once, so other devices see them
            const known = new Set(sends.map((x) => x.txHash.toLowerCase()));
            for (const h of prev) {
              const k = h.txHash?.toLowerCase();
              if (h.kind === 'send' && k && /^0x[0-9a-f]{64}$/.test(k) && !known.has(k) && !reportedSends.current.has(k)) {
                reportedSends.current.add(k);
                void recordSendOnServer(walletAddress, h.txHash);
              }
            }
            return mergeServerHistory(prev, swaps, onramps, sends);
          });
          // A new wallet's history is read in a few steps: ask again soon instead of waiting minutes
          if (!complete && quickTries < 12) {
            quickTries += 1;
            quick = setTimeout(() => void sync(), 5000);
          }
        })
        .catch(() => {});
    void sync();
    const iv = setInterval(sync, 180000);
    return () => {
      alive = false;
      clearInterval(iv);
      if (quick) clearTimeout(quick);
    };
  }, [walletAddress, isDemoMode]);

  // Repair history rows saved with 0 G$ (older recovery bug) by reading the swap back from Celo
  useEffect(() => {
    if (isDemoMode) return;
    const broken = history.filter((h) => h.kind !== 'onramp' && !h.amountInG && h.txHash);
    if (broken.length === 0) return;
    let alive = true;
    broken.forEach((h) => {
      fetchSwapForRecovery(h.txHash)
        .then(({ amountG }) => {
          if (!alive || !amountG) return;
          setHistory((prev) => prev.map((x) => (x.id === h.id ? { ...x, amountInG: amountG } : x)));
        })
        .catch(() => {});
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [history.length]);

  // Announce each payout once only, on this device, however many times its status is re-checked
  const announcePaid = (key: string, naira: number | null) => {
    const id = key.toLowerCase();
    try {
      const seen = JSON.parse(safeStorage.getItem('goodcash_announced') ?? '[]') as string[];
      if (seen.includes(id)) return;
      safeStorage.setItem('goodcash_announced', JSON.stringify([...seen, id].slice(-40)));
    } catch {
      // if storage is unavailable, fall through and announce
    }
    // The bank is known only in memory, while this cash out is still the one on screen; it is never saved
    const t = trackerDataRef.current;
    const mine = t && (t.orderId?.toLowerCase() === id || t.txHash.toLowerCase() === id) ? t : null;
    setPaidNotice({ naira, key: id, bankName: mine?.bankName, accountNumber: mine?.accountNumber, accountHolderName: mine?.accountHolderName });
  };

  const trackerDataRef = useRef(trackerData);
  trackerDataRef.current = trackerData;
  const historyRef = useRef(history);
  historyRef.current = history;
  const liveNgnRateRef = useRef<number | null>(null);
  liveNgnRateRef.current = liveNgnRate;

  // Keep History honest without the customer opening anything: ask which order belongs to each unpaid swap
  const unpaidSwapKey = history
    .filter((h) => h.kind !== 'onramp' && h.steps?.paidInNaira !== 'completed' && h.txHash)
    .map((h) => h.txHash.toLowerCase())
    .slice(0, 6)
    .join(',');
  useEffect(() => {
    if (isDemoMode || !unpaidSwapKey) return;
    let alive = true;
    const check = async () => {
      for (const hash of unpaidSwapKey.split(',')) {
        try {
          const res = await fetch(`${ORDERS_API_BASE}/swaps/${hash}`);
          if (!res.ok) continue;
          const data = (await res.json()) as { orderId?: string; status?: string };
          if (alive && isPaidOutStatus(data.status)) {
            const row = historyRef.current.find((h) => h.txHash.toLowerCase() === hash);
            const naira = row ? getHistoryNaira(row, liveNgnRateRef.current) : null;
            announcePaid(data.orderId ?? hash, naira);
            setHistory((prev) =>
              prev.map((h) =>
                h.txHash.toLowerCase() === hash
                  ? { ...h, orderId: data.orderId ?? h.orderId, steps: { swapped: 'completed', sentToPartner: 'completed', paidInNaira: 'completed' } }
                  : h
              )
            );
          }
        } catch {
          // try again at the next check
        }
      }
    };
    const stopPolling = startPolling(check, { base: 15000 });
    return () => {
      alive = false;
      stopPolling();
    };
  }, [unpaidSwapKey, isDemoMode]);

  const handleTrackerSettled = ({ orderId, nairaAmount }: { orderId: string; nairaAmount: number | null }) => {
    announcePaid(orderId, nairaAmount);
    setHistory((prev) =>
      prev.map((h) =>
        h.kind !== 'onramp' && h.orderId === orderId
          ? {
              ...h,
              ...(nairaAmount !== null ? { nairaAmount } : {}),
              steps: { swapped: 'completed', sentToPartner: 'completed', paidInNaira: 'completed' },
            }
          : h
      )
    );
  };

  // Right before paying, ask our server whether this order can still be paid. Fails closed.
  const orderPayableCheck = (orderId: string, to: string, amount: string) => async () => {
    let d: Awaited<ReturnType<typeof fetchOrderDetails>>;
    try {
      if (!/^[0-9a-f-]{36}$/i.test(orderId)) throw new Error('bad id');
      d = await fetchOrderDetails(orderId);
    } catch {
      throw new Error('ORDER_UNKNOWN');
    }
    if (d.status !== 'initiated') {
      throw new Error(['expired', 'refunded', 'cancelled', 'error'].includes(d.status) ? 'ORDER_EXPIRED' : 'ORDER_ALREADY_PAID');
    }
    if (!d.receiveAddress || d.receiveAddress.toLowerCase() !== to.toLowerCase()) throw new Error('ORDER_MISMATCH');
    if (d.amountToSend && Math.abs(Number(d.amountToSend) - Number(amount)) > 0.000001) throw new Error('ORDER_MISMATCH');
    if (d.validUntil && new Date(d.validUntil).getTime() - Date.now() < 60_000) throw new Error('ORDER_EXPIRED');
  };

  // Pays the payout partner automatically after an order is created. Returns true if the payment went through.
  const autoPayDeposit = async (order: OffRampOrder, usdtReceived: number): Promise<boolean> => {
    if (isDemoMode || !walletAddress || isPaidOutStatus(order.status) || !order.receiveAddress) return false;
    setWalletStep({ kind: 'pay', n: stepTotalRef.current, total: stepTotalRef.current });
    try {
      await sendUsdtDeposit({
        from: walletAddress,
        to: order.receiveAddress,
        amount: order.amountToSend,
        maxAmount: usdtReceived,
        orderId: order.orderId,
        checkOrder: orderPayableCheck(order.orderId, order.receiveAddress, order.amountToSend),
      });
      setTrackerData((prev) => (prev ? { ...prev, depositSent: true } : prev));
      return true;
    } catch (e) {
      // Sent but not yet confirmed: it will land, so never offer a second payment
      if (e instanceof DepositPendingError) {
        setTrackerData((prev) => (prev ? { ...prev, depositSent: true } : prev));
        return true;
      }
      return false; // cancelled or failed: the tracker offers "Pay now"
    } finally {
      setWalletStep(null);
    }
  };

  // One-tap USDT deposit to Paycrest from the connected wallet (never more than the swap produced)
  const sendDeposit =
    walletAddress && trackerData
      ? async (to: string, amount: string, orderId: string) => {
          await sendUsdtDeposit({
            from: walletAddress,
            to,
            amount,
            maxAmount: trackerData.usdtReceived,
            orderId,
            checkOrder: orderPayableCheck(orderId, to, amount),
          });
        }
      : undefined;

  // Automatically find a swap that went through but was never paid out, so nobody has to dig for a transaction hash.
  useEffect(() => {
    if (isDemoMode || !walletAddress || pendingSwapResult || trackerData || pendingQuote) return;
    let alive = true;
    (async () => {
      try {
        const swaps = await fetchUnfinishedSwaps(walletAddress);
        const dismissed = readDismissedSwaps();
        for (const sw of swaps) {
          if (dismissed.has(sw.txHash.toLowerCase()) || isHiddenSwap(sw.txHash)) continue;
          if (sw.usdtReceived < MIN_NET_USDT_REQUIRED) continue; // too small to pay out
          const balance = await fetchUsdtBalance(walletAddress);
          if (balance < sw.usdtReceived - 0.011) continue; // the money has already been used elsewhere
          if (!alive) return;
          savePendingPayout({ txHash: sw.txHash, usdtReceived: sw.usdtReceived, amountG: sw.amountG });
          setPendingSwapResult({ txHash: sw.txHash, usdtReceived: sw.usdtReceived, amountG: sw.amountG });
          return;
        }
      } catch {
        // Nothing to offer if the check fails; the customer can still cash out normally
      }
    })();
    return () => {
      alive = false;
    };
  }, [walletAddress, pendingSwapResult, trackerData, pendingQuote, isDemoMode]);

  const handleFinishPendingPayout = async (
    bankCode: string,
    bankName: string,
    accountNumber: string,
    accountHolderName: string
  ) => {
    if (!pendingSwapResult) return;
    if (!walletAddress) {
      setSwapError('Connect your wallet before finishing the payout.');
      return;
    }
    setSwapError(null);

    try {
      const order = await createPaycrestOrder({
        amountUsdt: paycrestOrderAmount(pendingSwapResult.usdtReceived),
        usdtReceived: pendingSwapResult.usdtReceived,
        swapTxHash: pendingSwapResult.txHash,
        refundAddress: walletAddress,
        recipient: {
          institution: bankCode,
          accountIdentifier: accountNumber,
          accountName: accountHolderName,
          memo: 'GoodCash payout',
        },
      });

      const amountGSwapped = pendingSwapResult.amountG ?? 0;
      if (amountGSwapped > 0) {
        setBalanceG((prev) => Math.max(0, prev - amountGSwapped));
      }

      const newHistoryItem: SwapHistoryItem = {
        id: `tx-${Date.now()}`,
        txHash: pendingSwapResult.txHash,
        timestamp: Date.now(),
        amountInG: amountGSwapped,
        amountOutUsdt: pendingSwapResult.usdtReceived,
        route: 'On-chain swap (confirmed)',
        orderId: order.orderId,
        nairaAmount: order.expectedNaira && Number(order.expectedNaira) > 0 ? Number(order.expectedNaira) : undefined,
        steps: { swapped: 'completed', sentToPartner: 'pending', paidInNaira: 'pending' },
      };
      upsertHistory(newHistoryItem);

      setTrackerData({
        txHash: pendingSwapResult.txHash,
        usdtReceived: pendingSwapResult.usdtReceived,
        amountGSwapped,
        bankName,
        accountNumber,
        accountHolderName,
        ngnPerUsdt: null,
        orderId: order.orderId,
        initialOrder: order,
      });

      clearPendingPayout();
      stepTotalRef.current = 1;
      const recoveredUsdt = pendingSwapResult.usdtReceived;
      setPendingSwapResult(null);
      setPendingQuote(null);
      // Stay on the cash out tab to show the tracker, and pay the partner automatically
      await autoPayDeposit(order, recoveredUsdt);
    } catch (retryErr: unknown) {
      setSwapError("Payout still didn't start. Your money is safe. Try again soon.");
    }
  };


  // A cash out whose bank payout was refunded in the last 30 days, with the dollars still in the wallet:
  // offer to send it to the bank again (board docs/design/usdt-retry.html). Checked with the server once per order.
  const [cameBackOrder, setCameBackOrder] = useState<string | null>(null);
  const [resendOpen, setResendOpen] = useState(false);
  const refundedOrderId = (() => {
    if (!walletAddress || isDemoMode) return null;
    const row = history
      .filter((h) => (h.kind ?? 'cashout') === 'cashout' && h.payoutRefunded && h.orderId && Date.now() - h.timestamp < 30 * 86_400_000)
      .sort((a, b) => b.timestamp - a.timestamp)[0];
    return row?.orderId ?? null;
  })();
  useEffect(() => {
    setCameBackOrder(null);
    if (!refundedOrderId || !walletAddress || resendOpen) return;
    let on = true;
    fetchResendInfo(refundedOrderId, walletAddress)
      .then((r) => on && r.canResend && setCameBackOrder(refundedOrderId))
      .catch(() => undefined);
    return () => {
      on = false;
    };
  }, [refundedOrderId, walletAddress, resendOpen]);

  // One status strip per screen: the single most urgent thing. (Replaces the floating banners and the yellow box.)
  const unfinishedCashOut = !!walletAddress && ((pendingSwapResult && !pendingQuote && !trackerData && mobileView !== 'finish') ||
    (trackerData && !trackerData.depositSent && mobileView !== 'processing' && mobileView !== 'success'));
  const statusNotice: StatusNotice | null = pickNotice([
    !!walletAddress && !!cameBackOrder && {
      id: 'cashout-came-back', tone: 'warn', title: 'Your cash out came back.', text: 'Tap to send it to your bank again.',
      onClick: () => setResendOpen(true),
    },
    !!walletAddress && addPhase === 'problem' && { id: 'add-problem', tone: 'bad', title: 'Your top-up order needs a look.', text: 'Tap to see what happened.', onClick: () => setAddOpen(true) },
    unfinishedCashOut && {
      id: 'unfinished-cashout', tone: 'warn', title: 'You have an unfinished cash out.', text: 'Tap to finish getting your naira.',
      onClick: () => { setCurrentTab('cashout'); setMobileView(trackerData ? 'processing' : 'finish'); },
    },
    !!walletAddress && !!addPhase && addPhase !== 'problem' && {
      id: 'add-order', tone: 'warn',
      title: addPhase === 'working' ? 'Getting your G$…' : 'Your top-up order is open.',
      text: addPhase === 'working' ? 'It arrives by itself. Tap to watch.' : 'Tap to see where it is.',
      onClick: () => setAddOpen(true),
    },
    // A CELO shortfall is shown on the balance card and its button instead (ReadinessCard celoShort)
  ]);
  // The strip stays out of the way while a pop-up is open
  const strip = addOpen || resendOpen ? null : <StatusStrip notice={statusNotice} />;
  const openCashOut = () => { setCurrentTab('cashout'); setMobileView('cashout'); };
  // Offered only below the cash out minimum; "added" shows only while it is enough to cash out
  const firstBonusShown = firstBonus.state === 'paid' ? cashOutReady : firstBonus.state !== 'none' && standingKnown && !cashOutReady;
  const firstBonusRow = firstBonusShown ? <FirstBonusRow bonus={firstBonus} onOpen={() => setFirstBonusOpen(firstBonus)} onCashOut={openCashOut} /> : null;
  const goalCard =
    walletAddress && !isDemoMode ? (
      <GoalCard
        goal={goal}
        balanceG={balanceG}
        ngnPerUsdt={liveNgnRate}
        onEdit={() => setGoalOpen(true)}
        onCashOut={() => { setCurrentTab('cashout'); setMobileView('cashout'); }}
      />
    ) : null;
  const wrappedCard =
    walletAddress && !isDemoMode && wrappedOpen() && cashedOutThisYear(history) && !wrappedGone && !wrappedHidden(walletAddress) ? (
      <WrappedHomeCard onOpen={() => setWrappedStory(true)} onHide={() => { hideWrapped(walletAddress); setWrappedGone(true); }} />
    ) : null;

  // First visit with no wallet: the sand welcome. People who connected here before go straight to Home (their wallet
  // reconnects by itself). There is no way past the Welcome without connecting a wallet or signing in.
  let hadWalletHere = false;
  try {
    // A wallet that signed out here counts as new: they see the Welcome again
    hadWalletHere = !!safeStorage.getItem('goodcash_last_wallet') && safeStorage.getItem(SIGNED_OUT_KEY) !== '1';
  } catch {
    hadWalletHere = false;
  }
  // History on this device belongs to its wallet: with no wallet connected, none of it is shown
  const shownHistory = walletAddress || isDemoMode ? history : [];
  // A wallet used here before gets a moment to reconnect by itself; if it does not, they see the Welcome
  const showWelcome = !walletAddress && !isDemoMode && (!hadWalletHere || restoreDone);
  const opening = !showWelcome && !isDemoMode && (openingShownAt !== null || (!walletAddress && !restoreDone && !!lastWalletAtStart));
  // The phone's status bar takes the colour of the top of the screen: the dark sand on Home (board "Darker balance
  // card", option C, 27 Dec 2026), the same on Welcome (27 Dec 2026), the page colour elsewhere
  const statusBarColour = showWelcome || mobileView === 'home' ? '#5b39a9' : '#f5f4fd';
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', statusBarColour);
  }, [statusBarColour]);
  const welcomeProps = {
    onGoodWallet: WALLETCONNECT_ENABLED && !isDemoMode ? () => void handleGoodWallet() : undefined,
    onWalletApp: () => void handleConnectWallet('wallet'),
    onEmail: () => void handleConnectWallet('magic'),
    connectMessage: walletMessage,
  };
  // The small Support GoodCash pop-up: on opening GoodCash and after a claim, only for a verified person who has not
  // voted for GoodCash. It waits until they are on Home with nothing else open.
  const onHome = typeof window !== 'undefined' && window.matchMedia?.('(min-width: 768px)').matches ? currentTab === 'home' : mobileView === 'home';
  // Someone who came with a friend's link sees it as soon as Home is ready, before any other pop-up
  const inviteDue = !!friendInvite && !inviteAsk && inviteShownFor !== walletAddress && history.length === 0 && (friendInvite.open || !endedSeen());
  const inviteGate = onHome && !showWelcome && !appVoteOpen && !verifyGateOpen && !verifyReturn && !addOpen && !walletSheetOpen && !magicOpen && !pendingQuote && !trackerData && !sendOpen && !profileOpen && !firstBonusOpen;
  useEffect(() => {
    if (!inviteDue || !inviteGate || !friendInvite) return;
    const t = setTimeout(() => { setInviteShownFor(walletAddress); setInviteAsk({ from: friendInvite, intent: 'claim' }); }, 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inviteDue, inviteGate, walletAddress]);
  const votePrompt = useVotePrompt(
    walletAddress && !isDemoMode ? walletAddress : null,
    verified.status,
    onHome && !showWelcome && !appVoteOpen && !verifyGateOpen && !verifyReturn && !addOpen && !walletSheetOpen && !magicOpen && !pendingQuote && !trackerData && !firstBonusOpen && !inviteAsk && !inviteDue,
  );
  afterClaimRef.current = votePrompt.afterClaim;

  // "This is you", once: after a first win (a claim, a top-up, or a paid cash out) or on the second visit, and only on
  // Home with nothing else open, so it never gets in the way of money moving
  const profileGate =
    onHome && !showWelcome && !appVoteOpen && !verifyGateOpen && !verifyReturn && !addOpen && !walletSheetOpen && !magicOpen && !pendingQuote && !trackerData && !votePrompt.open && !sendOpen && !profileOpen && !firstBonusOpen && !inviteAsk && !inviteDue;
  const hadWin = profileMoment || history.some((h) => h.steps?.paidInNaira === 'completed');
  useEffect(() => {
    if (!walletAddress || !profile || introOpen || !profileGate || introSeen(walletAddress)) return;
    if (!hadWin && visitsRef.current < 2) return;
    const t = setTimeout(() => setIntroOpen(true), 1500);
    return () => clearTimeout(t);
  }, [walletAddress, profile, introOpen, profileGate, hadWin]);
  const closeIntro = () => {
    if (walletAddress) markIntroSeen(walletAddress);
    setIntroOpen(false);
  };

  return (
    <div className="gc gc-root min-h-screen flex flex-col">
      {magicOpen && (
        <React.Suspense fallback={null}>
          <MagicConnect
            start={magicStart}
            onConnected={onMagicConnected}
            onError={onMagicError}
            onClose={() => setMagicOpen(false)}
            onWalletApp={(address) => {
              setMagicOpen(false);
              setWalletAddress(address);
              setWalletMessage(null);
              emitAnalyticsEvent('wallet_connected', { wallet: address, wallet_type: 'other', referral_tag: 'direct' });
            }}
          />
        </React.Suspense>
      )}

      {inviteAsk && walletAddress && (
        <InviteAcceptScreen
          wallet={walletAddress}
          from={inviteAsk.from.from}
          open={inviteAsk.from.open}
          need={inviteAsk.from.need}
          myAvatar={profile?.avatar ?? 7}
          verified={verified.status === 'verified'}
          intent={inviteAsk.intent}
          voteOpen={appVoteOpen}
          onVote={() => { afterVote.current = 'vote'; setAppVoteOpen(true); }}
          onAccepted={() => { inviteAsk.from.done(); setFirstBonusTick((n) => n + 1); }}
          onClose={() => { const { then } = inviteAsk; setInviteAsk(null); then?.(); }}
          onClaim={claimButton() ? () => { const { then } = inviteAsk; setInviteAsk(null); if (then) then(); else claimButton()?.click(); } : null}
        />
      )}
      {verifyGateOpen && walletAddress && <VerifyGate wallet={walletAddress} intent={verifyIntent} onClose={() => { afterVerify.current = null; setVerifyGateOpen(false); }} onVerified={continueAfterVerify} onRecheck={verified.recheck} again={verified.again} />}
      {verifyReturn && walletAddress && (
        <VerifyReturn
          wallet={walletAddress}
          intent={verifyReturn.intent}
          recheck={verified.recheck}
          onClose={() => setVerifyReturn(null)}
          onVote={() => { afterVote.current = verifyReturn.intent; setVerifyReturn(null); setAppVoteOpen(true); }}
          onDone={() => { const intent = verifyReturn.intent; setVerifyReturn(null); continueIntent(intent); }}
        />
      )}
      {votePrompt.open && walletAddress && (
        <SupportPrompt
          onNotNow={votePrompt.dismiss}
          onVote={() => { votePrompt.accept(); afterVote.current = 'vote'; setAppVoteOpen(true); }}
        />
      )}
      {walletAddress && (firstBonusOpen?.state === 'claiming' || firstBonusOpen?.state === 'ready') && (
        <FirstBonusFlow
          wallet={walletAddress}
          bonus={firstBonusOpen}
          voteOpen={appVoteOpen}
          onVote={() => { afterVote.current = 'vote'; setAppVoteOpen(true); }}
          onBank={(b) => setSavedBankDetails(b)}
          onAdded={() => {
            const refresh = () => void fetchGBalance(walletAddress).then((b) => setBalanceG(Math.floor(b * 100) / 100)).catch(() => undefined);
            refresh();
            setTimeout(refresh, 4000);
          }}
          onCashOut={() => { setFirstBonusOpen(null); setFirstBonusTick((n) => n + 1); openCashOut(); }}
          onClose={() => { setFirstBonusOpen(null); setFirstBonusTick((n) => n + 1); }}
        />
      )}
      {appVoteOpen && walletAddress && (
        <VoteModal
          wallet={walletAddress}
          onAddCelo={ADDG_ENABLED ? () => { setAppVoteOpen(false); handleAddClick('celo'); } : undefined}
          onClose={() => { setAppVoteOpen(false); const next = afterVote.current; afterVote.current = null; if (next && next !== 'vote') continueIntent(next); }}
        />
      )}
      {resendOpen && cameBackOrder && walletAddress && (
        <React.Suspense fallback={null}>
          <ResendModal orderId={cameBackOrder} wallet={walletAddress} onClose={() => setResendOpen(false)} />
        </React.Suspense>
      )}
      {addOpen && walletAddress && (
        <React.Suspense fallback={null}>
          <AddGsModal
            wallet={walletAddress}
            initialAsset={addAsset}
            onClose={() => setAddOpen(false)}
            onOrderCreated={recordOnrampOrder}
            onArrived={(orderId) => {
              markOnrampArrived(orderId);
              setOkNotice('Your G$ is in your wallet.');
              refreshGBalance();
            }}
          />
        </React.Suspense>
      )}
      {freeFeeOpen && walletAddress && (
        <FreeFeeModal
          wallet={walletAddress}
          deps={{ ask: (w) => askCashOutFee(w), waitForCelo: () => waitForFee(walletAddress, networkFee?.needCelo ?? 0.5) }}
          continueLabel={freeFeeOpen === 'review' ? 'Back to Review' : 'Cash out now'}
          onFeeIn={() => setFeeCovered(true)}
          onCashOut={() => {
            const from = freeFeeOpen;
            setFreeFeeOpen(false);
            setFeeTick((n) => n + 1);
            if (from === 'home') {
              setCurrentTab('cashout');
              setMobileView('cashout');
            }
          }}
          onAddCelo={ADDG_ENABLED ? () => { setFreeFeeOpen(false); handleAddClick('celo'); } : undefined}
          onClose={() => {
            setFreeFeeOpen(false);
            setFeeTick((n) => n + 1);
          }}
        />
      )}
      {goalOpen && walletAddress && (
        <GoalModal
          goal={goal}
          ngnPerUsdt={liveNgnRate}
          onClose={() => setGoalOpen(false)}
          onSave={(g) => { saveGoal(walletAddress, g); setGoal(g); setGoalOpen(false); }}
        />
      )}
      {wrappedStory && walletAddress && (
        <WrappedStory
          wallet={walletAddress}
          name={profile?.name ?? null}
          avatar={profile?.avatar ?? null}
          onClose={() => setWrappedStory(false)}
          onCashOut={() => { setWrappedStory(false); setCurrentTab('cashout'); setMobileView('cashout'); }}
        />
      )}
      {fasterOpen && walletAddress && (
        <GetFasterModal
          balanceG={balanceG}
          minimumG={getMinimumCashOutG()}
          standing={!standingKnown ? 'unknown' : cashOutReady ? 'ready' : 'below'}
          campaigns={campaigns}
          wallet={walletAddress}
          onClose={() => setFasterOpen(false)}
        />
      )}
      {introOpen && profile && walletAddress && (
        <ProfileIntro
          profile={profile}
          onDone={closeIntro}
          onChange={() => {
            closeIntro();
            setProfileOpen(true);
          }}
        />
      )}
      {profileOpen && profile && walletAddress && (
        <ProfileModal
          wallet={walletAddress}
          profile={profile}
          onClose={() => setProfileOpen(false)}
          onSaved={(p) => {
            setProfile(p);
            setProfileOpen(false);
            setOkNotice('Profile saved.');
          }}
        />
      )}
      {walletSheetOpen && walletAddress && (
        <Modal
          label="Your wallet"
          title="Your wallet"
          onClose={() => setWalletSheetOpen(false)}
          z={120}
          footer={
            <div className="gc-wsheet__foot">
              <button type="button" className="gc-btn gc-btn--white gc-hit" onClick={handleDisconnectWallet}>
                Log out
              </button>
              <p className="gc-sm" style={{ margin: 0, textAlign: 'center' }}>
                This only signs you out here. Your money stays in your wallet.
              </p>
            </div>
          }
        >
          {profile && (
            <button
              type="button"
              className="gc-btn gc-btn--white gc-hit gc-wsheet__profile"
              onClick={() => {
                setWalletSheetOpen(false);
                setProfileOpen(true);
              }}
            >
              <Avatar index={profile.avatar} size={28} />
              @{profile.name}
              <span className="gc-wsheet__edit">Edit</span>
            </button>
          )}
          <div className="gc-card">
            <div className="gc-lab">Connected</div>
            <div className="gc-copyrow" style={{ marginTop: 4 }}>
              <span id="wallet-sheet-addr" className="gc-copyrow__addr select-all">{walletAddress}</span>
              <CopyButton text={walletAddress} selectTarget={() => document.getElementById('wallet-sheet-addr')} />
            </div>
          </div>
          {(
            <button
              type="button"
              className="gc-btn gc-wsheet__send gc-hit"
              onClick={() => {
                setWalletSheetOpen(false);
                setSendOpen(true);
              }}
            >
              <Icon name="cashOut" size={18} />
              Send G$
            </button>
          )}
        </Modal>
      )}
      {sendOpen && walletAddress && (
        <SendModal
          wallet={walletAddress}
          me={profile}
          initialTo={payLink?.to}
          initialAmount={payLink?.amount}
          initialTab={payLink ? 'send' : sendTab}
          balanceG={balanceG}
          ngnPerUsd={liveNgnRate}
          celoUsd={networkFee?.celoUsd ?? null}
          onClose={() => { setSendOpen(false); setPayLink(null); }}
          onAddCelo={ADDG_ENABLED ? () => { setSendOpen(false); setPayLink(null); handleAddClick('celo'); } : undefined}
          onSent={(sent) => {
            upsertHistory({ id: `send-${sent.hash.slice(2, 14)}`, txHash: sent.hash, timestamp: Date.now(), amountInG: sent.amountG, amountOutUsdt: 0, route: 'Sent to another wallet', kind: 'send', sentTo: sent.to });
            // So the send shows in History on the person's other devices too
            void recordSendOnServer(walletAddress, sent.hash);
            void fetchGBalance(walletAddress).then((b) => setBalanceG(Math.floor(b * 100) / 100)).catch(() => undefined);
          }}
        />
      )}

      {walletStep && walletStepTitle && (
        <Modal label="Wallet confirmation" title={walletStepTitle} onClose={() => setWalletStep(null)} z={210}>
          <p className="gc-sm" style={{ margin: 0, fontWeight: 800, fontSize: 16 }}>{walletStepBody}</p>
          {walletStep.kind !== 'order' && (
            <p className="gc-sm" style={{ margin: 0 }}>
              {activeProviderKind() === 'magic'
                ? 'You don\'t need to do anything. This page carries on by itself.'
                : phoneWallet
                ? `Tap the button, confirm in ${walletName}, then come back here.`
                : `Confirm in your wallet. This page carries on by itself.`}
            </p>
          )}
          {phoneWallet && walletStep.kind !== 'order' && (
            <button type="button" className="gc-btn gc-hit" onClick={openWalletApp}>
              Open {phoneWallet.name}
            </button>
          )}
        </Modal>
      )}

      {paidNotice && (
        <div
          role="status"
          // Not over the Paid screen itself, which already says it (desktop tracker, phone tracker and success screens)
          className={`gc-toast gc-toast--paid${currentTab === 'cashout' && trackerData && !pendingQuote ? ' gc-toast--notdesk' : ''}${mobileView === 'processing' || mobileView === 'success' ? ' gc-toast--notphone' : ''}`}
        >
          <span className="gc-toast__ok" aria-hidden="true"><Icon name="check" size={20} /></span>
          <span className="gc-toast__body">
            <b className="gc-toast__title">{paidNotice.naira ? `${formatNaira(paidNotice.naira)} has been sent to your bank` : 'Your naira has been sent to your bank'}</b>
            <span className="gc-toast__text">{paidNotice.bankName && paidNotice.accountNumber ? `${paidNotice.bankName} •••• ${paidNotice.accountNumber.slice(-4)}. ` : ''}It can take a few minutes to show.</span>
            <button
              type="button"
              className="gc-toast__link gc-hit"
              onClick={() => {
                const { key, naira, bankName, accountNumber, accountHolderName } = paidNotice;
                setPaidNotice(null);
                const row = history.find((h) => h.kind !== 'onramp' && (h.orderId?.toLowerCase() === key || h.txHash.toLowerCase() === key));
                if (row?.orderId && window.matchMedia?.('(min-width: 768px)').matches) {
                  setTrackerData({
                    txHash: row.txHash,
                    orderId: row.orderId,
                    usdtReceived: row.amountOutUsdt,
                    amountGSwapped: row.amountInG,
                    bankName,
                    accountNumber,
                    accountHolderName,
                    ngnPerUsdt: null,
                    depositSent: true,
                    initialOrder: { orderId: row.orderId, status: 'settled', receiveAddress: '', amountToSend: '', ...(naira ? { expectedNaira: String(naira) } : {}) } as OffRampOrder,
                  });
                  setCurrentTab('cashout');
                  return;
                }
                setCurrentTab('history');
                setMobileView('history');
              }}
            >
              View receipt
            </button>
          </span>
          <button type="button" className="gc-toast__close gc-hit" aria-label="Close" onClick={() => setPaidNotice(null)}>
            <Icon name="close" size={16} />
          </button>
        </div>
      )}

      {okNotice && (
        <div role="status" className="gc-toast" onClick={() => setOkNotice(null)} style={{ cursor: 'pointer' }}>
          <span className="gc-toast__ok" aria-hidden="true"><Icon name="check" size={20} /></span>
          <span className="gc-toast__body"><b className="gc-toast__title">{okNotice}</b></span>
        </div>
      )}

      {walletMessage && (
        <div
          role="alert"
          className="gc-note fixed left-1/2 z-[200] w-[min(92vw,420px)] -translate-x-1/2 bottom-[96px] md:bottom-auto md:top-3"
          onClick={() => setWalletMessage(null)}
          style={{ background: '#ff9b9b', cursor: 'pointer' }}
        >
          {walletMessage}
        </div>
      )}

      {/* ── Desktop Layout ── */}
      <div className="gc-desk hidden md:flex flex-col flex-1">
      <Navbar
        currentTab={currentTab}
        onSelectTab={(tab) => {
          setCurrentTab(tab);
          setTrackerData(null);
        }}
        walletAddress={walletAddress ?? (opening ? lastWalletAtStart : null)}
        onConnectWallet={handleConnectWallet}
        onDisconnectWallet={handleDisconnectWallet}
        onSend={walletAddress ? () => setSendOpen(true) : undefined}
        profile={walletAddress ? profile : null}
        onEditProfile={walletAddress && profile ? () => setProfileOpen(true) : undefined}
        language={language}
        isDemoMode={isDemoMode}
      />

      <main className="gc-main gc-main--rail">
        {showWelcome ? (
          <WelcomeScreen variant="desk" {...welcomeProps} />
        ) : opening ? (
          <>
            <DesktopRail active="home" onSelect={() => undefined} />
            {openingShownAt !== null ? <OpeningWallet variant="desk" address={lastWalletAtStart} /> : <div className="gc-open" />}
          </>
        ) : (
        <>
        <DesktopRail
          active={currentTab === 'offramp' ? 'cashout' : currentTab}
          onSelect={(tab) => {
            setCurrentTab(tab);
            setTrackerData(null);
          }}
        />
        <div className={currentTab === 'home' ? 'gc-dhome' : 'gc-col gc-col--desk'}>
          {currentTab === 'home' ? (
            <>
            {/* Desktop Home (approved board 2 Dec): the balance on purple sand beside Invite friends, then the free G$ card
                and Learn about GoodCash beside Recent activity. The same pieces, words and colours as the phone. */}
            {(strip || inviteCard) && <div className="gc-dhome__top">{strip}{inviteCard}</div>}
            <ReadinessCard
              variant="deskBalance"
              balanceG={balanceG}
              dailyClaimG={123.48}
              onCashOutClick={() => setCurrentTab('cashout')}
              onAddClick={ADDG_ENABLED ? () => handleAddClick() : undefined}
              onSendClick={walletAddress && !isDemoMode ? () => setSendOpen(true) : undefined}
              language={language}
              isStale={balanceIsStale}
              ngnPerUsdt={liveNgnRate}
              celoShort={celoShort}
              onFreeFee={freeFeeOn ? () => setFreeFeeOpen('home') : undefined}
              onAddCelo={ADDG_ENABLED && !isDemoMode ? () => handleAddClick('celo') : undefined}
              onSeeCosts={() => setCostsTick((n) => n + 1)}
            />
            <HomeLinks part="deskInvite" language={language} wallet={walletAddress} onAddCelo={ADDG_ENABLED ? () => handleAddClick('celo') : undefined} />
            <div className="gc-dhome__left">
              <BonusRow state={bonusState} onCashOut={() => { setCurrentTab('cashout'); setMobileView('cashout'); }} />
              {wrappedCard}
              {claimCard}
              {firstBonusRow}
              {goalCard}
              {showFaster && <GetFasterCard onOpen={() => setFasterOpen(true)} />}
              <HomeLinks part="deskLearn" language={language} wallet={walletAddress} onAddCelo={ADDG_ENABLED ? () => handleAddClick('celo') : undefined} openCosts={costsTick} />
            </div>
            <RecentActivity history={shownHistory} ngnPerUsdt={liveNgnRate} limit={4} onSeeAll={() => setCurrentTab('history')} />
            </>
          ) : currentTab === 'cashout' ? (
            <>
              {trackerData && !pendingQuote ? (
                <CashOutTracker
                  autoEmail={signInEmail}
                  txHash={trackerData.txHash}
                  usdtReceived={trackerData.usdtReceived}
                  amountGSwapped={trackerData.amountGSwapped}
                  bankName={trackerData.bankName ?? ''}
                  accountNumber={trackerData.accountNumber ?? ''}
                  accountHolderName={trackerData.accountHolderName ?? ''}
                  ngnPerUsdt={trackerData.ngnPerUsdt}
                  initialOrder={trackerData.initialOrder ?? (trackerData.orderId ? { orderId: trackerData.orderId } : undefined)}
                  walletAddress={walletAddress ?? '0x0000000000000000000000000000000000000000'}
                  language={language}
                  onSettled={handleTrackerSettled}
                  onSendDeposit={sendDeposit}
                  onOrderClosed={handleOrderClosed}
                  depositSent={trackerData.depositSent}
                  startedAt={history.find((h) => h.kind !== 'onramp' && ((!!h.orderId && h.orderId === trackerData.orderId) || (!!h.txHash && h.txHash === trackerData.txHash)))?.timestamp ?? null}
                  onAgain={() => {
                    setPaidNotice(null);
                    setTrackerData(null);
                  }}
                  onDone={() => {
                    setTrackerData(null);
                    setCurrentTab('home');
                  }}
                  onCancel={() => {
                    // Remember the choice, or the unfinished-payout check finds the same dollars in the wallet a moment
                    // later and brings back "Finish your payout"
                    if (trackerData?.txHash) dismissSwap(trackerData.txHash);
                    if (pendingSwapResult) dismissSwap(pendingSwapResult.txHash);
                    // Clear all tracker state
                    setTrackerData(null);
                    setPendingSwapResult(null);
                    setPendingQuote(null);
                    clearPendingPayout();
                    // Clear ALL stale localStorage entries
                    {
                      safeStorage.removeItem('goodcash_active_tracker');
                      safeStorage.removeItem('goodcash_pending_payout');
                      safeStorage.removeItem('goodcash_pending_swap');
                    }
                    // Back to Home: going to the Cash out tab felt like the cancel had not worked
                    setCurrentTab('home');
                    setMobileView('home');
                  }}
                />
              ) : pendingSwapResult && !pendingQuote ? (
                <PendingPayoutCard
                  txHash={pendingSwapResult.txHash}
                  usdtReceived={pendingSwapResult.usdtReceived}
                  onRetry={handleFinishPendingPayout}
                  onCancel={() => {
                    if (pendingSwapResult) {
                      dismissSwap(pendingSwapResult.txHash);
                      setOkNotice(`Stopped. Your $${pendingSwapResult.usdtReceived.toFixed(2)} stays in your wallet as dollars.`);
                    }
                    // Clear all tracker state
                    setTrackerData(null);
                    setPendingSwapResult(null);
                    setPendingQuote(null);
                    clearPendingPayout();
                    // Clear ALL stale localStorage entries
                    {
                      safeStorage.removeItem('goodcash_active_tracker');
                      safeStorage.removeItem('goodcash_pending_payout');
                      safeStorage.removeItem('goodcash_pending_swap');
                    }
                    // Back to Home: going to the Cash out tab felt like the cancel had not worked
                    setCurrentTab('home');
                    setMobileView('home');
                  }}
                  errorMessage={swapError}
                  language={language}
                />
              ) : (
                <>
                <CashOutCard
                  balanceG={balanceG}
                  onInitiateCashOut={handleInitiateCashOut}
                  language={language}
                  activeCashOutAmount={activeCashOutAmount}
                  setActiveCashOutAmount={setActiveCashOutAmount}
                  savedBankDetails={savedBankDetails}
                  setSavedBankDetails={setSavedBankDetails}
                  ngnPerUsdt={liveNgnRate}
                  onPreviewUsdtChange={setPreviewUsdt}
                  onPreviewAmount={onPreviewAmount}
                  walletConnected={Boolean(walletAddress)}
                  onConnectWallet={handleConnectWallet}
                />
                </>
              )}
            </>
          ) : currentTab === 'history' ? (
            <HistoryCard
              history={shownHistory}
              onCashOutClick={() => setCurrentTab('cashout')}
              language={language}
              ngnPerUsdt={pendingQuote?.ngnPerUsdt ?? liveNgnRate}
              walletAddress={walletAddress}
            />
          ) : null}
        </div>

        {/* The tracker has its own Details card beside it, so the costs step aside for it */}
        {currentTab !== 'home' && !(currentTab === 'cashout' && trackerData && !pendingQuote) && (
        <aside className="gc-side">
          {currentTab === 'cashout' && (
            <>
              <div className="gc-card gc-cost gc-cash__costs">
                <h2 className="gc-trk__h">What it costs</h2>
                <div className="gc-row"><span>You cash out</span><span>{preview.g > 0 ? `${preview.g.toLocaleString('en-US')} G$` : '—'}</span></div>
                <div className="gc-row"><span>GoodDollar (10%)</span><span>{preview.g > 0 ? `${Math.floor(preview.g * 0.1).toLocaleString('en-US')} G$` : '—'}</span></div>
                {GOODCASH_FEE_PERCENT > 0 && (
                  <div className="gc-row"><span>GoodCash fee ({GOODCASH_FEE_PERCENT}%)</span><span>{preview.naira ? formatNaira(Math.max(1, (preview.naira * GOODCASH_FEE_PERCENT) / 100)) : '—'}</span></div>
                )}
                <div className="gc-row"><span>Network fee</span><span>{networkFee ? `₦${networkFee.celoUsd && liveNgnRate ? Math.max(1, Math.ceil(networkFee.feeCelo * networkFee.celoUsd * liveNgnRate)).toLocaleString('en-US') : '—'}` : 'checking…'}</span></div>
                <div className="gc-row gc-cash__total"><span>You'll receive</span><span>{preview.g > 0 && preview.naira ? formatNaira(preview.naira) : '—'}</span></div>
              </div>
              <div className="gc-card gc-cash__safe">
                <Icon name="shield" size={22} />
                <span>Nothing moves until you confirm.</span>
              </div>
            </>
          )}

          {currentTab === 'history' && (
            <>
              {walletAddress && !isDemoMode && <MilestonesRow wallet={walletAddress} />}
              <div className="gc-card gc-cost">
                <div className="gc-lab" style={{ marginBottom: '2px' }}>{t.yourTotals}</div>
                <div className="gc-row">
                  <span>{t.totalCashOuts}</span>
                  <span>{shownHistory.filter(isCashOut).length}</span>
                </div>
                <div className="gc-row">
                  <span>{t.totalGSwapped}</span>
                  <span>
                    {shownHistory.filter(isCashOut).reduce((sum, item) => sum + (item.amountInG || 0), 0).toLocaleString()} G$
                  </span>
                </div>
                <div className="gc-row">
                  <span>{t.totalNairaReceived}</span>
                  <span>
                    {(() => {
                      const total = shownHistory.filter(isCashOut).reduce((sum, item) => {
                        const naira = item.nairaAmount ?? (item.steps?.paidInNaira === 'completed' ? getHistoryNaira(item, pendingQuote?.ngnPerUsdt ?? liveNgnRate) ?? 0 : 0);
                        return sum + (Number.isFinite(naira) ? naira : 0);
                      }, 0);
                      return Number.isFinite(total) && total > 0 ? `₦${Math.round(total).toLocaleString()}` : '—';
                    })()}
                  </span>
                </div>
              </div>
              <div className="gc-card">
                <div className="gc-lab">{t.whatStatusesMean}</div>
                <div className="gc-st">
                  <b className="gc-st__num">1</b>
                  <span className="gc-sm"><b>Processing</b>: {t.statusOnItsWayExplanation.replace(/^[^:]*:\s*/, '')}</span>
                </div>
                <div className="gc-st">
                  <b className="gc-st__num">2</b>
                  <span className="gc-sm"><b>Paid</b>: {t.statusPaidExplanation.replace(/^[^:]*:\s*/, '')}</span>
                </div>
                <div className="gc-st">
                  <b className="gc-st__num">3</b>
                  <span className="gc-sm"><b>Sent</b>: G$ you sent to another wallet.</span>
                </div>
              </div>
              <div className="gc-card">
                <div className="gc-lab">{t.receiptsTitle}</div>
                <div className="gc-sm" style={{ marginTop: '4px' }}>
                  {t.receiptsExplanation}
                </div>
              </div>
            </>
          )}
        </aside>
        )}
        </>
        )}
      </main>

      {pendingQuote && (
        <ConfirmModal
          isOpen={true}
          onClose={() => { setPendingQuote(null); setPendingSwapResult(null); setConfirmStage(null); }}
          onConfirm={handleConfirmSwap}
          onRefresh={handleRefreshQuote}
          onRetryPayout={pendingSwapResult ? handleRetryPayout : undefined}
          quote={pendingQuote.quote}
          amountG={pendingQuote.amountG}
          slippageBps={pendingQuote.slippageBps}
          language={language}
          bankName={pendingQuote.bankName}
          accountNumber={pendingQuote.accountNumber}
          accountHolderName={pendingQuote.accountHolderName}
          ngnPerUsdt={pendingQuote.ngnPerUsdt}
          errorMessage={swapError}
          hasConfirmedSwap={!!pendingSwapResult}
          networkFee={networkFee}
          onFreeFee={freeFeeOn ? () => setFreeFeeOpen('review') : undefined}
          feeCovered={feeCovered}
          bonusOffer={bonusState === 'offer'}
        />
      )}

      <footer className="gc-dfoot mt-auto flex justify-between items-center w-full bg-white border-t-4 border-[#e1ddfe] px-6 py-4 text-xs">
        <span className="font-bold text-[#1c1434]">{t.footerText}</span>
        <div className="flex items-center gap-4">
          <a
            href={BLOCKSCOUT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#1c1434] hover:text-[#1c1434]/80 text-decoration-none font-bold"
          >
            {t.contractLinkText}
          </a>
          <span className="text-[#1c1434] font-bold">·</span>
          <a
            href="https://gooddollar.org"
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#1c1434] hover:text-[#1c1434]/80 text-decoration-none font-bold"
          >
            {t.goodDollarLinkText}
          </a>
          <span className="text-[#1c1434] font-bold">·</span>
          <a href="/about" target="_blank" rel="noopener noreferrer" className="text-[#1c1434] hover:text-[#1c1434]/80 text-decoration-none font-bold">About</a>
          <span className="text-[#1c1434] font-bold">·</span>
          <a href="/privacy" target="_blank" rel="noopener noreferrer" className="text-[#1c1434] hover:text-[#1c1434]/80 text-decoration-none font-bold">Privacy</a>
          <span className="text-[#1c1434] font-bold">·</span>
          <a href="/terms" target="_blank" rel="noopener noreferrer" className="text-[#1c1434] hover:text-[#1c1434]/80 text-decoration-none font-bold">Terms</a>
        </div>
      </footer>
      {/* ── End Desktop Layout ── */}
      </div>

      {/* ── Mobile Shell ── */}
      <div className={`gc--mobile-shell md:!hidden w-full bg-[#f5f4fd] relative${showWelcome ? ' gc--mobile-shell--welcome' : ''}`}>
        {/* Debug Panel - Only visible in development */}
        {isDemoMode && typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('debug') && (
          <div className="fixed bottom-24 right-2 z-[100] bg-black/80 text-white p-2 rounded-lg text-xs">
            <div className="font-bold mb-1">Debug Views:</div>
            <div className="flex flex-col gap-1">
              <button onClick={() => setMobileView('home')} className="bg-white/20 px-2 py-1 rounded hover:bg-white/30">Home</button>
              <button onClick={() => setMobileView('cashout')} className="bg-white/20 px-2 py-1 rounded hover:bg-white/30">Cash Out</button>
              <button onClick={() => setMobileView('review')} className="bg-white/20 px-2 py-1 rounded hover:bg-white/30">Review</button>
              <button onClick={() => setMobileView('processing')} className="bg-white/20 px-2 py-1 rounded hover:bg-white/30">Processing</button>
              <button onClick={() => setMobileView('success')} className="bg-white/20 px-2 py-1 rounded hover:bg-white/30">Success</button>
            </div>
          </div>
        )}
        
        {mobileView === 'cashout' ? (
          <MobileCashOut
            balanceG={balanceG}
            ngnPerUsdt={liveNgnRate ?? (IS_DEMO_MODE ? 1452.6 : null)}
            payoutPaused={!IS_DEMO_MODE && liveNgnRate === null && ngnRateFailed}
            onRetryPrice={() => setNgnRateTick((n) => n + 1)}
            onClose={() => setMobileView('home')}
            onReview={async function review(amountG: number, nairaEstimate: number | null): Promise<void> {
              if (needsVerifying(() => void review(amountG, nairaEstimate), 'cashout')) return;
              // Create quote (live on-chain prices in production) and go to the review view
              let quote: QuoteResult;
              try {
                const amountWei = gToWei(amountG);
                quote = LIVE_QUOTES ? await getLiveNetQuote(amountWei) : getNetQuote({ amountIn: amountWei });
                if (LIVE_QUOTES && Number(quote.usdtOut) / 1e6 < MIN_NET_USDT_REQUIRED) {
                  setWalletMessage(`Minimum cash out is ${getMinimumCashOutG().toLocaleString()} G$.`);
                  return;
                }
              } catch {
                setWalletMessage("We couldn't get a live price right now. Please try again.");
                return;
              }
              setPendingQuote({
                quote,
                amountG,
                slippageBps: 100, // 1% default slippage
                // The plain price per dollar: the fees come off once, in nairaFromUsdt
                ngnPerUsdt: nairaEstimate ? liveNgnRate ?? (IS_DEMO_MODE ? 1452.6 : null) : null,
              });
              setMobileView('review');
            }}
          />
        ) : mobileView === 'review' ? (
          <MobileReviewView
            amountG={pendingQuote?.amountG ?? null}
            nairaEstimate={
              pendingQuote?.quote && pendingQuote.ngnPerUsdt
                ? nairaFromUsdt(Number(pendingQuote.quote.usdtOut) / 1e6, pendingQuote.ngnPerUsdt)
                : null
            }
            usdtEstimate={pendingQuote?.quote ? Number(pendingQuote.quote.usdtOut) / 1e6 : null}
            usdtMin={pendingQuote?.quote ? Number(computeOneTapMinOut(pendingQuote.quote)) / 1e6 : null}
            oneTap={ONE_TAP_ENABLED}
            networkFee={networkFee}
            onFreeFee={freeFeeOn ? () => setFreeFeeOpen('review') : undefined}
            feeCovered={feeCovered}
            bonusOffer={bonusState === 'offer'}
            ngnPerUsd={pendingQuote?.ngnPerUsdt ?? liveNgnRate}
            onBack={() => setMobileView('cashout')}
            onConfirm={async () => {
              try {
                await handleConfirmSwap();
                setMobileView('processing');
              } catch {
                // error text is already in swapError and shown on the review screen
              }
            }}
            errorMessage={swapError}
            activeCashOutAmount={activeCashOutAmount}
            setActiveCashOutAmount={setActiveCashOutAmount}
            savedBankDetails={savedBankDetails}
            setSavedBankDetails={setSavedBankDetails}

            onBankSaved={(b) =>
              setPendingQuote((prev) =>
                prev
                  ? {
                      ...prev,
                      bankName: b?.bankName,
                      bankCode: b?.bankCode,
                      accountNumber: b?.accountNumber,
                      accountHolderName: b?.accountName,
                    }
                  : prev
              )
            }
          />
        ) : mobileView === 'processing' && trackerData && (!trackerData.initialOrder || !isPaidOutStatus(trackerData.initialOrder.status)) ? (
          <div className="gc fixed inset-0 z-40 overflow-y-auto">
            <div className="gc-col" style={{ padding: '14px 14px 40px' }}>
              <button
                type="button"
                className="gc-pill gc-pill--white gc-hit"
                onClick={() => setMobileView('home')}
                style={{ alignSelf: 'flex-start' }}
              >
                ← Back to home
              </button>
              <CashOutTracker
                autoEmail={signInEmail}
                txHash={trackerData.txHash}
                usdtReceived={trackerData.usdtReceived}
                amountGSwapped={trackerData.amountGSwapped}
                bankName={trackerData.bankName ?? ''}
                accountNumber={trackerData.accountNumber ?? ''}
                accountHolderName={trackerData.accountHolderName ?? ''}
                ngnPerUsdt={trackerData.ngnPerUsdt}
                initialOrder={trackerData.initialOrder ?? (trackerData.orderId ? { orderId: trackerData.orderId } : undefined)}
                walletAddress={walletAddress ?? '0x0000000000000000000000000000000000000000'}
                language={language}
                onSettled={handleTrackerSettled}
                onSendDeposit={sendDeposit}
                onOrderClosed={handleOrderClosed}
                depositSent={trackerData.depositSent}
                onDone={() => {
                  setTrackerData(null);
                  setPendingQuote(null);
                  setMobileView('home');
                }}
              />
            </div>
          </div>
        ) : mobileView === 'processing' ? (
          <MobileProcessingView
            amountG={pendingQuote?.amountG ?? trackerData?.amountGSwapped ?? null}
            nairaEstimate={
              pendingQuote?.quote && pendingQuote.ngnPerUsdt
                ? nairaFromUsdt(Number(pendingQuote.quote.usdtOut) / 1e6, pendingQuote.ngnPerUsdt)
                : trackerData?.ngnPerUsdt
                ? nairaFromUsdt(trackerData.usdtReceived, trackerData.ngnPerUsdt)
                : null
            }
            usdtEstimate={pendingQuote?.quote ? Number(pendingQuote.quote.usdtOut) / 1e6 : trackerData?.usdtReceived ?? null}
            txHash={trackerData?.txHash}
            onClose={() => setMobileView('home')}
            onBackToHome={() => setMobileView('home')}
          />
        ) : mobileView === 'success' ? (
          <MobileSuccessView
            nairaEstimate={
              paidNaira() ??
              (pendingQuote?.quote && pendingQuote.ngnPerUsdt
                ? nairaFromUsdt(Number(pendingQuote.quote.usdtOut) / 1e6, pendingQuote.ngnPerUsdt)
                : null)
            }
            onClose={() => {
              setTrackerData(null);
              setPendingQuote(null);
              setMobileView('home');
            }}
            onViewTransaction={() => {
              if (trackerData?.txHash) window.open(`https://celo.blockscout.com/tx/${trackerData.txHash}`, '_blank', 'noopener,noreferrer');
            }}
          />
        ) : mobileView === 'finish' && pendingSwapResult ? (
          <div className="gc fixed inset-0 z-40 overflow-y-auto">
            <div className="gc-col" style={{ padding: '14px 14px 40px' }}>
              <button
                type="button"
                className="gc-pill gc-pill--white gc-hit"
                onClick={() => setMobileView('home')}
                style={{ alignSelf: 'flex-start' }}
              >
                ← Back to home
              </button>
              <PendingPayoutCard
                txHash={pendingSwapResult.txHash}
                usdtReceived={pendingSwapResult.usdtReceived}
                onRetry={handleFinishPendingPayout}
                onCancel={() => {
                  dismissSwap(pendingSwapResult.txHash);
                  setOkNotice(`Stopped. Your $${pendingSwapResult.usdtReceived.toFixed(2)} stays in your wallet as dollars.`);
                  setPendingSwapResult(null);
                  clearPendingPayout();
                  setMobileView('home');
                }}
                errorMessage={swapError}
                language={language}
              />
            </div>
          </div>
        ) : mobileView === 'history' ? (
          <MobileHistoryView
            history={shownHistory}
            ngnPerUsdt={liveNgnRate}
            walletAddress={walletAddress}
            onClose={() => setMobileView('home')}
            onNavigate={(tab) => setMobileView(tab)}
          />
        ) : showWelcome ? (
          <WelcomeScreen variant="phone" {...welcomeProps} />
        ) : opening ? (
          openingShownAt !== null ? <OpeningWallet variant="phone" address={lastWalletAtStart} /> : <div className="gc-open" />
        ) : (
          <>
            {/* Phone Home: the balance on full-width purple sand (wallet and help at its top), then the round buttons */}
            <div className="gc-col">
              <ReadinessCard
                variant="phoneHero"
                topBar={
                  <>
                    <button
                      type="button"
                      className="gc-phero__wallet gc-hit"
                      onClick={walletAddress ? () => setWalletSheetOpen(true) : () => void handleConnectWallet()}
                    >
                      {walletAddress && profile ? (
                        <span className="gc-phero__avatar gc-phero__avatar--img"><Avatar index={profile.avatar} size={30} /></span>
                      ) : (
                        <span className="gc-phero__avatar"><Icon name="user" size={18} /></span>
                      )}
                      {walletAddress ? <>{profile ? `@${profile.name}` : walletAddress.slice(0, 6) + '…' + walletAddress.slice(-4)}<Icon name="chevronDown" size={16} /></> : 'Connect wallet'}
                    </button>
                    <button type="button" className="gc-phero__help gc-hit" aria-label="Help" onClick={() => setMoreTick((n) => n + 1)}>
                      <Icon name="question" size={22} />
                    </button>
                  </>
                }
                balanceG={balanceG}
                dailyClaimG={123.48}
                onCashOutClick={() => setMobileView('cashout')}
                onAddClick={ADDG_ENABLED ? () => handleAddClick() : undefined}
                onSendClick={walletAddress && !isDemoMode ? () => { setSendTab('send'); setSendOpen(true); } : undefined}
                onRequestClick={walletAddress && !isDemoMode && profile ? () => { setSendTab('ask'); setSendOpen(true); } : undefined}
                onClaimClick={claimCard && claimShown ? goToClaim : undefined}
                onHistoryClick={() => setMobileView('history')}
                language={language}
                isStale={balanceIsStale}
                ngnPerUsdt={liveNgnRate}
                celoShort={celoShort}
                onFreeFee={freeFeeOn ? () => setFreeFeeOpen('home') : undefined}
                onAddCelo={ADDG_ENABLED && !isDemoMode ? () => handleAddClick('celo') : undefined}
                onSeeCosts={() => setCostsTick((n) => n + 1)}
              />
              <BonusRow state={bonusState} onCashOut={() => { setCurrentTab('cashout'); setMobileView('cashout'); }} />
              {strip}
              {inviteCard}
              <HomeLinks part="phoneInvite" language={language} wallet={walletAddress} onAddCelo={ADDG_ENABLED ? () => handleAddClick('celo') : undefined} />
              {wrappedCard}
              {claimCard}
              {firstBonusRow}
              {goalCard}
              {showFaster && <GetFasterCard onOpen={() => setFasterOpen(true)} />}
              <RecentActivity history={shownHistory} ngnPerUsdt={liveNgnRate} limit={3} title="Recent" onSeeAll={() => setMobileView('history')} />
              <HomeLinks language={language} wallet={walletAddress} onAddCelo={ADDG_ENABLED ? () => handleAddClick('celo') : undefined} openCosts={costsTick} openMore={moreTick} />
{/* About, Privacy and Terms are in the More sheet on phones (and in the footer on desktop) */}
            </div>

            {/* Bottom Navigation */}
            <MobileBottomNav active={mobileView === 'home' ? 'home' : 'history'} onNavigate={(tab) => setMobileView(tab)} />
          </>
        )}
      </div>
    </div>
  );
}

export default App;