import { BankPicker } from './BankPicker';
import React, { useState } from 'react';
import type { Language } from '../lib/i18n';
import { useBankAccountVerification } from '../lib/useOffRamp';

interface PendingPayoutCardProps {
  txHash: string;
  usdtReceived: number;
  onRetry: (bankCode: string, bankName: string, accountNumber: string, accountHolderName: string) => Promise<void>;
  onCancel?: () => void;
  errorMessage?: string | null;
  language: Language;
}

export const PendingPayoutCard: React.FC<PendingPayoutCardProps> = ({
  txHash,
  usdtReceived,
  onRetry,
  onCancel,
  errorMessage,
  language: _language,
}) => {
  const [isRetrying, setIsRetrying] = useState(false);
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

  const canRetry =
    institutionCode.trim().length > 0 &&
    accountIdentifier.length === 10 &&
    verificationStatus === 'verified' &&
    Boolean(accountName) &&
    confirmed;

  const handleRetry = async () => {
    if (!canRetry || isRetrying) return;
    setIsRetrying(true);
    try {
      await onRetry(institutionCode, selectedInstitution?.name ?? '', accountIdentifier, accountName ?? '');
    } finally {
      setIsRetrying(false);
    }
  };

  return (
    <div className="w-full rounded-3xl border-4 border-[#e1ddfe] bg-white p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-[#5c5670]">Almost done</p>
          <h2 className="mt-1 text-2xl font-black text-[#1c1434]">Finish your payout</h2>
        </div>
        <span className="rounded-full border-2 border-[#e1ddfe] bg-[#d9f9e8] px-3 py-1 text-[13px] font-semibold text-[#0b6b3f]">
          ${usdtReceived.toFixed(2)}
        </span>
      </div>

      <p className="mt-3 text-sm font-bold text-[#1c1434]">
        Your G$ was changed to dollars, and they are safe in your wallet. The payment to your bank has not started
        yet. Enter your bank details again to finish. They are used for this payment only and are never stored.
      </p>

      <div className="mt-4 rounded-2xl border-2 border-[#e1ddfe] bg-white p-4">
        <div className="flex items-center justify-between gap-3 border-b-2 border-dashed border-gray-300 pb-3 text-sm font-bold text-[#1c1434]">
          <span className="flex-none">Bank</span>
          <div style={{ flex: '1 1 0', minWidth: 0 }}>
            <BankPicker banks={institutions} loading={institutionsLoading} value={institutionCode} onChange={setInstitutionCode} label="Bank" z={95} />
          </div>
        </div>

        <div className="mt-3 space-y-2">
          <label className="block text-[11px] font-semibold text-[#1c1434]">Account number</label>
          <input
            type="text"
            inputMode="numeric"
            aria-label="Account number"
            value={accountIdentifier}
            onChange={(e) => setAccountIdentifier(e.target.value)}
            placeholder="Enter 10 digits"
            className="w-full rounded-xl border-2 border-[#e1ddfe] bg-white px-4 py-3 text-base font-bold text-[#1c1434] outline-none placeholder:text-gray-400"
          />
        </div>

        <div className="mt-3 space-y-2">
          <label className="block text-[11px] font-semibold text-[#1c1434]">Account name</label>
          <div
            aria-live="polite"
            className="min-h-[48px] rounded-xl border-2 border-[#e1ddfe] bg-white px-4 py-3 text-base font-bold text-[#1c1434]"
          >
            {verificationStatus === 'loading' && <span className="text-gray-500">Checking your account…</span>}
            {verificationStatus === 'idle' && <span className="text-gray-500">Enter a 10-digit account number</span>}
            {verificationStatus === 'error' && <span className="text-red-600">{verificationError}</span>}
            {verificationStatus === 'verified' && accountName && <span className="font-black">{accountName}</span>}
          </div>
          {verificationStatus === 'verified' && accountName && (
            <label className="flex items-start gap-2 text-xs font-bold text-[#1c1434]">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#7145d2]"
              />
              I confirm this is my account name
            </label>
          )}
          {institutionsError && <p className="text-xs font-bold text-red-600">{institutionsError}</p>}
        </div>
      </div>

      {errorMessage && (
        <div className="mt-3 rounded-xl border-2 border-[#e1ddfe] bg-[#ff6b6b] p-3.5 text-xs font-bold text-white">
          <span className="font-black">That did not go through: </span>
          {errorMessage}
        </div>
      )}

      <p className="mt-3 break-all text-[11px] font-bold text-gray-500">Transaction: {txHash}</p>

      <button
        type="button"
        onClick={handleRetry}
        disabled={!canRetry || isRetrying}
        className={`mt-4 w-full rounded-2xl border-2 border-[#e1ddfe] px-4 py-3.5 text-base font-black transition ${
          canRetry && !isRetrying
            ? 'bg-[#7145d2] text-white'
            : 'cursor-not-allowed bg-gray-200 text-gray-400'
        }`}
      >
        {isRetrying ? 'Trying again…' : 'Try the payout again'}
      </button>

      {/* Cancel Button */}
      {onCancel && (
        <button
          onClick={() => {
            if (window.confirm('This clears the reminder. Your money stays safe in your wallet, and you can finish this payment later with the transaction number. Continue?')) onCancel();
          }}
          type="button"
          className="text-sm font-bold text-gray-600 hover:text-[#1c1434] underline block mx-auto mt-4 text-center cursor-pointer"
        >
          Cancel and start new cash out
        </button>
      )}
      {onCancel && (
        <p className="mt-2 text-center text-[11px] font-semibold text-gray-600">
          Cancelling only clears this reminder. Your money stays safe in your wallet.
        </p>
      )}
    </div>
  );
};
