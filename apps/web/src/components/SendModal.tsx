import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from './Modal';
import { Icon } from './Icon';
import { Avatar } from './Profile';
import { rememberSentName } from '../lib/sentNames';
import { NAME_RULE, NOTE_MAX, askLink, cleanAskAmount, cleanNote, findProfile, nameFromInput, nearName, type FoundProfile } from '../lib/profile';
import { getCashoutRate } from '../lib/rate';
import { LIVE_QUOTES, useLivePrice } from '../lib/livePrice';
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
import { signedInWithEmail } from '../lib/router';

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
  /** Who has an @name, or a pasted wallet's profile ('none' = nobody, null = the lookup failed) */
  find?: typeof findProfile;
}

const liveDeps: SendDeps = { readFee: readSendFee, send: sendG, confirm: confirmSend, isVerified: fetchVerified, askFee: (w) => askSendFee(w), find: findProfile };

type Lookup = { state: 'idle' | 'looking' | 'none' | 'error' } | { state: 'found'; found: FoundProfile };

type Step = 'form' | 'review' | 'sending' | 'done';
type Tab = 'send' | 'ask';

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
  /** The person's own profile, for "Ask for money" and to catch sending to yourself */
  me?: { name: string; avatar: number } | null;
  /** Filled in from a goodcash.xyz/@name link */
  initialTo?: string;
  initialAmount?: string;
  initialTab?: Tab;
}

