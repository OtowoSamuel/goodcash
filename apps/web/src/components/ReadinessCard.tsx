import { nairaFromUsdt } from '../lib/units';
import React, { useEffect, useState } from 'react';
import type { Language } from '../lib/i18n';
import { getTranslations } from '../lib/i18n';
import { getCashoutRate, getMinimumCashOutG } from '../lib/rate';
import type { SwapHistoryItem } from './HistoryCard';
import { SandDunes } from './SandDunes';
import { Icon } from './Icon';
import { Modal } from './Modal';
import { timeUntil } from '../lib/claim';

// Hide balance: one choice for every balance on screen (phone and both desktop cards), remembered on this device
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
function useHiddenBalance(): [boolean, () => void] {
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

interface ReadinessCardProps {
  balanceG: number;
  dailyClaimG?: number;
  onCashOutClick: () => void;
  /** Opens the naira-to-G$ screen. The button shows only when this is given. */
  onAddClick?: () => void;
  language: Language;
  isLoading?: boolean;
  isStale?: boolean;
  ngnPerUsdt?: number | null;
  /** Most recent history items for the "Last cash out" card (mobile). */
  history?: SwapHistoryItem[];
  /** Called when the user taps the Last cash out card. */
  onLastCashOutClick?: () => void;
  /**
   * The wallet is short of CELO for the network fee (G$ cannot pay it). The cash-out button then helps them add it,
   * instead of looking ready and failing later.
   */
  celoShort?: { needCelo: number; haveCelo: number; celoUsd: number | null } | null;
  /** Opens adding CELO with naira */
  onAddCelo?: () => void;
  /** Opens "What it costs" */
  onSeeCosts?: () => void;
  /**
   * `phone` (default): the sand balance card and its buttons. Desktop splits it in two: `deskBalance` is the balance on
   * the page with its actions as pills, `deskCard` is the GoodCash card on sand that shows where you stand.
   */
  variant?: 'phone' | 'phoneHero' | 'deskBalance' | 'deskCard';
  /** `phoneHero`: what sits at the top of the sand (wallet and help buttons) */
  topBar?: React.ReactNode;
  /** `phoneHero`: the Claim round button; it shows only when given */
  onClaimClick?: () => void;
  /** `phoneHero`: the History round button; it shows only when given */
  onHistoryClick?: () => void;
  /** `phoneHero`: when the next free G$ opens (today's is claimed); the Claim button then shows the countdown */
  claimNextAt?: number | null;
}

function formatG(amount: number): string {
  return amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatNaira(naira: number): string {
  return '₦' + Math.round(naira).toLocaleString();
}

function formatDateShort(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' ›';
}

export const ReadinessCard: React.FC<ReadinessCardProps> = ({
  balanceG,
  dailyClaimG = 0,
  onCashOutClick,
  onAddClick,
  isStale = false,
  ngnPerUsdt = null,
  history = [],
  onLastCashOutClick,
  celoShort = null,
  onAddCelo,
  onSeeCosts,
  variant = 'phone',
  topBar,
  onClaimClick,
  onHistoryClick,
  claimNextAt = null,
}) => {
  const t = getTranslations('en');
  const rate = getCashoutRate(balanceG, dailyClaimG, ngnPerUsdt);
  // With an empty wallet the per-G$ price is unknown, so count down from the minimum itself
  const gToGo = Math.max(rate.remainingG, getMinimumCashOutG() - balanceG, 0);
  const minimumReached = rate.minimumReached;

  // Naira display helpers
  const nairaStr = rate.rateUnavailable
    ? t.nairaUnavailable
    : formatNaira(rate.netNaira);


  // Last cash out from history
  const lastCashOut = history.length > 0 ? history[0] : null;

  // Enough G$ but not enough CELO for the network fee: say so on the card and the button, not only in a banner
  const needsCelo = minimumReached && !!celoShort;
  const missingCelo = celoShort ? Math.max(0, celoShort.needCelo - celoShort.haveCelo) : 0;
  const feeNaira =
    celoShort?.celoUsd && ngnPerUsdt ? Math.max(10, Math.ceil((missingCelo * celoShort.celoUsd * ngnPerUsdt) / 10) * 10) : null;
  const [hidden, toggleHidden] = useHiddenBalance();
  const [explainOpen, setExplainOpen] = useState(false);
  // The Claim button counts down to the next free G$; it ticks every 30 seconds while waiting
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!claimNextAt) return;
    setNow(Date.now());
    const iv = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(iv);
  }, [claimNextAt]);
  const claimWaiting = !!claimNextAt && claimNextAt > now;

  const statusKind = needsCelo ? 'warn' : minimumReached ? 'ok' : 'wait';
  const statusText = needsCelo
    ? `Almost there. You need a small CELO fee${feeNaira ? ` (₦${feeNaira.toLocaleString('en-US')} at today's rate)` : ''}.`
    : minimumReached
      ? t.readyToCashOutShort
      : hidden
        // "X G$ to go" would give the balance away (minimum minus balance), so say only where cash out opens
        ? t.cashOutOpensAt.replace('{n}', getMinimumCashOutG().toLocaleString())
        : t.gToGo.replace('{n}', Math.ceil(gToGo).toLocaleString());

  // ── Phone Home: the balance on full-width purple sand, then round buttons for the four things people do ──
  if (variant === 'phoneHero') {
    const [whole, frac] = formatG(balanceG).split('.');
    // Below the minimum, Cash out explains itself here instead of leading to a screen that cannot finish
    const cashOutAction = needsCelo ? onAddCelo : minimumReached ? onCashOutClick : () => setExplainOpen(true);
    return (
      <>
        <section className="gc-phero" aria-label={t.yourBalance}>
          <SandDunes />
          {topBar && <div className="gc-phero__top">{topBar}</div>}
          <div className="gc-phero__body">
            <div className="gc-dbal__lab gc-phero__lab">
              {t.yourBalance}
              <button
                type="button"
                className="gc-dbal__eye gc-hit"
                aria-label={hidden ? 'Show balance' : 'Hide balance'}
                aria-pressed={hidden}
                onClick={toggleHidden}
              >
                <Icon name={hidden ? 'eyeSlash' : 'eye'} size={18} />
              </button>
            </div>
            <div className="gc-phero__amount">
              {hidden ? '••••••' : (
                <>
                  {whole}
                  <span className="gc-dbal__frac">.{frac}</span>
                  <span className="gc-phero__unit">G$</span>
                </>
              )}
            </div>
            <div className="gc-phero__naira">
              {hidden ? 'Worth ₦••• after fees' : t.aboutNairaAfterFees.replace('{naira}', nairaStr)}
              {onSeeCosts && (
                <button type="button" className="gc-linkbtn gc-hit" onClick={onSeeCosts}>
                  See breakdown
                </button>
              )}
            </div>
            <div className="gc-phero__status">
              <span className={`gc-status__dot gc-status__dot--${statusKind}`} aria-hidden="true" />
              <span>{statusText}</span>
            </div>
            {isStale && <div className="gc-sm gc-phero__stale">Balance refresh pending</div>}
          </div>
        </section>

        <nav className="gc-pactions" aria-label="Quick actions">
          <button type="button" className="gc-pact gc-hit" onClick={cashOutAction} disabled={needsCelo && !onAddCelo}>
            <span className="gc-pact__icon"><Icon name="cashOut" size={24} /></span>
            <span>{needsCelo ? 'Add CELO' : t.cashOut}</span>
          </button>
          {onAddClick && (
            <button type="button" className="gc-pact gc-hit" onClick={onAddClick}>
              <span className="gc-pact__icon"><Icon name="plus" size={24} /></span>
              <span>Add G$</span>
            </button>
          )}
          {onClaimClick && (
            <button
              type="button"
              className={`gc-pact gc-hit${claimWaiting ? ' gc-pact--wait' : ''}`}
              onClick={onClaimClick}
              aria-label={claimWaiting ? `Next free G$ in ${timeUntil(claimNextAt as number, now)}` : undefined}
            >
              <span className="gc-pact__icon"><Icon name="gift" size={24} /></span>
              <span>{claimWaiting ? `In ${timeUntil(claimNextAt as number, now)}` : 'Claim'}</span>
            </button>
          )}
          {onHistoryClick && (
            <button type="button" className="gc-pact gc-hit" onClick={onHistoryClick}>
              <span className="gc-pact__icon"><Icon name="history" size={24} /></span>
              <span>History</span>
            </button>
          )}
        </nav>

        {explainOpen && (
          <Modal
            label="When cash out opens"
            title={t.cashOutOpensAt.replace('{n}', getMinimumCashOutG().toLocaleString())}
            onClose={() => setExplainOpen(false)}
            z={70}
            tone="white"
            footer={
              <div className="gc-explain__actions">
                {onClaimClick && (
                  <button
                    type="button"
                    className="gc-btn gc-hit"
                    onClick={() => {
                      setExplainOpen(false);
                      onClaimClick();
                    }}
                  >
                    Claim free G$
                  </button>
                )}
                <button type="button" className="gc-btn gc-btn--white gc-hit" onClick={() => setExplainOpen(false)}>
                  Close
                </button>
              </div>
            }
          >
            <p className="gc-explain__text">
              You have {formatG(balanceG)} G$. You need {Math.ceil(gToGo).toLocaleString()} G$ more to cash out.
            </p>
            <p className="gc-explain__text">Claim your free G$ every day to get there.</p>
          </Modal>
        )}
      </>
    );
  }

  // ── Desktop: the GoodCash card on purple sand, carrying where you stand ──
  if (variant === 'deskCard') {
    return (
      <div className="gc-dcard">
        <SandDunes />
        <div className="gc-dcard__status">
          <span className={`gc-status__dot gc-status__dot--${statusKind}`} aria-hidden="true" />
          <span>{statusText}</span>
        </div>
        <div className="gc-dcard__brand" aria-hidden="true">GoodCash</div>
      </div>
    );
  }

  // ── Desktop: the balance on the page, with its actions as pills ──
  if (variant === 'deskBalance') {
    const [whole, frac] = formatG(balanceG).split('.');
    return (
      <section className="gc-dbal" aria-label={t.yourBalance}>
        <SandDunes />
        <div className="gc-dbal__lab">
          {t.yourBalance}
          <button
            type="button"
            className="gc-dbal__eye gc-hit"
            aria-label={hidden ? 'Show balance' : 'Hide balance'}
            aria-pressed={hidden}
            onClick={toggleHidden}
          >
            <Icon name={hidden ? 'eyeSlash' : 'eye'} size={18} />
          </button>
        </div>
        <div className="gc-dbal__amount">
          {hidden ? '••••••' : (
            <>
              {whole}
              <span className="gc-dbal__frac">.{frac}</span>
              <span className="gc-dbal__unit">G$</span>
            </>
          )}
        </div>
        <div className="gc-dbal__naira">
          {hidden ? 'Worth ₦••• after fees' : t.aboutNairaAfterFees.replace('{naira}', nairaStr)}
          {onSeeCosts && (
            <button type="button" className="gc-linkbtn gc-hit" onClick={onSeeCosts}>
              See breakdown
            </button>
          )}
        </div>
        {/* Where you stand, under the balance (as on the phone), so a long message never covers the number */}
        <div className="gc-dbal__status">
          <span className={`gc-status__dot gc-status__dot--${statusKind}`} aria-hidden="true" />
          <span>{statusText}</span>
        </div>
        {needsCelo && <div className="gc-help gc-dbal__help">Smallest top-up is ₦1,000. What's left stays in your wallet for next time.</div>}
        <div className="gc-dbal__actions">
          {needsCelo ? (
            <button type="button" onClick={onAddCelo} disabled={!onAddCelo} className={`gc-btn gc-hit gc-dbal__main${onAddCelo ? '' : ' gc-btn--dis'}`}>
              <Icon name="plus" size={20} />
              Add CELO to cash out
            </button>
          ) : minimumReached ? (
            <button type="button" onClick={onCashOutClick} className="gc-btn gc-hit gc-dbal__main">
              <Icon name="cashOut" size={20} />
              {t.cashOut}
            </button>
          ) : (
            <button type="button" disabled className="gc-btn gc-btn--dis gc-hit gc-dbal__main">
              {t.cashOutOpensAt.replace('{n}', getMinimumCashOutG().toLocaleString())}
            </button>
          )}
          {onAddClick && (
            <button type="button" onClick={onAddClick} className="gc-btn gc-btn--white gc-hit gc-dbal__main">
              <Icon name="plus" size={20} />
              Buy G$ or CELO with naira
            </button>
          )}
        </div>
        {isStale && <div className="gc-sm gc-dbal__stale">Balance refresh pending</div>}
      </section>
    );
  }

  return (
    <>
      {/* ── Balance card ────────────────────────────────────────────── */}
      <div className="gc-card gc-card--sand">
        {/* The balance sits on the purple sand */}
        <div className="gc-sand">
          <SandDunes />
          <div className="gc-sand__content">
            <div className="gc-lab">{t.yourBalance}</div>
            {/* Long balances get a smaller size so they always fit on one line */}
            <div className={`gc-big gc-big--home-desktop gc-big--balance${formatG(balanceG).length >= 12 ? ' gc-big--xlong' : formatG(balanceG).length >= 9 ? ' gc-big--long' : ''}`}>{formatG(balanceG)}</div>
            <div className="gc-naira">
              {t.aboutNairaAfterFees.replace('{naira}', nairaStr)}
            </div>
            {onSeeCosts && (
              <button type="button" className="gc-linkbtn gc-hit gc-see" onClick={onSeeCosts}>
                See breakdown
              </button>
            )}
          </div>
        </div>
        {/* One status row with a dot (no progress bar or percent badge: they repeated this and could contradict it) */}
        <div className="gc-status gc-sand__foot">
          <span className={`gc-status__dot gc-status__dot--${needsCelo ? 'warn' : minimumReached ? 'ok' : 'wait'}`} aria-hidden="true" />
          <span>
            {needsCelo
              ? `Almost there. You need a small CELO fee${feeNaira ? ` (₦${feeNaira.toLocaleString('en-US')} at today's rate)` : ''}.`
              : minimumReached
                ? t.readyToCashOutShort
                : t.gToGo.replace('{n}', Math.ceil(gToGo).toLocaleString())}
          </span>
        </div>
      </div>

      {/* ── Last cash out (mobile only) ─────────────────────────────── */}
      {lastCashOut && (
        <div
          className="gc-card gc-mobile-only"
          onClick={onLastCashOutClick}
          style={{ cursor: onLastCashOutClick ? 'pointer' : 'default' }}
        >
          <div className="gc-row">
            <div>
              <div className="gc-lab">{t.lastCashOut}</div>
              <div className="gc-sm" style={{ marginTop: '2px' }}>
                {lastCashOut.amountInG.toLocaleString()} G$ → ₦{Math.round(nairaFromUsdt(lastCashOut.amountOutUsdt || 0, ngnPerUsdt || 0)).toLocaleString()}
              </div>
            </div>
            <span className="gc-sm">{formatDateShort(lastCashOut.timestamp)}</span>
          </div>
        </div>
      )}

      {/* ── Main button ─────────────────────────────────────────────── */}
      {needsCelo ? (
        <>
          <button type="button" onClick={onAddCelo} disabled={!onAddCelo} className={`gc-btn gc-hit w-full${onAddCelo ? '' : ' gc-btn--dis'}`}>
            Add CELO to cash out
          </button>
          {/* Desktop only: on phones this detail waits for the next screen, to keep Home calm */}
          <div className="gc-help gc-only-desk">Smallest top-up is ₦1,000. What's left stays in your wallet for next time.</div>
        </>
      ) : minimumReached ? (
        <button type="button" onClick={onCashOutClick} className="gc-btn gc-hit w-full">
          {t.cashOut}
        </button>
      ) : (
        <button type="button" disabled className="gc-btn gc-btn--dis gc-hit w-full">
          {t.cashOutOpensAt.replace('{n}', getMinimumCashOutG().toLocaleString())}
        </button>
      )}
      {onAddClick && (
        <button type="button" onClick={onAddClick} className="gc-btn gc-btn--white gc-hit w-full gc-buy-btn">
          Buy G$ or CELO with naira
        </button>
      )}

      {isStale && (
        <div className="gc-sm" style={{ textAlign: 'center', marginTop: '8px', color: 'var(--gc-mute, #6b6585)' }}>
          Balance refresh pending
        </div>
      )}
    </>
  );
};
