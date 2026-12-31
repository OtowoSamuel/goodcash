import React, { useEffect, useRef, useState } from 'react';
import { Modal } from './Modal';
import { BankPicker } from './BankPicker';
import {
  createResendOrder,
  fetchOrderStatus,
  fetchResendInfo,
  isPaidOutStatus,
  useBankAccountVerification,
  type ResendInfo,
  type ResendOrder,
  type ResendReason,
} from '../lib/useOffRamp';
import { signedInWithEmail, DepositPendingError, friendlyPayError, sendUsdtDeposit } from '../lib/router';
import { formatNaira } from '../lib/rate';
import { GOODCASH_FEE_PERCENT } from '../lib/units';

/**
 * Send a refunded cash out to the bank again (board docs/design/usdt-retry.html).
 * The dollars that came back are sent in full to a new payout order, to the same bank unless the customer changes it.
 */

type Step = 'loading' | 'blocked' | 'review' | 'bank' | 'confirm' | 'working' | 'done';

const INPUT = 'w-full rounded-xl border border-[#e1ddfe] bg-white px-4 py-3 text-base font-bold text-[#1c1434] outline-none';

/** Plain words for why it cannot be sent. */
export function blockedText(reason: ResendReason | undefined): string {
  switch (reason) {
    case 'moved':
      return 'These dollars are no longer in your wallet, so there is nothing to send.';
    case 'too_small':
      return 'This is too small to send to a bank. It stays in your wallet as dollars.';
    case 'already_sent':
      return 'This money is already on its way to your bank.';
    case 'not_refunded':
      return 'This cash out was not refunded, so there is nothing to send again.';
    default:
      return 'This cannot be sent again right now. Please try again later.';
  }
}

const naira = (usdt: string | undefined, rate: string | undefined) => {
  const n = Number(usdt) * Number(rate);
  return Number.isFinite(n) && n > 0 ? n : null;
};

interface Props {
  /** The refunded cash out's order */
  orderId: string;
  wallet: string;
  onClose: () => void;
  /** Called once the bank has been paid */
  onPaid?: () => void;
}