export const SendModal: React.FC<Props> = ({ wallet, balanceG, ngnPerUsd, celoUsd = null, onClose, onAddCelo, onSent, deps = liveDeps, me = null, initialTo = '', initialAmount = '', initialTab = 'send' }) => {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [step, setStep] = useState<Step>('form');
  const [to, setTo] = useState(initialTo);
  const [amount, setAmount] = useState(initialAmount);
  const [lookup, setLookup] = useState<Lookup>({ state: 'idle' });
  /** The person and wallet fixed when Review was tapped: the send goes exactly there, even if the name moves later */
  const [sendTo, setSendTo] = useState<{ wallet: string; name: string | null; avatar: number | null } | null>(null);
  const [fee, setFee] = useState<SendFee | null>(null);
  const [feeLoading, setFeeLoading] = useState(false);
  /** Which recipient and amount the fee was last read for, so Review never runs ahead of the fee check */
  const [feeFor, setFeeFor] = useState('');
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

  const typedName = nameFromInput(to);
  const nameMode = typedName !== null;
  const nameShapeOk = nameMode && NAME_RULE.test(typedName);
  const addrIssue = nameMode ? null : addressProblem(to, wallet);
  const found = lookup.state === 'found' ? lookup.found : null;
  const toSelf = !!found && found.wallet.toLowerCase() === wallet.toLowerCase();
  // The wallet this send would go to right now
  const recipient = nameMode ? (found && !toSelf ? found.wallet : null) : addrIssue ? null : to.trim();
  const recentNames = useMemo(() => recent.map((r) => r.name).filter((n): n is string => !!n), [recent]);
  const didYouMean = nameShapeOk && (lookup.state === 'found' || lookup.state === 'none') && !recentNames.includes(typedName) ? nearName(typedName, recentNames) : null;
  const amountWei = parseAmountG(amount);
  const amountG = amountWei ? Number(amountWei / 10n ** 14n) / 1e4 : 0;
  const tooMuch = amountG > balanceG + 1e-9;
  const priceReady = useLivePrice() !== null || !LIVE_QUOTES;
  const naira = amountG > 0 && ngnPerUsd && priceReady ? Math.floor(getCashoutRate(amountG, 123.48, ngnPerUsd).grossUsd * ngnPerUsd) : null;
  const feeNaira = fee && celoUsd && ngnPerUsd ? Math.max(1, Math.ceil(fee.needCelo * celoUsd * ngnPerUsd)) : null;
  const firstTime = !!recipient && !sentBefore(wallet, recipient);

  // Look up the typed @name (exact names only), or the pasted wallet's profile
  const lookupFor = nameMode ? (nameShapeOk ? `n:${typedName}` : '') : addrIssue ? '' : `w:${to.trim().toLowerCase()}`;
  useEffect(() => {
    setLookup({ state: lookupFor && nameMode ? 'looking' : 'idle' });
    if (!lookupFor || !deps.find) return;
    let live = true;
    const t = setTimeout(() => {
      const by = lookupFor.startsWith('n:') ? { name: lookupFor.slice(2) } : { wallet: lookupFor.slice(2) };
      void deps.find!(by).then((r) => {
        if (!live) return;
        setLookup(r === null ? { state: 'error' } : r === 'none' ? { state: 'none' } : { state: 'found', found: r });
      });
    }, nameMode ? 350 : 0);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookupFor]);

  // Whether the person you're sending to is verified with GoodDollar
  useEffect(() => {
    setVerified(null);
    if (!recipient) return;
    let live = true;
    void deps.isVerified(recipient).then((v) => live && setVerified(v), () => undefined);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipient]);

  // The fee needs a real address and amount; read it again when either changes
  useEffect(() => {
    if (!recipient || !amountWei || tooMuch) {
      setFee(null);
      setFeeLoading(false);
      return;
    }
    let live = true;
    setFeeLoading(true);
    const t = setTimeout(() => {
      void deps.readFee(wallet, recipient, amountWei).then((f) => {
        if (!live) return;
        setFee(f);
        setFeeFor(`${recipient}|${amountWei}`);
        setFeeLoading(false);
      });
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipient, amount, wallet]);

  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setTo(text.trim());
    } catch {
      // the browser refused: they can still paste into the box
    }
  };

  const review = () => {
    if (!recipient) return;
    setProblem(null);
    setSendTo({ wallet: recipient, name: found?.name ?? null, avatar: found?.avatar ?? null });
    setStep('review');
  };

  const send = async () => {
    if (!amountWei || !sendTo) return;
    const dest = sendTo.wallet;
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
            const f = await deps.readFee(wallet, dest, amountWei);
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
      h = await deps.send(wallet, dest, amountWei);
      setHash(h);
      await deps.confirm(h);
      saveRecent(wallet, { to: dest, amountG, at: Date.now(), ...(sendTo.name ? { name: sendTo.name, avatar: sendTo.avatar ?? 0 } : {}) });
      if (sendTo.name) rememberSentName(dest, sendTo.name);
      setStep('done');
      onSent?.({ hash: h, to: dest, amountG });
    } catch (e) {
      reportIssue('send_failed', e, h ? { txHash: h } : {});
      setProblem(friendlySendError(e));
      setStep('review');
    }
  };

  const addressHint = nameMode
    ? typedName.length >= 3 && !nameShapeOk
      ? 'Names are 3 to 20 small letters or numbers.'
      : toSelf
        ? 'This is you.'
        : lookup.state === 'none'
          ? `No one has the name @${typedName}. Check the spelling.`
          : lookup.state === 'error'
            ? "Couldn't look up that name. Check your connection and try again."
            : null
    : to && addrIssue && addrIssue !== 'empty'
      ? ADDRESS_MESSAGE[addrIssue]
      : null;
  const amountHint = amountWei && tooMuch ? "That's more G$ than you have." : null;
  const noCelo = !!fee && !fee.enough;
  // GoodCash pays the network fee for a verified sender who is short of CELO
  const freeFee = noCelo && !!deps.askFee && senderVerified && !feeRefused;
  // A fee that could not be read does not block: the wallet itself refuses a send it cannot pay for
  const feeChecked = !!recipient && !!amountWei && feeFor === `${recipient}|${amountWei}`;
  const canReview = !!recipient && !!amountWei && !tooMuch && feeChecked && !feeLoading && (fee === null || fee.enough || freeFee);
  const freeTag = <span className="gc-send__free">Free</span>;

  const shownTo = sendTo?.name ? `@${sendTo.name}` : shortAddress(sendTo?.wallet ?? to.trim());

  if (step === 'done') {
    return (
      <Modal label="Sent" title="Sent" onClose={onClose} z={130} footer={<button type="button" className="gc-btn gc-hit" onClick={onClose}>Done</button>}>
        <div className="gc-send__done">
          <span className="gc-send__tick" aria-hidden="true"><Icon name="check" size={28} /></span>
          <b className="gc-send__big">{fmtG(amountG)} G$ sent</b>
          <p className="gc-sm" style={{ margin: 0 }}>To {shownTo}. It shows in their wallet in a few seconds.</p>
          {hash && (
            <a className="gc-send__link" href={`https://celo.blockscout.com/tx/${hash}`} target="_blank" rel="noopener noreferrer">
              See receipt <Icon name="external" size={14} />
            </a>
          )}
        </div>
      </Modal>
    );
  }

  if ((step === 'review' || step === 'sending') && sendTo) {
    const busy = step === 'sending';
    const grouped = groupAddress(sendTo.wallet).split(' ');
    return (
      <Modal
        label="Check and send"
        title="Check and send"
        onClose={busy ? () => undefined : onClose}
        z={130}
        footer={
          <div className="gc-send__actions">
            <button type="button" className="gc-btn gc-hit" disabled={busy} onClick={() => void send()}>
              {busy ? (gettingFee ? 'Getting the network fee…' : hash ? 'Sending…' : signedInWithEmail() ? 'Sending…' : 'Confirm in your wallet…') : `Send ${fmtG(amountG)} G$`}
            </button>
            <button type="button" className="gc-btn gc-btn--white gc-hit" disabled={busy} onClick={() => setStep('form')}>Back</button>
          </div>
        }
      >
        <div className="gc-send__who">
          {sendTo.avatar !== null ? (
            <Avatar index={sendTo.avatar} size={64} />
          ) : (
            <span className="gc-send__av gc-send__av--big" aria-hidden="true">{sendTo.wallet.slice(2, 4).toUpperCase()}</span>
          )}
          <b className="gc-send__whoname">{sendTo.name ? `@${sendTo.name}` : 'Wallet'}</b>
          {verified && (
            <span className="gc-send__ok"><Icon name="check" size={14} /> Verified with GoodDollar</span>
          )}
          <span className="gc-send__whoaddr" data-testid="send-to" aria-label={`Wallet ${sendTo.wallet}`}>
            {grouped.slice(0, 5).join(' ')}
            <br />
            {grouped.slice(5).join(' ')}
          </span>
        </div>
        <div className="gc-card gc-send__box">
          <div className="gc-row gc-send__line"><span>You send</span><b>{fmtG(amountG)} G$</b></div>
          {naira !== null && <div className="gc-row gc-send__line"><span>Worth</span><b>₦{naira.toLocaleString('en-US')}</b></div>}
          {fee && (freeFee ? (
            <div className="gc-row gc-send__line"><span>Network fee</span><span className="gc-send__free">Free, paid by GoodCash</span></div>
          ) : (
            <div className="gc-row gc-send__line"><span>Network fee</span><b>{fmtCelo(fee.needCelo)} CELO{feeNaira ? ` (₦${feeNaira.toLocaleString('en-US')})` : ''}</b></div>
          ))}
        </div>
        <div className="gc-send__warn" role="note">
          <Icon name="info" size={18} />
          <span>
            {firstTime
              ? sendTo.name
                ? `First send to @${sendTo.name}. Check the picture and name. A send can't be undone.`
                : "First send to this wallet. Check the address. A send can't be undone."
              : "Check before you send. A send can't be undone."}
          </span>
        </div>
        {problem && <div className="gc-send__warn gc-send__warn--bad" role="alert"><Icon name="info" size={18} /><span>{problem}</span></div>}
      </Modal>
    );
  }

  const tabs = (
    <div className="gc-send__tabs" role="tablist" aria-label="Send or ask">
      <button type="button" role="tab" aria-selected={tab === 'send'} className="gc-send__tab gc-hit" onClick={() => setTab('send')}>Send</button>
      <button type="button" role="tab" aria-selected={tab === 'ask'} className="gc-send__tab gc-hit" onClick={() => setTab('ask')}>Request</button>
    </div>
  );

  if (tab === 'ask') {
    return <AskForMoney me={me} ngnPerUsd={ngnPerUsd} tabs={tabs} onClose={onClose} />;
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
          <button type="button" className="gc-btn gc-hit gc-send__go" disabled={!canReview} onClick={review}>Review</button>
        )
      }
    >
      {tabs}
      <div>
        <label className="gc-lab block mb-1.5" htmlFor="send-to">To</label>
        <div className="gc-send__field">
          <input
            id="send-to"
            type="text"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            maxLength={64}
            value={to}
            onChange={(e) => setTo(e.target.value.replace(/\s/g, ''))}
            placeholder="@name or wallet address"
          />
          <button type="button" className="gc-send__chip gc-hit" onClick={() => void paste()}>Paste</button>
        </div>
        {nameMode && lookup.state === 'looking' && <div className="gc-sm gc-send__hint">Looking…</div>}
        {found && !toSelf && (
          <div className="gc-send__match" data-testid="send-match">
            <Avatar index={found.avatar} size={40} />
            <span className="gc-send__matchtext">
              <b>@{found.name}</b>
              <small>{shortAddress(found.wallet)}</small>
            </span>
            {verified && <span className="gc-send__ok gc-send__ok--sm"><Icon name="check" size={12} /> Verified</span>}
          </div>
        )}
        {addressHint && <div className="gc-send__err" role="alert">{addressHint}</div>}
        {didYouMean && (
          <button type="button" className="gc-send__mean gc-hit" onClick={() => setTo(`@${didYouMean}`)}>
            Did you mean @{didYouMean}?
          </button>
        )}
      </div>

      {recent.length > 0 && !to && (
        <div className="gc-send__recent">
          <span className="gc-lab">Recent</span>
          {recent.map((r) => (
            <button key={r.to} type="button" className="gc-send__rc gc-hit" onClick={() => setTo(r.name ? `@${r.name}` : r.to)}>
              {r.name && r.avatar !== undefined ? <Avatar index={r.avatar} size={34} /> : <span className="gc-send__av" aria-hidden="true">{r.to.slice(2, 4).toUpperCase()}</span>}
              <span>
                {r.name ? `@${r.name}` : shortAddress(r.to)}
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
          <div className="gc-row gc-send__line"><span>Network fee</span>{freeTag}</div>
        </div>
      )}
      {fee && !noCelo && (
        <div className="gc-card gc-send__box">
          <div className="gc-row gc-send__line"><span>Network fee</span><b>{fmtCelo(fee.needCelo)} CELO{feeNaira ? ` (₦${feeNaira.toLocaleString('en-US')})` : ''}</b></div>
        </div>
      )}
      {feeLoading && !fee && !!recipient && !!amountWei && !tooMuch && <div className="gc-sm gc-send__hint">Checking the network fee…</div>}
      {noCelo && fee && !freeFee && (
        <div className="gc-send__warn" role="alert">
          <Icon name="info" size={18} />
          <span>{feeRefused ? "We couldn't cover the network fee this time. " : ''}You need a little CELO for the network fee ({fmtCelo(fee.needCelo)} CELO{feeNaira ? `, ₦${feeNaira.toLocaleString('en-US')}` : ''}).</span>
        </div>
      )}
    </Modal>
  );
};

/** Ask for money: a goodcash.xyz/@name link anyone can pay (board "Send to @name", 21 Dec 2026) */
const AskForMoney: React.FC<{ me: { name: string; avatar: number } | null; ngnPerUsd: number | null; tabs: React.ReactNode; onClose: () => void }> = ({ me, ngnPerUsd, tabs, onClose }) => {
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [said, setSaid] = useState<string | null>(null);
  const linkRef = useRef<HTMLSpanElement>(null);
  const amt = cleanAskAmount(amount);
  const badAmount = amount.trim() !== '' && amt === null;
  const priceReady = useLivePrice() !== null || !LIVE_QUOTES;
  const naira = amt && ngnPerUsd && priceReady ? Math.floor(getCashoutRate(amt, 123.48, ngnPerUsd).grossUsd * ngnPerUsd) : null;
  const link = me ? askLink(me.name, amt, note) : '';

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setSaid('Link copied.');
    } catch {
      // The browser refused: select the link so they can copy it themselves
      const el = linkRef.current;
      if (el) {
        const r = document.createRange();
        r.selectNodeContents(el);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(r);
      }
      setSaid('Hold the link to copy it.');
    }
  };
  const share = async () => {
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'Pay me on GoodCash', text: amt ? `Please send me ${fmtG(amt)} G$ on GoodCash` : 'Send me G$ on GoodCash', url: link });
        return;
      } catch (e) {
        if ((e as Error)?.name === 'AbortError') return;
      }
    }
    await copy();
  };

  return (
    <Modal
      label="Request G$"
      title="Request G$"
      onClose={onClose}
      z={130}
      footer={
        <div className="gc-send__actions">
          <button type="button" className="gc-btn gc-hit" disabled={!me || badAmount} onClick={() => void share()}>Share link</button>
          <button type="button" className="gc-btn gc-btn--white gc-hit" disabled={!me || badAmount} onClick={() => void copy()}>Copy link</button>
        </div>
      }
    >
      {tabs}
      <div>
        <label className="gc-lab block mb-1.5" htmlFor="ask-amount">Amount (optional)</label>
        <div className="gc-send__field">
          <input id="ask-amount" type="text" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => { setAmount(e.target.value.replace(/[^\d.,]/g, '')); setSaid(null); }} placeholder="Any amount" className="gc-send__amt" />
          <span className="gc-send__unit">G$</span>
        </div>
        <div className={badAmount ? 'gc-send__err' : 'gc-sm gc-send__hint'} role={badAmount ? 'alert' : undefined}>
          {badAmount ? 'Use a number, with up to 2 decimals.' : naira ? `Worth ₦${naira.toLocaleString('en-US')}.` : 'Leave it empty and they choose the amount.'}
        </div>
      </div>
      <div>
        <label className="gc-lab block mb-1.5" htmlFor="ask-note">What's it for? (optional)</label>
        <div className="gc-send__field">
          <input id="ask-note" type="text" autoComplete="off" maxLength={NOTE_MAX} value={note} onChange={(e) => { setNote(e.target.value); setSaid(null); }} placeholder="Rice for Saturday" />
        </div>
      </div>
      <div className="gc-card gc-send__box">
        <span className="gc-lab">Your link</span>
        {me ? (
          <div className="gc-send__linkrow">
            <Avatar index={me.avatar} size={34} />
            <span ref={linkRef} className="gc-send__linktext">{link.replace(/^https:\/\//, '').replace(/\?.*$/, '')}</span>
          </div>
        ) : (
          <span className="gc-sm">Getting your name…</span>
        )}
        <span className="gc-sm">{note.trim() && cleanNote(note) === '' ? "Links can't go in the note, so it's left out." : 'Anyone with the link can pay you.'}</span>
      </div>
      {said && <div className="gc-sm gc-send__said" role="status">{said}</div>}
    </Modal>
  );
};
