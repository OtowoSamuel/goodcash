import { ONE_TAP_ENABLED, activeProviderKind, celoText, networkFeeMessage, type NetworkFeeInfo } from '../lib/router';
import React, { useState } from 'react';
import type { BankDetailsState } from '../lib/useBankDetails';
import { BankDetailsModal, type SavedBank } from '../components/BankDetailsModal';
import { formatNaira, getCashoutRate } from '../lib/rate';
import { StepBar, CASH_OUT_STEPS } from './StepBar';
import { GOODCASH_FEE_PERCENT } from '../lib/units';

export interface MobileReviewViewProps {
  amountG: number | null;
  nairaEstimate: number | null;
  usdtEstimate: number | null;
  /** The smallest USDT the swap accepts; below it the swap stops and the G$ stays in the wallet */
  usdtMin?: number | null;
  /** True when one tap does everything (the one-tap router is on and open). */
  oneTap?: boolean;
  /** The network fee for this cash out and whether the wallet can pay it (null while unknown). */
  networkFee?: NetworkFeeInfo | null;
  /** Cash Out Week: GoodCash pays the network fee. Set when it can be asked for; the button then gets it */
  onFreeFee?: () => void;
  /** GoodCash has just paid the network fee for this person: the fee row says Free */
  feeCovered?: boolean;
  /** This would be their first cash out, so the ₦300 bonus follows it */
  bonusOffer?: boolean;
  /** Naira per dollar, to show the fee in naira. */
  ngnPerUsd?: number | null;
  onBack: () => void;
  onConfirm: () => void | Promise<void>;
  errorMessage?: string | null;
  activeCashOutAmount?: string;
  setActiveCashOutAmount?: (amount: string) => void;
  savedBankDetails?: BankDetailsState | null;
  setSavedBankDetails?: (details: BankDetailsState | null) => void;
  onBankSaved?: (bank: SavedBank | null) => void;
}