export const ResendModal: React.FC<Props> = ({ orderId, wallet, onClose, onPaid }) => {
  const [step, setStep] = useState<Step>('loading');
  const [info, setInfo] = useState<ResendInfo | null>(null);
  const [order, setOrder] = useState<ResendOrder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const bank = useBankAccountVerification('NGN');
  const live = useRef(true);
  useEffect(() => () => void (live.current = false), []);

  const makeOrder = async (recipient?: { institution: string; accountIdentifier: string; accountName: string }) => {
    setBusy(true);
    setError(null);
    try {
      const o = await createResendOrder(orderId, wallet, recipient);
      if (!live.current) return;
      setOrder(o);
      setStep('review');
    } catch (e) {
      if (!live.current) return;
      setError((e as Error).message || 'Something went wrong. Nothing was sent. Please try again.');
      if (step === 'loading') setStep('blocked');
    } finally {
      if (live.current) setBusy(false);
    }
  };

  // Check it can go, then prepare the order to the same bank, so the review shows exact numbers
  useEffect(() => {
    fetchResendInfo(orderId, wallet)
      .then((i) => {
        if (!live.current) return;
        setInfo(i);
        if (!i.canResend) setStep('blocked');
        else void makeOrder();
      })
      .catch(() => {
        if (!live.current) return;
        setError("We couldn't check this right now. Please try again in a moment.");
        setStep('blocked');
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId, wallet]);

  // Follow the new payout until the bank is paid
  useEffect(() => {
    if (step !== 'working' || !order) return;
    let stop = false;
    const tick = async () => {
      while (!stop) {
        try {
          const s = await fetchOrderStatus(order.orderId);
          if (isPaidOutStatus(s.status)) {
            if (live.current) setStep('done');
            onPaid?.();
            return;
          }
        } catch {
          // keep checking
        }
        await new Promise((r) => setTimeout(r, 5000));
      }
    };
    void tick();
    return () => {
      stop = true;
    };
  }, [step, order, onPaid]);

  const confirm = async () => {
    if (!order || !info?.available) return;
    setBusy(true);
    setError(null);
    setStep('confirm');
    try {
      await sendUsdtDeposit({
        from: wallet,
        to: order.receiveAddress,
        amount: order.amountToSend,
        maxAmount: Number(info.available),
        orderId: order.orderId,
        checkOrder: async () => {
          const s = await fetchOrderStatus(order.orderId);
          if (s.status !== 'initiated') throw new Error('ORDER_EXPIRED');
        },
      });
      if (live.current) setStep('working');
    } catch (e) {
      if (!live.current) return;
      if (e instanceof DepositPendingError) {
        setStep('working');
        return;
      }
      setError(friendlyPayError(e));
      setStep('review');
    } finally {
      if (live.current) setBusy(false);
    }
  };

  const useOtherBank = () => {
    if (!bank.selectedInstitution || !bank.accountName || bank.verificationStatus !== 'verified' || !bank.confirmed) return;
    void makeOrder({ institution: bank.institutionCode, accountIdentifier: bank.accountIdentifier, accountName: bank.accountName });
  };

  const primary = (label: string, onClick: () => void, enabled = true) => (
    <button type="button" onClick={onClick} disabled={!enabled || busy} className={`gc-btn gc-hit ${enabled && !busy ? '' : 'gc-btn--dis'}`} style={{ width: 'auto', flex: '2 1 0', minWidth: 0 }}>
      {busy ? 'Please wait…' : label}
    </button>
  );
  const secondary = (label: string, onClick: () => void) => (
    <button type="button" onClick={onClick} className="gc-btn gc-btn--white gc-hit" style={{ width: 'auto', flex: '1 1 0', minWidth: 0 }}>
      {label}
    </button>
  );

  const receive = order?.expectedNaira ? Number(order.expectedNaira) : naira(order?.amount, order?.rate);
  const fee = naira(order?.senderFee, order?.rate);
  let title = 'Send to your bank again';
  let body: React.ReactNode;
  let footer: React.ReactNode;

  if (step === 'loading') {
    body = (
      <div className="gc-note" role="status">
        Getting this ready…
      </div>
    );
    footer = secondary('Close', onClose);
  } else if (step === 'blocked') {
    body = (
      <div className="gc-note" role="status">
        {error ?? blockedText(info?.reason)}
      </div>
    );
    footer = secondary('Close', onClose);
  } else if (step === 'bank') {
    title = 'Choose the bank';
    body = (
      <>
        <div>
          <div className="gc-lab mb-1.5">Bank</div>
          <BankPicker banks={bank.institutions} loading={bank.institutionsLoading} value={bank.institutionCode} onChange={bank.setInstitutionCode} label="Bank" />
        </div>
        <div>
          <div className="gc-lab mb-1.5">Account number</div>
          <input className={INPUT} inputMode="numeric" maxLength={10} value={bank.accountIdentifier} onChange={(e) => bank.setAccountIdentifier(e.target.value.replace(/\D/g, ''))} placeholder="10-digit account number" aria-label="Account number" />
        </div>
        <div className="gc-note" style={{ background: bank.verificationStatus === 'verified' ? '#d9f9e8' : undefined }}>
          {bank.verificationStatus === 'loading' && 'Checking the account…'}
          {bank.verificationStatus === 'idle' && 'Choose the bank and enter the account number'}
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
        {error && <div className="gc-note" style={{ background: '#ffe1e1' }} role="alert">{error}</div>}
      </>
    );
    footer = (
      <>
        {secondary('Back', () => { setError(null); setStep('review'); })}
        {primary('Continue', useOtherBank, bank.verificationStatus === 'verified' && bank.confirmed)}
      </>
    );
  } else if (step === 'review' && order) {
    body = (
      <>
        <div className="gc-card" style={{ background: '#f5f4fd', padding: '10px 14px' }}>
          <div className="gc-lab">You get</div>
          <div className="gc-big" style={{ fontSize: 30 }}>{receive != null ? formatNaira(receive) : '—'}</div>
          <div className="gc-sm">
            To {order.bank.institutionName} •••• {order.bank.last4}, {order.bank.accountName}
          </div>
          <button type="button" className="gc-hit" onClick={() => { setError(null); setStep('bank'); }} style={{ textDecoration: 'underline', fontWeight: 800, color: '#5b39a9', marginTop: 4 }}>
            Change bank
          </button>
        </div>
        <div className="gc-card gc-cost" style={{ padding: '4px 14px' }}>
          <div className="gc-row"><span>You send</span><span>${Number(order.amountToSend).toFixed(2)}</span></div>
          {GOODCASH_FEE_PERCENT > 0 && fee != null && (
            <div className="gc-row"><span>GoodCash fee ({GOODCASH_FEE_PERCENT}%)</span><span>{formatNaira(fee)}</span></div>
          )}
          <div className="gc-row"><span>Network fee</span><span>Paid in CELO</span></div>
          <div className="gc-row"><span>You&apos;ll receive</span><b>{receive != null ? formatNaira(receive) : '—'}</b></div>
        </div>
        {error ? <div className="gc-note" style={{ background: '#ffe1e1' }} role="alert">{error}</div> : <div className="gc-note">Nothing moves until you confirm.</div>}
      </>
    );
    footer = (
      <>
        {secondary('Back', onClose)}
        {primary('Confirm', () => void confirm())}
      </>
    );
  } else if (step === 'confirm') {
    title = signedInWithEmail() ? 'Sending your cash out' : 'Confirm in your wallet';
    body = (
      <div className="gc-note" role="status">
        <b>{signedInWithEmail() ? 'Your naira will be on its way soon.' : 'Confirm once and your naira is on its way.'}</b>
        <div className="gc-sm">{signedInWithEmail() ? '' : `Your wallet asks you to send $${Number(order?.amountToSend ?? 0).toFixed(2)}. `}This page carries on by itself.</div>
      </div>
    );
    footer = secondary('Close', onClose);
  } else if (step === 'working') {
    title = 'Sending to your bank';
    body = (
      <div className="gc-note" style={{ background: '#fff1bf' }} role="status" aria-live="polite">
        <b>Your bank is being paid now.</b>
        <div className="gc-sm">Usually a few minutes. You can close this. History shows when it is paid.</div>
      </div>
    );
    footer = secondary('Close', onClose);
  } else {
    title = 'Paid';
    body = (
      <div className="gc-note" style={{ background: '#d9f9e8' }} role="status">
        <b style={{ fontSize: 18 }}>{receive != null ? `${formatNaira(receive)} sent to your bank.` : 'Sent to your bank.'}</b>
      </div>
    );
    footer = primary('Done', onClose);
  }

  return (
    <Modal label="Send to your bank again" title={title} onClose={onClose} z={90} tone="white" size="lg" footer={footer}>
      {body}
    </Modal>
  );
};

export default ResendModal;
