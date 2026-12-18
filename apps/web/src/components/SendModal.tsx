import React, { useEffect, useMemo, useState } from 'react';
import { Modal } from './Modal';
import { Icon } from './Icon';
import { getCashoutRate } from '../lib/rate';
import { fetchVerified } from '../lib/verified';
import { reportIssue } from '../lib/diag';
import {
  ADDRESS_MESSAGE,
  addressProblem,
  confirmSend,
  friendlySendError,
  groupAddress,
  parseAmountG,
  readRecent,
  readSendFee,
  askSendFee,
  saveRecent,
  sendG,
  sentBefore,
  shortAddress,
  type SendFee,
} from '../lib/send';

/**
 * Send G$ to another wallet (approved board docs/design/send-to-wallet.html, 14 Dec 2026). For every wallet (founder, 16 Dec 2026): the person's own wallet signs the transfer.
 * Ideas from other apps: recent wallets at the top (Valora), a check of who you are sending to before you send (OPay's
 * name check: here, whether the wallet is verified with GoodDollar), a first-send warning (imToken), and the whole
 * address in groups of 4 so a look-alike address is easy to spot (Binance, Kraken).
 */

export interface SendDeps {
  readFee: (from: string, to: string, amountWei: bigint) => Promise<SendFee | null>;
  send: (from: string, to: string, amountWei: bigint) => Promise<`0x${string}`>;
  confirm: (hash: `0x${string}`) => Promise<void>;
  isVerified: (wallet: string) => Promise<boolean>;
  /** Free network fee for a verified person short of CELO (board docs/design/send-free-fee.html). Left out: no free fee. */
  askFee?: (wallet: string) => Promise<'sent' | 'enough' | string>;
}

const liveDeps: SendDeps = { readFee: readSendFee, send: sendG, confirm: confirmSend, isVerified: fetchVerified, askFee: (w) => askSendFee(w) };

type Step = 'form' | 'review' | 'sending' | 'done';

const fmtG = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
const fmtCelo = (n: number) => (n < 0.001 ? '0.001' : n.toLocaleString('en-US', { maximumFractionDigits: 3 }));

interface Props {
  wallet: string;
  balanceG: number;
  ngnPerUsd: number | null;
  celoUsd?: number | null;
  onClose: () => void;
  onAddCelo?: () => void;
  onSent?: (sent: { hash: `0x${string}`; to: string; amountG: number }) => void;
  deps?: SendDeps;
}

