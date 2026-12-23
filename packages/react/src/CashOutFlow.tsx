import React, { useEffect, useId, useMemo, useState } from 'react';
import { GoodCashError, gToWei, type Bank, type CameBack, type CashOut, type CashOutStep, type CreatedResend, type Signer } from '@goodcash/sdk';
import { useGoodCash } from './context';
import { useBalance, useBanks, useCameBack, useCashOut, useCashOutStatus, useQuote, useVerifyAccount } from './hooks';
import { injectStyles } from './styles';
import { themeVars } from './theme';

export type CashOutEvent =
  | { type: 'cashout.created'; cashOut: CashOut }
  | { type: 'cashout.sent'; cashOut: CashOut }
  | { type: 'cashout.paid'; cashOut: CashOut }
  | { type: 'cashout.failed'; cashOut: CashOut }
  | { type: 'closed' };

export interface CashOutFlowProps {
  /** The customer's wallet. Defaults to the browser wallet (window.ethereum) when there is one. */
  signer?: Signer;
  /** The wallet address, when the signer cannot tell (send functions) */
  wallet?: `0x${string}`;
  defaultAmountG?: string | number;
  partnerRef?: string;
  onEvent?: (e: CashOutEvent) => void;
  /** Shows a close button when given */
  onClose?: () => void;
  /** Heading id for dialogs */
  titleId?: string;
}

const naira = (n: number) => `₦${Math.round(n).toLocaleString('en-US')}`;
/** Whole G$ with up to 2 decimals, rounded down so 'Use all' never asks for more than the wallet holds. */
const weiToG = (wei: bigint) => {
  const cents = wei / 10n ** 16n;
  return `${cents / 100n}${cents % 100n ? `.${String(cents % 100n).padStart(2, '0').replace(/0$/, '')}` : ''}`;
};
const gText = (n: number | string) => `${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })} G$`;

const WORKING: Record<CashOutStep, string> = {
  checking: 'Checking your wallet…',
  creating: 'Preparing your payout…',
  confirm_in_wallet: 'Confirm in your wallet. Open your wallet app, tap Confirm, then come back here.',
  confirming: 'Sending…',
  reporting: 'Sending…',
  done: 'Sent.',
};

/** again: send to your bank again (money that came back to the wallet), board https://claude.ai/artifact/2ZQTiB3LcSKPQvLvTUPdHK */
type Stage = 'amount' | 'bank' | 'review' | 'working' | 'tracking' | 'again';

function defaultSigner(): Signer | undefined {
  const eth = typeof window !== 'undefined' ? (window as unknown as { ethereum?: Signer }).ethereum : undefined;
  return eth ?? undefined;
}

