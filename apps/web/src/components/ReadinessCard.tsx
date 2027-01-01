import { nairaFromUsdt } from '../lib/units';
import React, { useState } from 'react';
import type { Language } from '../lib/i18n';
import { getTranslations } from '../lib/i18n';
import { getCashoutRate, getMinimumCashOutG } from '../lib/rate';
import type { SwapHistoryItem } from './HistoryCard';
import { SandDunes } from './SandDunes';
import { Icon } from './Icon';
import { Modal } from './Modal';
import { useHiddenBalance } from '../lib/hiddenBalance';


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
  /** Cash Out Week: GoodCash pays the network fee. When set and CELO is short, Cash out opens this instead of Add CELO */
  onFreeFee?: () => void;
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
  /** Opens Send G$ to another wallet (board "Send on the home screen", 20 Dec 2026). The button shows only when given */
  onSendClick?: () => void;
  /** `phoneHero`: where "Claim free G$" in the cash out explanation goes (the free G$ card); left out hides it */
  onClaimClick?: () => void;
  /** `phoneHero`: the History round button; it shows only when given */
  onHistoryClick?: () => void;
  /** Opens Send on its Request tab. When given, the phone's round buttons are Cash out, Add G$, Send, Request (History
   *  is in the bottom menu), as in Nigerian money apps (board "GoodCash words and screens", 26 Dec 2026) */
  onRequestClick?: () => void;
  /** `phoneHero`: shown between the balance and the round buttons (the "You have enough" card) */
  afterBalance?: React.ReactNode;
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
  onFreeFee,
  onAddCelo,
  onSeeCosts,
  variant = 'phone',
  topBar,
  onSendClick,
  onClaimClick,
  onHistoryClick,
  onRequestClick,
  afterBalance,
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
  // The naira they can get once there is enough, and what is missing before that (board "simple screens", phone and laptop)
  const canGet = hidden ? 'You can get ₦•••' : rate.rateUnavailable ? "Checking today's price" : `You can get ${nairaStr}`;
  // How far to the smallest cash out, as a bar under the words (goal-gradient: people speed up as the end comes into
  // view). Not at 0 G$ (an empty bar only discourages), not once it is reached, not when the balance is hidden.
  const minG = getMinimumCashOutG();
  const showBar = !hidden && !minimumReached && balanceG > 0 && balanceG < minG;
  const barPct = Math.max(4, Math.min(100, Math.round((balanceG / minG) * 100)));
  const progressBar = showBar ? (
    <div className="gc-prog" role="progressbar" aria-label="Towards your first cash out" aria-valuemin={0} aria-valuemax={minG} aria-valuenow={Math.floor(balanceG)} aria-valuetext={`${Math.floor(balanceG).toLocaleString()} of ${minG.toLocaleString()} G$`}>
      <span className="gc-prog__fill" style={{ width: `${barPct}%` }} />
    </div>
  ) : null;
  const [explainOpen, setExplainOpen] = useState(false);

  const statusKind = needsCelo ? 'warn' : minimumReached ? 'ok' : 'wait';
  const freeFee = needsCelo && !!onFreeFee;
  const celoText = freeFee
    ? 'Almost there. We pay your network fee.'
    : `Almost there. Add a little CELO${feeNaira ? ` (₦${feeNaira.toLocaleString('en-US')})` : ''} for the fee.`;
  const statusText = needsCelo
    ? celoText
    : minimumReached
      ? t.readyToCashOutShort
      : hidden
        // "X G$ to go" would give the balance away (minimum minus balance), so say only where cash out opens
        ? t.cashOutOpensAt.replace('{n}', getMinimumCashOutG().toLocaleString())
        : t.gToGo.replace('{n}', Math.ceil(gToGo).toLocaleString());

  const needText = hidden ? statusText : `Get ${Math.ceil(gToGo).toLocaleString('en-US')} G$ more to cash out`;

  // ── Phone Home: the balance on full-width purple sand, then round buttons for the four things people do ──
  if (variant === 'phoneHero') {
    const whole = Math.floor(balanceG).toLocaleString('en-US');
    // Below the minimum, Cash out explains itself here instead of leading to a screen that cannot finish
    const cashOutAction = freeFee ? onFreeFee : needsCelo ? onAddCelo : minimumReached ? onCashOutClick : () => setExplainOpen(true);
    return (
      <>
        <section className="gc-phero" aria-label={t.yourBalance}>
          <SandDunes />
          {topBar && <div className="gc-phero__top">{topBar}</div>}
          <div className="gc-phero__body">
            <div className="gc-dbal__lab gc-phero__lab">
              You have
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
            <div className={`gc-phero__amount${whole.length >= 9 ? ' gc-phero__amount--long' : ''}`}>
              {hidden ? '••••••' : (
                <>
                  {whole}
                  <span className="gc-phero__unit">G$</span>
                </>
              )}
            </div>
            {/* Enough to cash out: the naira they can get. Not yet: a bar and what is missing (board "simple screens") */}
            {minimumReached ? (
              <>
                <div className="gc-phero__naira">
                  <Icon name="bank" size={20} />
                  {canGet}
                </div>
                {needsCelo && (
                  <div className="gc-phero__status">
                    <span className={`gc-status__dot gc-status__dot--${statusKind}`} aria-hidden="true" />
                    <span>{statusText}</span>
                  </div>
                )}
              </>
            ) : (
              <>
                {progressBar}
                <div className="gc-phero__need">{needText}</div>
              </>
            )}
            {isStale && <div className="gc-sm gc-phero__stale">Updating…</div>}
          </div>
        </section>

        {afterBalance}
        <nav className="gc-pactions" aria-label="Quick actions">
          <button type="button" className="gc-pact gc-pact--main gc-hit" onClick={cashOutAction} disabled={needsCelo && !freeFee && !onAddCelo}>
            <span className="gc-pact__icon"><Icon name="cashOut" size={24} /></span>
            <span>{needsCelo && !freeFee ? 'Add CELO' : t.cashOut}</span>
          </button>
          {onAddClick && (
            <button type="button" className="gc-pact gc-hit" onClick={onAddClick}>
              <span className="gc-pact__icon"><Icon name="plus" size={24} /></span>
              <span>Add G$</span>
            </button>
          )}
          {onSendClick && (
            <button type="button" className="gc-pact gc-hit" onClick={onSendClick}>
              <span className="gc-pact__icon"><Icon name="send" size={24} /></span>
              <span>Send</span>
            </button>
          )}
          {onRequestClick && (
            <button type="button" className="gc-pact gc-hit" onClick={onRequestClick}>
              <span className="gc-pact__icon"><Icon name="request" size={24} /></span>
              <span>Request</span>
            </button>
          )}
          {onHistoryClick && !onRequestClick && (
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
    const whole = Math.floor(balanceG).toLocaleString('en-US');
    return (
      <section className="gc-dbal" aria-label={t.yourBalance}>
        <SandDunes />
        <div className="gc-dbal__lab">
          You have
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
        <div className={`gc-dbal__amount${whole.length >= 9 ? ' gc-dbal__amount--long' : ''}`}>
          {hidden ? '••••••' : (
            <>
              {whole}
              <span className="gc-dbal__unit">G$</span>
            </>
          )}
        </div>
        {/* The same as the phone: the naira they can get, or a bar and what is missing */}
        {minimumReached ? (
          <>
            <div className="gc-dbal__naira">
              <Icon name="bank" size={20} />
              {canGet}
            </div>
            {needsCelo && (
              <div className="gc-dbal__status">
                <span className={`gc-status__dot gc-status__dot--${statusKind}`} aria-hidden="true" />
                <span>{statusText}</span>
              </div>
            )}
          </>
        ) : (
          <>
            {progressBar}
            <div className="gc-dbal__need">{needText}</div>
          </>
        )}
        {needsCelo && !freeFee && <div className="gc-help gc-dbal__help">Smallest top-up is ₦1,000. The rest stays in your wallet.</div>}
        <div className="gc-dbal__actions">
          {freeFee ? (
            <button type="button" onClick={onFreeFee} className="gc-btn gc-hit gc-dbal__main gc-dbal__main--pu">
              <Icon name="cashOut" size={20} />
              {t.cashOut}
            </button>
          ) : needsCelo ? (
            <button type="button" onClick={onAddCelo} disabled={!onAddCelo} className={`gc-btn gc-hit gc-dbal__main${onAddCelo ? '' : ' gc-btn--dis'}`}>
              <Icon name="plus" size={20} />
              Add CELO to cash out
            </button>
          ) : minimumReached ? (
            <button type="button" onClick={onCashOutClick} className="gc-btn gc-hit gc-dbal__main gc-dbal__main--pu">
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
              Add G$
            </button>
          )}
          {onSendClick && (
            <button type="button" onClick={onSendClick} className="gc-btn gc-btn--white gc-hit gc-dbal__main">
              <Icon name="send" size={20} />
              Send
            </button>
          )}
        </div>
        {isStale && <div className="gc-sm gc-dbal__stale">Updating…</div>}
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
          </div>
        </div>
        {/* One status row with a dot (no progress bar or percent badge: they repeated this and could contradict it) */}
        <div className="gc-status gc-sand__foot">
          <span className={`gc-status__dot gc-status__dot--${needsCelo ? 'warn' : minimumReached ? 'ok' : 'wait'}`} aria-hidden="true" />
          <span>
            {needsCelo
              ? celoText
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
      {freeFee ? (
        <button type="button" onClick={onFreeFee} className="gc-btn gc-hit w-full">
          {t.cashOut}
        </button>
      ) : needsCelo ? (
        <>
          <button type="button" onClick={onAddCelo} disabled={!onAddCelo} className={`gc-btn gc-hit w-full${onAddCelo ? '' : ' gc-btn--dis'}`}>
            Add CELO to cash out
          </button>
          {/* Desktop only: on phones this detail waits for the next screen, to keep Home calm */}
          <div className="gc-help gc-only-desk">Smallest top-up is ₦1,000. The rest stays in your wallet.</div>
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
          Updating…
        </div>
      )}
    </>
  );
};