export const SendModal: React.FC<Props> = ({ wallet, balanceG, ngnPerUsd, celoUsd = null, onClose, onAddCelo, onSent, deps = liveDeps }) => {
  const [step, setStep] = useState<Step>('form');
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [fee, setFee] = useState<SendFee | null>(null);
  const [feeLoading, setFeeLoading] = useState(false);
  const [verified, setVerified] = useState<boolean | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [hash, setHash] = useState<`0x${string}` | null>(null);
  // Free network fee: only for a sender verified with GoodDollar; turned off for this pop-up if GoodCash can't give it
  const [senderVerified, setSenderVerified] = useState(false);
  const [feeRefused, setFeeRefused] = useState(false);
  const [gettingFee, setGettingFee] = useState(false);
  const recent = useMemo(() => readRecent(wallet), [wallet]);
  useEffect(() => {
    if (!deps.askFee) return;
    let live = true;
    void deps.isVerified(wallet).then((v) => live && setSenderVerified(v), () => undefined);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallet]);

  const addrIssue = addressProblem(to, wallet);
  const amountWei = parseAmountG(amount);
  const amountG = amountWei ? Number(amountWei / 10n ** 14n) / 1e4 : 0;
  const tooMuch = amountG > balanceG + 1e-9;
  const naira = amountG > 0 && ngnPerUsd ? Math.floor(getCashoutRate(amountG, 123.48, ngnPerUsd).grossUsd * ngnPerUsd) : null;
  const feeNaira = fee && celoUsd && ngnPerUsd ? Math.max(1, Math.ceil(fee.needCelo * celoUsd * ngnPerUsd)) : null;
  const firstTime = !addrIssue && !sentBefore(wallet, to);

  // The fee needs a real address and amount; read it again when either changes
  useEffect(() => {
    if (addrIssue || !amountWei || tooMuch) {
      setFee(null);
      setFeeLoading(false);
      return;
    }
    let live = true;
    setFeeLoading(true);
    const t = setTimeout(() => {
      void deps.readFee(wallet, to.trim(), amountWei).then((f) => {
        if (!live) return;
        setFee(f);
        setFeeLoading(false);
      });
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [to, amount, wallet]);

  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setTo(text.trim());
    } catch {
      // the browser refused: they can still paste into the box
    }
  };

  const review = () => {
    setProblem(null);
    setVerified(null);
    setStep('review');
    void deps.isVerified(to.trim()).then((v) => setVerified(v), () => setVerified(null));
  };

  const send = async () => {
    if (!amountWei) return;
    setProblem(null);
    setStep('sending');
    let h: `0x${string}` | null = null;
    if (freeFee && deps.askFee) {
      setGettingFee(true);
      try {
        const got = await deps.askFee(wallet);
        if (got === 'sent') {
          // Wait for the CELO to land before asking the wallet to send (a few seconds)
          for (let i = 0; i < 15; i++) {
            const f = await deps.readFee(wallet, to.trim(), amountWei);
            if (!f || f.enough) break;
            await new Promise((r) => setTimeout(r, 2000));
          }
        } else if (got !== 'enough') {
          setFeeRefused(true);
          setGettingFee(false);
          setStep('form');
          return;
        }
      } catch (e) {
        // The person declined the free signature, or the wallet failed: they can try again
        setGettingFee(false);
        setProblem(friendlySendError(e));
        setStep('review');
        return;
      }
      setGettingFee(false);
    }
    try {
      h = await deps.send(wallet, to.trim(), amountWei);
      setHash(h);
      await deps.confirm(h);
      saveRecent(wallet, { to: to.trim(), amountG, at: Date.now() });
      setStep('done');
      onSent?.({ hash: h, to: to.trim(), amountG });
    } catch (e) {
      reportIssue('send_failed', e, h ? { txHash: h } : {});
      setProblem(friendlySendError(e));
      setStep('review');
    }
  };

  const addressHint = to && addrIssue && addrIssue !== 'empty' ? ADDRESS_MESSAGE[addrIssue] : null;
  const amountHint = amountWei && tooMuch ? "That's more G$ than you have." : null;
  const noCelo = !!fee && !fee.enough;
  // GoodCash pays the network fee for a verified sender who is short of CELO
  const freeFee = noCelo && !!deps.askFee && senderVerified && !feeRefused;
  // A fee that could not be read does not block: the wallet itself refuses a send it cannot pay for
  const canReview = !addrIssue && !!amountWei && !tooMuch && !feeLoading && (fee === null || fee.enough || freeFee);
  const freeTag = <span className="gc-send__free">Free</span>;

  if (step === 'done') {
    return (
      <Modal label="Sent" title="Sent" onClose={onClose} z={130} footer={<button type="button" className="gc-btn gc-hit" onClick={onClose}>Done</button>}>
        <div className="gc-send__done">
          <span className="gc-send__tick" aria-hidden="true"><Icon name="check" size={28} /></span>
          <b className="gc-send__big">{fmtG(amountG)} G$ sent</b>
          <p className="gc-sm" style={{ margin: 0 }}>To {shortAddress(to.trim())}. It shows in the other wallet in a few seconds.</p>
          {hash && (
            <a className="gc-send__link" href={`https://celo.blockscout.com/tx/${hash}`} target="_blank" rel="noopener noreferrer">
              See receipt <Icon name="external" size={14} />
            </a>
          )}
        </div>
      </Modal>
    );
  }

  if (step === 'review' || step === 'sending') {
    const busy = step === 'sending';
    return (
      <Modal
        label="Check and send"
        title="Check and send"
        onClose={busy ? () => undefined : onClose}
        z={130}
        footer={
          <div className="gc-send__actions">
            <button type="button" className="gc-btn gc-hit" disabled={busy} onClick={() => void send()}>
              {busy ? (gettingFee ? 'Getting the network fee…' : hash ? 'Sending…' : 'Confirm in your wallet…') : `Send ${fmtG(amountG)} G$`}
            </button>
            <button type="button" className="gc-btn gc-btn--white gc-hit" disabled={busy} onClick={() => setStep('form')}>Back</button>
          </div>
        }
      >
        <div className="gc-card gc-send__box">
          <div className="gc-row"><span>You send</span><b>{fmtG(amountG)} G$</b></div>
          <div className="gc-send__to">
            <span className="gc-lab">To</span>
            <span className="gc-send__addr" data-testid="send-to">{groupAddress(to.trim())}</span>
            {verified && <span className="gc-send__ok"><Icon name="check" size={14} /> Verified with GoodDollar</span>}
          </div>
          {fee && (freeFee ? (
            <div className="gc-row"><span>Network fee</span><span className="gc-send__free">Free, paid by GoodCash</span></div>
          ) : (
            <div className="gc-row"><span>Network fee</span><b>{fmtCelo(fee.needCelo)} CELO{feeNaira ? ` (₦${feeNaira.toLocaleString('en-US')})` : ''}</b></div>
          ))}
        </div>
        <div className="gc-send__warn" role="note">
          {firstTime ? "First send to this wallet. Check the address: a send can't be undone." : "Check the address: a send can't be undone."}
        </div>
        {problem && <div className="gc-send__warn" role="alert">{problem}</div>}
      </Modal>
    );
  }

  return (
    <Modal
      label="Send G$"
      title="Send G$"
      onClose={onClose}
      z={130}
      footer={
        noCelo && !freeFee && onAddCelo ? (
          <button type="button" className="gc-btn gc-btn--white gc-hit" onClick={onAddCelo}>Add CELO with naira</button>
        ) : (
          <button type="button" className="gc-btn gc-hit" disabled={!canReview} onClick={review}>Review</button>
        )
      }
    >
      <div>
        <label className="gc-lab block mb-1.5" htmlFor="send-to">To</label>
        <div className="gc-send__field">
          <input
            id="send-to"
            type="text"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            value={to}
            onChange={(e) => setTo(e.target.value.trim())}
            placeholder="Wallet address (0x…)"
          />
          <button type="button" className="gc-send__chip gc-hit" onClick={() => void paste()}>Paste</button>
        </div>
        {addressHint && <div className="gc-send__err" role="alert">{addressHint}</div>}
      </div>

      {recent.length > 0 && !to && (
        <div className="gc-send__recent">
          <span className="gc-lab">Recent</span>
          {recent.map((r) => (
            <button key={r.to} type="button" className="gc-send__rc gc-hit" onClick={() => setTo(r.to)}>
              <span className="gc-send__av" aria-hidden="true">{r.to.slice(2, 4).toUpperCase()}</span>
              <span>
                {shortAddress(r.to)}
                <small>Sent {fmtG(r.amountG)} G$ on {new Date(r.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</small>
              </span>
            </button>
          ))}
        </div>
      )}

      <div>
        <label className="gc-lab block mb-1.5" htmlFor="send-amount">Amount</label>
        <div className="gc-send__field">
          <input
            id="send-amount"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, ''))}
            placeholder="0"
            className="gc-send__amt"
          />
          <span className="gc-send__unit">G$</span>
          <button type="button" className="gc-send__chip gc-hit" onClick={() => setAmount(String(Math.floor(balanceG * 100) / 100))}>All</button>
        </div>
        <div className={amountHint ? 'gc-send__err' : 'gc-sm gc-send__hint'} role={amountHint ? 'alert' : undefined}>
          {amountHint ?? `${naira ? `Worth ₦${naira.toLocaleString('en-US')}. ` : ''}You have ${fmtG(balanceG)} G$.`}
        </div>
      </div>

      {freeFee && (
        <div className="gc-card gc-send__box">
          <div className="gc-row"><span>Network fee</span>{freeTag}</div>
        </div>
      )}
      {fee && !noCelo && (
        <div className="gc-card gc-send__box">
          <div className="gc-row"><span>Network fee</span><b>{fmtCelo(fee.needCelo)} CELO{feeNaira ? ` (₦${feeNaira.toLocaleString('en-US')})` : ''}</b></div>
        </div>
      )}
      {feeLoading && !fee && !addrIssue && !!amountWei && !tooMuch && <div className="gc-sm gc-send__hint">Checking the network fee…</div>}
      {noCelo && fee && !freeFee && (
        <div className="gc-send__warn" role="alert">
          {feeRefused ? "We couldn't cover the network fee this time. " : ''}You need a little CELO for the network fee ({fmtCelo(fee.needCelo)} CELO{feeNaira ? `, ₦${feeNaira.toLocaleString('en-US')}` : ''}).
        </div>
      )}
    </Modal>
  );
};