export const MobileReviewView: React.FC<MobileReviewViewProps> = ({
  amountG,
  nairaEstimate,
  usdtEstimate,
  oneTap,
  networkFee,
  onFreeFee,
  feeCovered,
  bonusOffer,
  ngnPerUsd,
  onBack,
  onConfirm,
  onBankSaved,
  errorMessage,
}) => {
  const [busy, setBusy] = useState(false);
  const feeShort = !!networkFee && !networkFee.enough;
  const freeFee = feeShort && !!onFreeFee;
  const feeNaira = networkFee?.celoUsd && ngnPerUsd ? Math.max(1, Math.ceil(networkFee.feeCelo * networkFee.celoUsd * ngnPerUsd)) : null;
  const feeText = !networkFee ? 'checking…' : feeNaira ? `₦${feeNaira.toLocaleString('en-US')} (${celoText(networkFee.feeCelo)} CELO)` : `${celoText(networkFee.feeCelo)} CELO`;
  const exitContributionG = amountG != null ? getCashoutRate(amountG).exitContributionG : 0;
  const [bank, setBank] = useState<SavedBank | null>(null);
  const [isBankModalOpen, setIsBankModalOpen] = useState(false);

  const displayBankName = bank
    ? `${bank.bankName} •••• ${bank.accountNumber.slice(-4)}`
    : 'Your bank account';

  const handleBankSaved = (b: SavedBank) => {
    setBank(b);
    onBankSaved?.(b);
  };

  const nairaStr = nairaEstimate != null ? formatNaira(nairaEstimate) : '₦ -';
  const amountStr = amountG != null ? `${amountG.toLocaleString()} G$` : '— G$';

  return (
    <div className="gc fixed inset-0 z-40 flex flex-col overflow-y-auto">
      <div className="gc-col" style={{ padding: '14px 14px 110px', gap: '10px' }}>
        {/* Header */}
        <header className="gc-top relative">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="gc-back"
          >
            ‹
          </button>
          <span
            className="gc-title"
            style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)' }}
          >
            Review
          </span>
          <div style={{ width: '34px' }} />
        </header>

        <StepBar steps={CASH_OUT_STEPS} at={1} />

        {/* Top Card: YOU RECEIVE */}
        <div className="gc-card">
          <div className="gc-lab">You receive at today's rate</div>
          <div className="gc-big">{nairaStr}</div>
          <div className="gc-sm">
            for {amountStr}
          </div>
        </div>

        {/* Second Card: PAID TO */}
        <div className="gc-card gc-row">
          <div>
            <div className="gc-lab">Paid to</div>
            <div className="gc-sm">{displayBankName}</div>
            {bank && <div className="gc-sm" style={{ color: '#333' }}>{bank.accountName}</div>}
          </div>
          {bank ? (
            <button
              type="button"
              className="gc-pill gc-pill--white gc-hit"
              onClick={() => setIsBankModalOpen(true)}
            >
              Edit
            </button>
          ) : (
            <button
              type="button"
              className="gc-pill gc-hit"
              onClick={() => setIsBankModalOpen(true)}
            >
              Add ›
            </button>
          )}
        </div>

        {/* Third Card: Breakdown */}
        <div className="gc-card gc-cost">
          <div className="gc-row">
            <span>GoodDollar contribution (10%)</span>
            <span className="gc-mark">−{Math.floor(exitContributionG).toLocaleString('en-US')} G$</span>
          </div>
          {GOODCASH_FEE_PERCENT > 0 && (
            <div className="gc-row">
              <span>GoodCash fee ({GOODCASH_FEE_PERCENT}%)</span>
              <span>{nairaEstimate != null ? `₦${Math.max(1, Math.round((nairaEstimate * GOODCASH_FEE_PERCENT) / 100)).toLocaleString('en-US')}` : '—'}</span>
            </div>
          )}
          <div className="gc-row">
            <span>Network fee (paid in CELO, not G$)</span>
            {feeCovered || freeFee ? <span className="gc-feefree">Free, GoodCash pays it</span> : <span>{feeText}</span>}
          </div>
          {bonusOffer && (
            <div className="gc-row">
              <span>First cash out bonus</span>
              <span className="gc-feefree">+₦300 in G$</span>
            </div>
          )}
        </div>

        {freeFee && (
          <div className="gc-note gc-note--week">No CELO for the network fee? GoodCash pays it this week. Sign once in your wallet, it is free.</div>
        )}
        {feeShort && !freeFee && (
          <div className="gc-note" style={{ background: '#fff1bf' }} role="alert">
            <b>You can't send this yet.</b> {networkFeeMessage(networkFee ?? null, ngnPerUsd)}
          </div>
        )}
        <div className="gc-note">
          {activeProviderKind() === 'magic' ? (
            <><b>No wallet app needed.</b> Your email wallet confirms it for you after you tap the button.</>
          ) : (oneTap ?? ONE_TAP_ENABLED) ? (
            <><b>You'll confirm once in your wallet.</b> Open your wallet app, tap Confirm, then come back here.</>
          ) : (
            <><b>You'll confirm in your wallet up to 3 times.</b> Each time, open your wallet app, tap Confirm, then come back here.</>
          )}{' '}
          The price refreshes while you review. Arrival time depends on the payout partner.
        </div>

        {errorMessage && (
          <div className="gc-note" role="alert" style={{ background: '#ffe1e1', overflowWrap: 'anywhere' }}>
            {errorMessage}
          </div>
        )}
      </div>

      {/* Bottom Action Button */}
      <div
        className="fixed left-0 right-0 bottom-0 px-[14px] pt-2 pb-[14px] bg-[#f5f4fd]"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 14px)' }}
      >
        <button
          type="button"
          onClick={async () => {
            if (freeFee) {
              onFreeFee?.();
              return;
            }
            setBusy(true);
            try {
              await onConfirm();
            } finally {
              setBusy(false);
            }
          }}
          disabled={!bank || busy || (feeShort && !freeFee)}
          className={`gc-btn gc-hit ${bank && !busy && (!feeShort || freeFee) ? '' : 'gc-btn--dis'}`}
        >
          {!bank ? 'Add bank to continue' : freeFee ? 'Get free network fee' : feeShort ? 'Top up CELO first' : busy ? 'Working on it…' : 'Confirm cash out'}
        </button>
      </div>

      {/* Bank Details Modal */}
      {isBankModalOpen && (
        <BankDetailsModal
          isOpen={isBankModalOpen}
          onClose={() => setIsBankModalOpen(false)}
          onSave={handleBankSaved}
        />
      )}
    </div>
  );
};

export default MobileReviewView;
