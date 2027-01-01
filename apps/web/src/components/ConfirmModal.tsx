import { signedInWithEmail, activeProviderKind, networkFeeMessage, type NetworkFeeInfo } from '../lib/router';
import { Modal } from './Modal';
import { Icon } from './Icon';
import { GOODCASH_FEE_PERCENT, nairaFromUsdt } from '../lib/units';
import React, { useEffect, useState } from 'react';
import type { QuoteResult } from '../lib/quote';
import type { Language } from '../lib/i18n';
import { getTranslations } from '../lib/i18n';
import { getCashoutRate, formatNaira } from '../lib/rate';

interface ConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void>;
  onRefresh: () => void;
  quote: QuoteResult;
  amountG: number;
  slippageBps: number;
  language: Language;
  bankName?: string;
  accountNumber?: string;
  accountHolderName?: string;
  ngnPerUsdt?: number | null;
  errorMessage?: string | null;
  onRetryPayout?: () => Promise<void>;
  hasConfirmedSwap?: boolean;
  /** The network fee and whether the wallet can pay it (null while unknown). */
  networkFee?: NetworkFeeInfo | null;
  /** Cash Out Week: GoodCash pays the network fee (see MobileReviewView) */
  onFreeFee?: () => void;
  feeCovered?: boolean;
  bonusOffer?: boolean;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  onRefresh,
  quote,
  amountG,
  bankName,
  accountNumber,
  accountHolderName,
  ngnPerUsdt,
  errorMessage,
  onRetryPayout,
  hasConfirmedSwap = false,
  language,
  networkFee = null,
  onFreeFee,
  feeCovered = false,
  bonusOffer = false,
}) => {
  const feeShort = !!networkFee && !networkFee.enough;
  const freeFee = feeShort && !!onFreeFee && !hasConfirmedSwap;
  const feeNaira = networkFee?.celoUsd && ngnPerUsdt ? Math.max(1, Math.ceil(networkFee.feeCelo * networkFee.celoUsd * ngnPerUsdt)) : null;
  const t = getTranslations(language);
  const [isSwapping, setIsSwapping] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(() => Math.max(0, Math.ceil((quote.expiresAt - Date.now()) / 1000)));

  useEffect(() => {
    if (!isOpen) return;

    const updateTimer = () => {
      setSecondsLeft(Math.max(0, Math.ceil((quote.expiresAt - Date.now()) / 1000)));
    };

    updateTimer();
    const interval = window.setInterval(updateTimer, 1000);
    return () => window.clearInterval(interval);
  }, [isOpen, quote.expiresAt]);

  if (!isOpen) return null;

  const exitContributionG = getCashoutRate(amountG).exitContributionG;
  // From the quote they are confirming, never worked out again from another price
  const netNaira = ngnPerUsdt ? nairaFromUsdt(Number(quote.usdtOut) / 1e6, ngnPerUsdt) : Number.NaN;
  const isExpired = secondsLeft === 0;

  const handleExecute = async () => {
    if (isExpired || isSwapping) return;
    setIsSwapping(true);
    try {
      await onConfirm();
    } catch {
      // Error is handled by parent
    } finally {
      setIsSwapping(false);
    }
  };

  // An old price is refreshed from the same button; Confirm comes straight back with the new one
  const needsRefresh = isExpired && !isSwapping && !hasConfirmedSwap;
  const confirmButton = (
    <button
      type="button"
      disabled={isSwapping || hasConfirmedSwap || (feeShort && !freeFee)}
      onClick={freeFee ? onFreeFee : needsRefresh ? onRefresh : handleExecute}
      className={`gc-btn gc-hit gc-review__go ${isSwapping || hasConfirmedSwap || (feeShort && !freeFee) ? 'gc-btn--dis' : ''}`}
    >
      {freeFee
        ? 'Get free network fee'
        : isSwapping
        ? t.confirming || 'Confirming...'
        : hasConfirmedSwap
        ? t.swapAlreadyConfirmed || 'Swap confirmed'
        : feeShort
        ? 'Top up CELO first'
        : needsRefresh
        ? 'Refresh price'
        : activeProviderKind() === 'magic'
        ? 'Confirm'
        : 'Confirm in wallet'}
    </button>
  );

  return (
    <Modal
      size="lg"
      label="Cash out"
      title="Review cash out"
      closeLabel="Close review sheet"
      onClose={onClose}
      z={50}
      footer={
        <>
          {!hasConfirmedSwap && <button type="button" onClick={onClose} disabled={isSwapping} className={`gc-btn gc-btn--white gc-hit gc-review__back ${isSwapping ? 'gc-btn--dis' : ''}`}>Back</button>}
          {confirmButton}
        </>
      }
    >
        {/* What they get, and where it goes */}
        <div className="gc-card gc-review__get">
          <div className="gc-lab">{t.youReceiveAbout}</div>
          <div className="gc-review__amt">{Number.isFinite(netNaira) ? formatNaira(netNaira) : t.nairaUnavailable}</div>
        </div>
        {/* The whole bank account, as on the phone. It is typed on the page behind, so Change bank goes back there */}
        <div className="gc-card gc-payto">
          <span className="gc-payto__icon" aria-hidden="true"><Icon name="bank" size={30} /></span>
          <div className="gc-lab">Paid to</div>
          {accountHolderName && <div className="gc-payto__name">{accountHolderName}</div>}
          <div className="gc-payto__bank">{bankName ?? 'Bank'}</div>
          {accountNumber && <div className="gc-payto__number">{accountNumber.replace(/^(\d{4})(\d{3})(\d{3})$/, '$1 $2 $3')}</div>}
          {!hasConfirmedSwap && <button type="button" className="gc-payto__change gc-hit" onClick={onClose} disabled={isSwapping}>Change bank</button>}
        </div>
        <div className="gc-card gc-cost gc-cash__costs gc-review__costs">
          <div className="gc-row">
            <span>You cash out</span>
            <span>{amountG.toLocaleString(undefined, { maximumFractionDigits: 2 })} G$</span>
          </div>
          <div className="gc-row">
            <span>GoodDollar (10%)</span>
            <span>{Math.floor(exitContributionG).toLocaleString('en-US')} G$</span>
          </div>
          {GOODCASH_FEE_PERCENT > 0 && Number.isFinite(netNaira) && (
            <div className="gc-row">
              <span>GoodCash fee ({GOODCASH_FEE_PERCENT}%)</span>
              <span>{formatNaira(Math.max(1, (netNaira * GOODCASH_FEE_PERCENT) / 100))}</span>
            </div>
          )}
          {networkFee && (
            <div className="gc-row">
              <span>Network fee</span>
              {feeCovered || freeFee ? <span className="gc-feefree">Free, GoodCash pays it</span> : <span>{feeNaira ? `₦${feeNaira.toLocaleString('en-US')}` : '—'}</span>}
            </div>
          )}
          {bonusOffer && (
            <div className="gc-row">
              <span>First cash out bonus</span>
              <span className="gc-feefree">+₦300 in G$</span>
            </div>
          )}
          <div className="gc-row gc-cash__total">
            <span>You'll receive</span>
            <span>{Number.isFinite(netNaira) ? formatNaira(netNaira) : t.nairaUnavailable}</span>
          </div>
        </div>

        {freeFee && (
          <div className="gc-note gc-note--week">We pay your network fee this week.{signedInWithEmail() ? '' : ' Sign once in your wallet, free.'}</div>
        )}
        {feeShort && !freeFee && !hasConfirmedSwap && (
          <div className="gc-note" style={{ background: '#fff1bf' }} role="alert">
            You can't send this yet. {networkFeeMessage(networkFee, ngnPerUsdt)}
          </div>
        )}

        {errorMessage && (
          <div className="gc-note" style={{ background: '#ffe1e1', overflowWrap: 'anywhere' }}>
            <span className="font-black">{hasConfirmedSwap ? 'Almost there' : /couldn't confirm/i.test(errorMessage) ? 'Please check' : 'Not sent'}: </span>
            {errorMessage}
          </div>
        )}

        {hasConfirmedSwap && onRetryPayout && (
          <button
            type="button"
            onClick={async () => {
              setIsSwapping(true);
              try {
                await onRetryPayout();
              } finally {
                setIsSwapping(false);
              }
            }}
            disabled={isSwapping}
            className="gc-btn gc-btn--white gc-hit"
          >
            {isSwapping ? t.retryingPayout || 'Retrying payout…' : t.retryPayout || 'Retry payout'}
          </button>
        )}

    </Modal>
  );
};