export function CashOutFlow({ signer, wallet, defaultAmountG, partnerRef, onEvent, onClose, titleId }: CashOutFlowProps) {
  injectStyles();
  const { theme, client } = useGoodCash();
  const [dark, setDark] = useState(false);
  useEffect(() => {
    if (theme.mode !== 'auto' || typeof window === 'undefined' || !window.matchMedia) return setDark(theme.mode === 'dark');
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    setDark(mq.matches);
    const on = () => setDark(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, [theme.mode]);
  const vars = useMemo(() => themeVars(theme, dark), [theme, dark]);

  const [stage, setStage] = useState<Stage>('amount');
  const [amount, setAmount] = useState(defaultAmountG === undefined ? '' : String(defaultAmountG));
  const [bank, setBank] = useState<Bank | null>(null);
  const [account, setAccount] = useState('');
  const [search, setSearch] = useState('');
  const { quote, error: quoteError, loading: quoting } = useQuote(amount);
  const { banks, error: banksError, loading: banksLoading } = useBanks();
  const { accountName, error: nameError, loading: naming } = useVerifyAccount(bank?.code ?? '', account);
  const run = useCashOut();
  const [trackId, setTrackId] = useState<string | null>(null);
  const status = useCashOutStatus(trackId);
  const ownTitle = useId();
  const amountId = useId();
  const acctId = useId();
  const searchId = useId();
  const ids = { title: titleId ?? ownTitle, amount: amountId, acct: acctId, search: searchId };

  const live = status.cashOut ?? run.cashOut;

  // The wallet, without asking it to connect: given, or already connected in the browser wallet
  const [knownWallet, setKnownWallet] = useState<string | null>(wallet ?? null);
  useEffect(() => {
    if (wallet) return setKnownWallet(wallet);
    const s = (signer ?? defaultSigner()) as { request?: (a: { method: string }) => Promise<unknown> } | undefined;
    if (!s || typeof s.request !== 'function') return;
    let on = true;
    s.request({ method: 'eth_accounts' })
      .then((a) => on && Array.isArray(a) && typeof a[0] === 'string' && setKnownWallet(a[0]))
      .catch(() => undefined);
    return () => {
      on = false;
    };
  }, [wallet, signer]);
  const owner = knownWallet ?? live?.wallet ?? null;

  // Send to your bank again
  const refundedNow = stage === 'tracking' && live?.status === 'refunded';
  const came = useCameBack(owner, { watch: refundedNow });
  const backHere = refundedNow ? came.items.find((c) => c.id === live!.id) : undefined;
  const offer = stage === 'amount' ? came.ready[0] : undefined;
  const [againOf, setAgainOf] = useState<CameBack | null>(null);
  const [created, setCreated] = useState<CreatedResend | null>(null);
  const [againError, setAgainError] = useState<string | null>(null);
  const [againBusy, setAgainBusy] = useState(false);
  const [againStep, setAgainStep] = useState<CashOutStep | null>(null);
  const [newBank, setNewBank] = useState(false);
  const [isAgain, setIsAgain] = useState(false);
  const errText = (e: unknown) => (e instanceof GoodCashError ? e.message : 'Something went wrong. Nothing was sent. Please try again.');

  async function prepareAgain(item: CameBack, recipient?: { bankCode: string; accountNumber: string; accountName: string }) {
    if (!owner) return;
    setIsAgain(true);
    setAgainOf(item);
    setStage('again');
    setAgainBusy(true);
    setAgainError(null);
    setCreated(null);
    try {
      setCreated(await client.createResend({ id: item.id, wallet: owner, recipient }));
    } catch (e) {
      setAgainError(errText(e));
    } finally {
      setAgainBusy(false);
    }
  }

  async function confirmAgain() {
    if (!created || !owner) return;
    setStage('working');
    setAgainStep(null);
    setAgainError(null);
    try {
      const out = await client.signResend(created, {
        wallet: owner,
        signer: signer ?? defaultSigner(),
        onStep: (st, c) => {
          setAgainStep(st);
          if (st === 'confirm_in_wallet' && c) onEvent?.({ type: 'cashout.created', cashOut: c });
        },
      });
      onEvent?.({ type: 'cashout.sent', cashOut: out.cashOut });
      setTrackId(out.cashOut.id);
      setStage('tracking');
    } catch (e) {
      setAgainError(errText(e));
      setStage('again');
    }
  }
  useEffect(() => {
    if (!status.cashOut) return;
    if (status.cashOut.status === 'paid') onEvent?.({ type: 'cashout.paid', cashOut: status.cashOut });
    if (['failed', 'refunded', 'expired'].includes(status.cashOut.status)) onEvent?.({ type: 'cashout.failed', cashOut: status.cashOut });
  }, [status.cashOut?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const shownBanks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return banks.filter((b) => !q || b.name.toLowerCase().includes(q));
  }, [banks, search]);

  const { balance } = useBalance(wallet);
  const amountWei = gToWei(amount.trim());
  const tooMuch = balance !== null && amountWei !== null && amountWei > balance;
  const balanceText = balance === null ? null : gText(weiToG(balance));
  const enough = !!quote && quote.enough && !tooMuch;
  const stepIndex = { amount: 0, bank: 1, review: 2, working: 3, tracking: 3, again: 2 }[stage];

  async function confirm() {
    if (!quote || !bank || !accountName) return;
    const s = signer ?? defaultSigner();
    setStage('working');
    const out = await run.start(
      { signer: s, wallet, amountG: amount, recipient: { bankCode: bank.code, accountNumber: account, accountName }, quote, partnerRef },
      (step, c) => {
        if (step === 'confirm_in_wallet' && c) onEvent?.({ type: 'cashout.created', cashOut: c });
      }
    );
    if (out) {
      onEvent?.({ type: 'cashout.sent', cashOut: out.cashOut });
      setTrackId(out.cashOut.id);
      setStage('tracking');
    } else {
      setStage('review');
    }
  }

  const noWallet = !signer && !defaultSigner() && client.mode === 'live';

  return (
    <div className="gcw" style={vars as React.CSSProperties} data-goodcash-flow="">
      <div className="gcw-top">
        <h2 className="gcw-h" id={ids.title}>
          {isAgain ? 'Send to your bank again' : 'Cash out to your bank'}
        </h2>
        {onClose && (
          <button type="button" className="gcw-x" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        )}
      </div>
      {!isAgain && (
      <div className="gcw-steps" aria-hidden>
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={`gcw-step ${i < stepIndex ? 'gcw-step--done' : i === stepIndex ? 'gcw-step--on' : ''}`} />
        ))}
      </div>
      )}
      {client.mode === 'test' && <p className="gcw-note">Test mode: no real money moves.</p>}

      {stage === 'amount' && (
        <>
          {offer && (
            <div className="gcw-card gcw-card--back" role="status">
              <span className="gcw-lab">Money came back</span>
              <b className="gcw-mid">Your {naira(offer.naira)} cash out wasn't paid</b>
              <p className="gcw-sub">The money is back in your wallet. Send it to your bank again.</p>
              <button type="button" className="gcw-btn" onClick={() => void prepareAgain(offer)}>
                Send to my bank again
              </button>
            </div>
          )}
          <div className="gcw-card">
            <label className="gcw-lab" htmlFor={ids.amount}>
              How much G$?
            </label>
            <input
              id={ids.amount}
              className="gcw-input"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))}
            />
            {balanceText && (
              <div className="gcw-row">
                <span>You have {balanceText}</span>
                {balance! > 0n && (
                  <button type="button" className="gcw-link" onClick={() => setAmount(weiToG(balance!))}>
                    Use all
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="gcw-card gcw-card--ok" aria-live="polite">
            <span className="gcw-lab">You get</span>
            <div className="gcw-big">{quote ? naira(quote.receive.naira) : quoting ? '…' : '₦0'}</div>
            {quote && <div className="gcw-row">At least {naira(quote.receive.minimumNaira)}</div>}
          </div>
          {tooMuch && <p className="gcw-err">That's more G$ than your wallet holds. You have {balanceText}.</p>}
          {quote && !quote.enough && !tooMuch && <p className="gcw-note">The smallest cash out is {gText(quote.minimumG)}.</p>}
          {quoteError && <p className="gcw-err">{quoteError.message}</p>}
          <button type="button" className="gcw-btn" disabled={!enough} onClick={() => setStage('bank')}>
            Next
          </button>
        </>
      )}

      {stage === 'bank' && (
        <>
          <div className="gcw-card">
            <label className="gcw-lab" htmlFor={ids.search}>
              Your bank
            </label>
            <input id={ids.search} className="gcw-input" type="search" placeholder="Search banks" value={search} onChange={(e) => setSearch(e.target.value)} />
            <div className="gcw-banks" role="listbox" aria-label="Banks">
              {banksLoading && <span>Loading banks…</span>}
              {shownBanks.map((b) => (
                <button key={b.code} type="button" role="option" aria-selected={bank?.code === b.code} className="gcw-bank" onClick={() => setBank(b)}>
                  {b.name}
                  {bank?.code === b.code && <span aria-hidden> ✓</span>}
                </button>
              ))}
              {!banksLoading && shownBanks.length === 0 && <span>No bank matches “{search}”. Check the spelling.</span>}
            </div>
            {banksError && <p className="gcw-err">{banksError.message}</p>}
          </div>
          <div className="gcw-card">
            <label className="gcw-lab" htmlFor={ids.acct}>
              Account number
            </label>
            <input
              id={ids.acct}
              className="gcw-input"
              inputMode="numeric"
              autoComplete="off"
              maxLength={10}
              placeholder="10 digits"
              value={account}
              onChange={(e) => setAccount(e.target.value.replace(/\D/g, '').slice(0, 10))}
            />
            <div aria-live="polite">
              {naming && <p className="gcw-sub">Checking the account name…</p>}
              {accountName && (
                <p className="gcw-sub">
                  <b>{accountName}</b>
                </p>
              )}
              {nameError && <p className="gcw-err">{nameError.message}</p>}
            </div>
          </div>
          <button
            type="button"
            className="gcw-btn"
            disabled={!accountName}
            onClick={() => (newBank && againOf && bank && accountName ? void prepareAgain(againOf, { bankCode: bank.code, accountNumber: account, accountName }) : setStage('review'))}
          >
            Review
          </button>
          <button type="button" className="gcw-btn gcw-btn--ghost" onClick={() => setStage(newBank ? 'again' : 'amount')}>
            Back
          </button>
        </>
      )}

      {stage === 'review' && quote && bank && accountName && (
        <>
          <div className="gcw-card gcw-card--ok">
            <span className="gcw-lab">You get</span>
            <div className="gcw-big">{naira(quote.receive.naira)}</div>
            <div className="gcw-row">
              for {gText(amount)}. At least {naira(quote.receive.minimumNaira)}.
            </div>
          </div>
          <div className="gcw-card">
            <span className="gcw-lab">Paid to</span>
            <div>
              <b>{accountName}</b>
            </div>
            <div className="gcw-row">
              {bank.name} · ••••{account.slice(-4)}
            </div>
          </div>
          <div className="gcw-card">
            <span className="gcw-lab">Fees</span>
            {quote.fees.map((f) => (
              <div className="gcw-row" key={f.type}>
                <span>{f.label}</span>
                <span>{f.amountG ? `−${gText(f.amountG)}` : f.naira !== undefined ? naira(f.naira) : ''}</span>
              </div>
            ))}
            <div className="gcw-row">
              <span>Network fee</span>
              <span>paid in CELO from your wallet</span>
            </div>
          </div>
          {run.error && <p className="gcw-err">{run.error.message}</p>}
          {noWallet && <p className="gcw-err">Connect a wallet first.</p>}
          <p className="gcw-note">
            <b>You'll confirm once in your wallet.</b> Your G$ only leaves your wallet when you confirm.
          </p>
          <button type="button" className="gcw-btn" disabled={noWallet} onClick={confirm}>
            Confirm cash out
          </button>
          <button type="button" className="gcw-btn gcw-btn--ghost" onClick={() => setStage('bank')}>
            Back
          </button>
        </>
      )}

      {stage === 'again' && (
        <>
          {againBusy && (
            <div className="gcw-card" role="status">
              <div className="gcw-spin" aria-hidden />
              <p className="gcw-sub" style={{ textAlign: 'center' }}>Getting this ready…</p>
            </div>
          )}
          {created && !againBusy && (
            <>
              <div className="gcw-card gcw-card--ok">
                <span className="gcw-lab">You get</span>
                <div className="gcw-big">{naira(created.receive.naira)}</div>
                <div className="gcw-row">At today's rate. At least {naira(created.receive.minimumNaira)}.</div>
              </div>
              <div className="gcw-card">
                <span className="gcw-lab">Paid to</span>
                <div>
                  <b>{created.bank.accountName}</b>
                </div>
                <div className="gcw-row">
                  <span>
                    {created.bank.institutionName} ••••{created.bank.last4}
                  </span>
                  <button
                    type="button"
                    className="gcw-link"
                    onClick={() => {
                      setNewBank(true);
                      setStage('bank');
                    }}
                  >
                    Change bank
                  </button>
                </div>
              </div>
              {!newBank && <p className="gcw-note gcw-note--warn">Last time this bank couldn't be paid. Check the account number is right, or change the bank.</p>}
              <div className="gcw-card">
                <span className="gcw-lab">Fees</span>
                {created.fees.length === 0 && (
                  <div className="gcw-row">
                    <span>GoodCash fee</span>
                    <span>Free</span>
                  </div>
                )}
                {created.fees.map((f) => (
                  <div className="gcw-row" key={f.type}>
                    <span>{f.label}</span>
                    <span>{naira(f.naira)}</span>
                  </div>
                ))}
                <div className="gcw-row">
                  <span>Network fee</span>
                  <span>paid in CELO from your wallet</span>
                </div>
              </div>
            </>
          )}
          {againError && <p className="gcw-err">{againError}</p>}
          {created && !againBusy && (
            <>
              <p className="gcw-note">
                <b>You'll confirm once in your wallet.</b> Your money only leaves your wallet when you confirm.
              </p>
              <button type="button" className="gcw-btn" onClick={() => void confirmAgain()}>
                Confirm
              </button>
            </>
          )}
          <button
            type="button"
            className="gcw-btn gcw-btn--ghost"
            onClick={() => {
              setIsAgain(false);
              setNewBank(false);
              setCreated(null);
              setAgainError(null);
              came.refresh();
              setStage('amount');
            }}
          >
            Back
          </button>
        </>
      )}

      {stage === 'working' && (
        <div className="gcw-card" aria-live="polite" role="status">
          <div className="gcw-spin" aria-hidden />
          <p className="gcw-sub" style={{ textAlign: 'center' }}>
            {isAgain ? (againStep ? WORKING[againStep] : 'Working on it…') : run.step ? WORKING[run.step] : 'Working on it…'}
          </p>
        </div>
      )}

      {stage === 'tracking' && live && (
        <div aria-live="polite" role="status">
          {live.status === 'paid' ? (
            <div className="gcw-card gcw-card--ok">
              <span className="gcw-lab">Paid</span>
              <div className="gcw-big">{naira(live.receive.naira)}</div>
              <p className="gcw-sub">is in your bank account. Thank you!</p>
            </div>
          ) : live.status === 'refunded' ? (
            <>
              <div className="gcw-card">
                <span className="gcw-lab">Not paid</span>
                <b className="gcw-mid">Your bank couldn't be paid</b>
                <p className="gcw-sub">{backHere?.canResend ? "Your money came back to your wallet. It's safe there." : 'Your money is coming back to your wallet. It will be safe there.'}</p>
                <div className="gcw-row">
                  <span>Reference</span>
                  <span>{live.id.slice(0, 8)}</span>
                </div>
              </div>
              {backHere?.canResend && (
                <>
                  <p className="gcw-note">
                    <b>You can send it again.</b> Check the bank details first. A wrong account number is the usual reason.
                  </p>
                  <button type="button" className="gcw-btn" onClick={() => void prepareAgain(backHere)}>
                    Send to my bank again
                  </button>
                </>
              )}
            </>
          ) : ['failed', 'expired'].includes(live.status) ? (
            <div className="gcw-card">
              <span className="gcw-lab">Not paid</span>
              <p className="gcw-sub">The payout could not be completed. Please contact support with your reference.</p>
              <div className="gcw-row">Reference: {live.id.slice(0, 8)}</div>
            </div>
          ) : (
            <div className="gcw-card">
              <div className="gcw-spin" aria-hidden />
              <p className="gcw-sub" style={{ textAlign: 'center' }}>
                Your money is on its way to your bank. This usually takes a few minutes. You can close this; it will still arrive.
              </p>
            </div>
          )}
          {onClose && (
            <button type="button" className="gcw-btn gcw-btn--ghost" onClick={onClose}>
              Done
            </button>
          )}
        </div>
      )}

      <p className="gcw-foot">Powered by GoodCash</p>
    </div>
  );
}
