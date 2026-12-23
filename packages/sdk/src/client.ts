import { checkCashOutTransaction, checkResendTransaction, CELO_RPC_DEFAULT, encodeBalanceOf, G_DOLLAR, readWord, ROUTER_V2, USDT, type Hex } from './core';
import { GoodCashError, type GoodCashErrorCode } from './errors';
import type { Bank, CameBack, CashOut, CreatedCashOut, CreatedResend, Limits, Mode, NetworkFeeInfo, Page, PartnerInfo, Quote, Recipient, RotatedKey, TopUp, TopUpAsset, TopUpQuote } from './types';
import { findPaymentOnChain, sendTransaction, signerAddress, sleep, type Signer } from './wallet';

export const DEFAULT_BASE_URL = 'https://api.goodcash.xyz';
export const SDK_VERSION = '0.3.0';
const FINAL: CashOut['status'][] = ['paid', 'failed', 'refunded', 'expired'];
const TOPUP_FINAL: TopUp['status'][] = ['delivered', 'failed', 'expired'];
/** Used in test mode when no wallet is connected (test cash outs never touch a wallet). */
export const TEST_WALLET = '0x0000000000000000000000000000000000007e57' as const;

export interface GoodCashOptions {
  /** gc_pk_live_... / gc_pk_test_...: safe in browsers and apps (only works from your allowed sites/apps) */
  publishableKey?: string;
  /** gc_sk_live_... / gc_sk_test_...: servers only. Refused in browsers. */
  secretKey?: string;
  /** Your registered app id, for native apps and WebViews without a web origin */
  appId?: string;
  baseUrl?: string;
  /** Celo RPC used only to find a payment after a lost wallet reply */
  rpcUrl?: string;
  /** The GoodCash router the SDK will let a wallet pay into. Leave it alone outside tests. */
  routerAddress?: `0x${string}`;
  fetch?: typeof fetch;
}

export type CashOutStep = 'checking' | 'creating' | 'confirm_in_wallet' | 'confirming' | 'reporting' | 'done';

export interface CashOutArgs {
  /** The wallet that holds the G$ and signs. See Signer. Optional with test keys. */
  signer?: Signer;
  /** The wallet address. Optional for browser wallets (read from the wallet); required for a send function. */
  wallet?: `0x${string}`;
  amountG: string | number;
  recipient: Recipient;
  /** The quote you showed the customer: its feePercent is checked by the server, so fees never differ from what was shown */
  quote: Pick<Quote, 'feePercent'>;
  partnerRef?: string;
  /** Re-use the same key when retrying the same attempt; one is made for you otherwise */
  idempotencyKey?: string;
  onStep?: (step: CashOutStep, cashOut?: CashOut) => void;
  /** Skip the CELO network-fee check (server wallets that manage their own gas) */
  skipNetworkFeeCheck?: boolean;
}

function randomKey(): string {
  const b = new Uint8Array(16);
  globalThis.crypto.getRandomValues(b);
  return `sdk_${Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * A G$ amount as typed ("5000", "0.5", up to 6 decimals) to the token's smallest unit (18 decimals), the same way the
 * server does it. Null when it is not a plain positive amount.
 */
export function gToWei(text: string): bigint | null {
  if (!/^\d+(\.\d{1,6})?$/.test(text)) return null;
  const [whole, frac = ''] = text.split('.');
  const wei = BigInt(whole) * 10n ** 18n + BigInt(frac.padEnd(18, '0'));
  return wei > 0n ? wei : null;
}

export class GoodCash {
  readonly mode: Mode;
  private readonly key: string;
  private readonly baseUrl: string;
  private readonly rpcUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly appId?: string;
  private readonly router: string;

  constructor(opts: GoodCashOptions) {
    const key = opts.secretKey ?? opts.publishableKey;
    if (!key) throw new GoodCashError('unauthorized', { message: 'Pass publishableKey (browsers, apps) or secretKey (servers).' });
    if (opts.secretKey && typeof (globalThis as { document?: unknown }).document !== 'undefined') {
      throw new GoodCashError('secret_key_in_browser', { detail: 'Never put a secret key in a web page. Use your publishable key here and keep the secret key on your server.' });
    }
    const m = /^gc_(pk|sk)_(live|test)_/.exec(key);
    if (!m) throw new GoodCashError('unauthorized', { detail: 'Keys start with gc_pk_ or gc_sk_.' });
    if (opts.secretKey && m[1] !== 'sk') throw new GoodCashError('unauthorized', { detail: 'secretKey must start with gc_sk_.' });
    if (opts.publishableKey && !opts.secretKey && m[1] !== 'pk') throw new GoodCashError('unauthorized', { detail: 'publishableKey must start with gc_pk_.' });
    this.key = key;
    this.mode = m[2] as Mode;
    this.baseUrl = (opts.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.rpcUrl = opts.rpcUrl ?? CELO_RPC_DEFAULT;
    this.fetchImpl = opts.fetch ?? ((...a: Parameters<typeof fetch>) => globalThis.fetch(...a));
    this.appId = opts.appId;
    this.router = (opts.routerAddress ?? ROUTER_V2).toLowerCase();
  }

  /**
   * The G$ a wallet holds right now, read from Celo, in the token's smallest unit (18 decimals). Null with a test key
   * (test cash outs never move G$, so there is nothing to check).
   */
  async balanceG(wallet: string): Promise<bigint | null> {
    if (this.mode === 'test') return null;
    if (!/^0x[0-9a-fA-F]{40}$/.test(wallet)) throw new GoodCashError('invalid_request', { message: 'That is not a wallet address.' });
    const res = await this.fetchImpl(this.rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: G_DOLLAR, data: encodeBalanceOf(wallet as Hex) }, 'latest'] }),
    });
    const body = (await res.json()) as { result?: string; error?: { message?: string } };
    if (!res.ok || body.error || typeof body.result !== 'string') throw new GoodCashError('unavailable', { message: 'Could not read your G$ balance.' });
    return readWord(body.result, 0);
  }

  // ---------------------------------------------------------------------------- raw API
  private async api<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; data: T }> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.key}`,
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(this.appId ? { 'X-GoodCash-App': this.appId } : {}),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (e) {
      throw new GoodCashError('network_error', { detail: String((e as Error)?.message ?? e), cause: e });
    }
    const requestId = res.headers.get('GoodCash-Request-Id') ?? undefined;
    const data = (await res.json().catch(() => ({}))) as T & { error?: { code?: string; message?: string; detail?: string } };
    if (!res.ok) {
      const e = data?.error;
      throw new GoodCashError((e?.code as GoodCashErrorCode) ?? 'unavailable', { message: e?.message, detail: e?.detail, status: res.status, requestId });
    }
    return { status: res.status, data };
  }

  partner(): Promise<PartnerInfo> {
    return this.api<PartnerInfo>('GET', '/v1/partner').then((r) => r.data);
  }

  // ---------------------------------------------------------------------------- your account (secret key, server only)
  private requireSecretKey(what: string): void {
    if (!this.key.startsWith('gc_sk_')) {
      throw new GoodCashError('secret_key_required', { detail: `${what} needs your secret key (gc_sk_...), from your server.` });
    }
  }

  /**
   * Replace the sites your publishable key works on (up to 5 exact https origins, no path). The list is shared by your
   * test and live keys, so `https://site` and `https://www.site` both need to be in it if you use both. Secret key only.
   */
  async updateAllowedOrigins(allowedOrigins: string[]): Promise<{ id: string; allowedOrigins: string[] }> {
    this.requireSecretKey('updateAllowedOrigins()');
    if (!Array.isArray(allowedOrigins) || allowedOrigins.length === 0) {
      throw new GoodCashError('invalid_request', { detail: 'Pass at least one site, like ["https://game.example"].' });
    }
    return (await this.api<{ id: string; allowedOrigins: string[] }>('PATCH', '/v1/partner', { allowedOrigins })).data;
  }

  /**
   * A new publishable key for this secret key's mode, returned once: store it, then use it in your site or app. The old
   * publishable key stops working straight away. Your secret key does not change. Secret key only.
   */
  async rotatePublishableKey(): Promise<RotatedKey> {
    this.requireSecretKey('rotatePublishableKey()');
    return (await this.api<RotatedKey>('POST', '/v1/partner/keys/rotate', { kind: 'pk', mode: this.mode })).data;
  }
  limits(): Promise<Limits> {
    return this.api<Limits>('GET', '/v1/limits').then((r) => r.data);
  }
  /** Banks, most used first. */
  async banks(): Promise<Bank[]> {
    const { data } = await this.api<Page<Bank>>('GET', '/v1/banks');
    return [...data.data].sort((a, b) => Number(b.popular) - Number(a.popular) || a.name.localeCompare(b.name));
  }
  /** The account holder's name. Show it to the customer before they confirm. */
  verifyAccount(args: { bankCode: string; accountNumber: string }): Promise<{ accountName: string }> {
    return this.api<{ accountName: string }>('POST', '/v1/banks/verify', args).then((r) => r.data);
  }
  /** What the customer gets, with every fee as its own line. Valid for about 30 seconds. */
  quote(args: { amountG: string | number }): Promise<Quote> {
    return this.api<Quote>('GET', `/v1/quote?amountG=${encodeURIComponent(String(args.amountG))}`).then((r) => r.data);
  }
  /** Whether the wallet holds enough CELO for the network fee (it is paid in CELO, never G$). */
  networkFee(args: { wallet: string }): Promise<NetworkFeeInfo> {
    return this.api<NetworkFeeInfo>('GET', `/v1/network-fee?wallet=${encodeURIComponent(args.wallet)}`).then((r) => r.data);
  }
  createCashOut(args: { wallet: string; amountG: string | number; recipient: Recipient; feePercentShown: number; partnerRef?: string; idempotencyKey?: string }): Promise<CreatedCashOut> {
    const { idempotencyKey, ...body } = args;
    return this.api<CreatedCashOut>('POST', '/v1/cashouts', { ...body, amountG: String(body.amountG) }, { 'Idempotency-Key': idempotencyKey ?? randomKey() }).then((r) => r.data);
  }
  /** Tell GoodCash the transaction hash. Checked on chain. Returns { pending: true } while it is not mined yet. */
  reportTransaction(id: string, txHash: string): Promise<CashOut & { pending?: boolean }> {
    return this.api<CashOut & { pending?: boolean }>('POST', `/v1/cashouts/${encodeURIComponent(id)}/transaction`, { txHash }).then((r) => r.data);
  }
  getCashOut(id: string): Promise<CashOut> {
    return this.api<CashOut>('GET', `/v1/cashouts/${encodeURIComponent(id)}`).then((r) => r.data);
  }
  listCashOuts(args: { wallet?: string; limit?: number; cursor?: string } = {}): Promise<Page<CashOut>> {
    const q = new URLSearchParams();
    if (args.wallet) q.set('wallet', args.wallet);
    if (args.limit) q.set('limit', String(args.limit));
    if (args.cursor) q.set('cursor', args.cursor);
    return this.api<Page<CashOut>>('GET', `/v1/cashouts${q.size ? `?${q}` : ''}`).then((r) => r.data);
  }
  // ---------------------------------------------------------------------------- send to your bank again
  /**
   * Cash outs for this wallet whose bank could not be paid, so the money came back to the wallet (last 30 days).
   * Offer "Send to my bank again" for each one with canResend.
   */
  async cameBack(wallet: string): Promise<CameBack[]> {
    return (await this.api<{ data: CameBack[] }>('GET', `/v1/cashouts/came-back?wallet=${encodeURIComponent(wallet)}`)).data.data;
  }
  /** A new cash out for the money that came back, to the same bank unless you pass a new one. Sign it with sendAgain(). */
  createResend(args: { id: string; wallet: string; recipient?: Recipient }): Promise<CreatedResend> {
    return this.api<CreatedResend>('POST', `/v1/cashouts/${encodeURIComponent(args.id)}/resend`, { wallet: args.wallet, ...(args.recipient ? { recipient: args.recipient } : {}) }).then((r) => r.data);
  }
  /**
   * The check before a wallet signs a send again: one transfer of dollars (USDT) on Celo to the order's address, no more
   * than the wallet holds and no more than came back. Throws unsafe_transaction otherwise.
   */
  async assertSafeResend(r: CreatedResend, wallet: string): Promise<void> {
    if (r.transaction.to.toLowerCase() !== USDT.toLowerCase()) throw new GoodCashError('unsafe_transaction', { detail: 'A send again must send dollars (USDT).' });
    let max = BigInt(r.order.maxAmount);
    if (this.mode === 'live') {
      const held = await this.usdtBalance(wallet);
      if (held < max) max = held;
    }
    const problem = checkResendTransaction(r.transaction, { payTo: r.order.payTo, payAmount: BigInt(r.order.payAmount), maxAmount: max, validUntilMs: new Date(r.order.validUntil).getTime() }, Date.now());
    if (problem) throw new GoodCashError(problem === 'order_expiring' ? 'order_expired' : 'unsafe_transaction', { detail: `Transaction check failed: ${problem}` });
  }
  private async usdtBalance(wallet: string): Promise<bigint> {
    const res = await this.fetchImpl(this.rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: USDT, data: encodeBalanceOf(wallet as Hex) }, 'latest'] }),
    });
    const body = (await res.json()) as { result?: string };
    if (!res.ok || typeof body.result !== 'string') throw new GoodCashError('unavailable', { message: 'Could not read your wallet balance.' });
    return readWord(body.result, 0);
  }
  /**
   * Send the money that came back to the bank again, in one call: create, check, sign once, report. Resolves once the
   * transaction is confirmed (status "sent" or later); use watchCashOut(result.cashOut.id) for the payout itself.
   * Test keys never ask the wallet to sign.
   */
  async sendAgain(args: { id: string; wallet?: string; signer?: Signer; recipient?: Recipient; onStep?: (step: CashOutStep, c?: CashOut) => void }): Promise<{ cashOut: CashOut; txHash: string }> {
    const step = args.onStep ?? (() => undefined);
    const wallet = args.wallet ?? (args.signer ? await signerAddress(args.signer) : null);
    if (!wallet) throw new GoodCashError('no_wallet', { detail: 'Pass the wallet the cash out came back to.' });
    step('creating');
    const created = await this.createResend({ id: args.id, wallet, recipient: args.recipient });
    if (created.resendOf !== args.id || created.wallet.toLowerCase() !== wallet.toLowerCase()) throw new GoodCashError('unsafe_transaction', { detail: 'The send again does not match this cash out.' });
    return this.signResend(created, { wallet, signer: args.signer, onStep: step });
  }

  /** The second half of sendAgain, for screens that show the new amount before the customer confirms: check, sign once, report. */
  async signResend(created: CreatedResend, args: { wallet: string; signer?: Signer; onStep?: (step: CashOutStep, c?: CashOut) => void }): Promise<{ cashOut: CashOut; txHash: string }> {
    const step = args.onStep ?? (() => undefined);
    const wallet = args.wallet;
    if (created.wallet.toLowerCase() !== wallet.toLowerCase()) throw new GoodCashError('unsafe_transaction', { detail: 'The send again is for another wallet.' });
    if (this.mode === 'test') {
      step('confirm_in_wallet', created);
      const sim = await this.simulate(created.id);
      step('done', sim);
      return { cashOut: sim, txHash: sim.txHash ?? '' };
    }
    step('checking', created);
    await this.assertSafeResend(created, wallet);
    step('confirm_in_wallet', created);
    if (!args.signer) throw new GoodCashError('no_wallet');
    const txHash = await sendTransaction(args.signer, created.transaction, wallet as `0x${string}`, this.rpcUrl);
    step('confirming', created);
    step('reporting', created);
    const reported = await this.reportUntilMined(created.id, txHash);
    step('done', reported);
    return { cashOut: reported, txHash };
  }

  /** Test keys only: pretend the transaction was sent, so the status moves on (paid after about 30 seconds). */
  simulate(id: string): Promise<CashOut> {
    if (this.mode !== 'test') return Promise.reject(new GoodCashError('test_mode_only'));
    return this.api<CashOut>('POST', `/v1/test/cashouts/${encodeURIComponent(id)}/simulate`).then((r) => r.data);
  }

  // ---------------------------------------------------------------------------- safety
  /**
   * The check before ANY wallet signs: the transaction must be exactly a one-tap cash out of the requested amount
   * to the GoodCash router, paying the order's own address no more than the guaranteed minimum, before the order
   * closes. Throws `unsafe_transaction` otherwise.
   */
  assertSafeTransaction(c: CreatedCashOut, expected: { amountG?: string | number } = {}): void {
    // The router is pinned in the SDK: even a consistent-looking answer may not send money anywhere else
    if (c.order.router.toLowerCase() !== this.router) throw new GoodCashError('unsafe_transaction', { detail: `Unexpected router ${c.order.router}.` });
    let amountWei = BigInt(c.order.amountWei);
    if (expected.amountG !== undefined) {
      const want = String(expected.amountG);
      if (want !== c.amountG) throw new GoodCashError('unsafe_transaction', { detail: `Amount ${c.amountG} differs from requested ${want}.` });
      // The amount that will leave the wallet is worked out HERE from what was asked for, never taken from the answer.
      // A server answer that is consistent with itself but debits a different amount is refused.
      const wantWei = gToWei(want);
      if (wantWei === null) throw new GoodCashError('unsafe_transaction', { detail: `Requested amount ${want} is not a valid G$ amount.` });
      if (amountWei !== wantWei) throw new GoodCashError('unsafe_transaction', { detail: 'The order would debit a different amount than requested.' });
      amountWei = wantWei;
    }
    const problem = checkCashOutTransaction(
      c.transaction,
      { router: c.order.router, payTo: c.order.payTo, payAmount: BigInt(c.order.payAmount), amountWei, validUntilMs: new Date(c.order.validUntil).getTime(), orderId: c.id },
      Date.now()
    );
    // Test transactions carry a 1970 deadline on purpose (they can never succeed on chain)
    const allowed = this.mode === 'test' && (problem === 'deadline_passed' || problem === null);
    if (problem && !allowed) throw new GoodCashError(problem === 'order_expiring' ? 'order_expired' : 'unsafe_transaction', { detail: `Transaction check failed: ${problem}` });
  }

  // ---------------------------------------------------------------------------- the whole flow
  /**
   * Create, check, sign, report: the whole cash out in one call. Resolves once the transaction is confirmed and
   * reported (status "sent" or later); use watchCashOut for the payout itself.
   * Test keys never ask the wallet to sign: the cash out is simulated instead.
   */
  async cashOut(args: CashOutArgs): Promise<{ cashOut: CashOut; txHash: string }> {
    const step = args.onStep ?? (() => undefined);
    // Test keys never sign, so a wallet is optional there (a stand-in test address is used)
    const wallet = args.wallet ?? (args.signer ? await signerAddress(args.signer) : null) ?? (this.mode === 'test' ? TEST_WALLET : null);
    if (!wallet) throw new GoodCashError('no_wallet', { detail: args.signer ? 'Pass `wallet` when the signer is a send function.' : 'Pass a signer (the customer\'s wallet).' });

    step('checking');
    if (this.mode === 'live' && !args.skipNetworkFeeCheck) {
      const fee = await this.networkFee({ wallet }).catch(() => null);
      if (fee && !fee.enough) throw new GoodCashError('needs_network_fee', { data: { ...fee } });
    }

    step('creating');
    const created = await this.createCashOut({
      wallet,
      amountG: args.amountG,
      recipient: args.recipient,
      feePercentShown: args.quote.feePercent,
      partnerRef: args.partnerRef,
      idempotencyKey: args.idempotencyKey,
    });
    this.assertSafeTransaction(created, { amountG: args.amountG });

    if (this.mode === 'test') {
      step('confirm_in_wallet', created);
      const sim = await this.simulate(created.id);
      step('done', sim);
      return { cashOut: sim, txHash: sim.txHash ?? '' };
    }

    step('confirm_in_wallet', created);
    let txHash: Hex;
    try {
      if (!args.signer) throw new GoodCashError('no_wallet');
      txHash = await sendTransaction(args.signer, created.transaction, wallet as `0x${string}`, this.rpcUrl);
    } catch (e) {
      if (!(e instanceof GoodCashError) || e.code !== 'uncertain') throw e;
      // Lost wallet reply: look for the payment before saying anything
      const found = await findPaymentOnChain({ wallet, payTo: created.order.payTo, router: created.order.router, rpcUrl: this.rpcUrl, fetchImpl: this.fetchImpl });
      if (!found) throw new GoodCashError('uncertain', { detail: e.detail, data: { cashOutId: created.id } });
      txHash = found;
    }

    step('confirming', created);
    step('reporting', created);
    const reported = await this.reportUntilMined(created.id, txHash);
    step('done', reported);
    return { cashOut: reported, txHash };
  }

  private async reportUntilMined(id: string, txHash: string, tries = 40): Promise<CashOut> {
    for (let i = 0; i < tries; i++) {
      const r = await this.reportTransaction(id, txHash);
      if (!r.pending) return r;
      await sleep(3000);
    }
    throw new GoodCashError('pending_confirmation', { data: { cashOutId: id, txHash } });
  }

  /**
   * Follow a cash out until it is paid (or failed/refunded/expired). Calls onChange on every status change.
   * Polls every 3 s, slowing to 15 s. Pass an AbortSignal to stop.
   */
  // ---------------------------------------------------------------------------- naira in (top-ups)
  // The customer's ID details (BVN/NIN) are typed on pay.goodcash.xyz (the widget), never through these calls.

  /** What a customer would get for this much naira. Needs top-ups to be switched on for you (test mode needs nothing). */
  topUpQuote(args: { amountNaira: number; asset?: TopUpAsset; wallet?: string }): Promise<TopUpQuote> {
    const q = new URLSearchParams({ amountNaira: String(args.amountNaira) });
    if (args.asset) q.set('asset', args.asset);
    if (args.wallet) q.set('wallet', args.wallet);
    return this.api<TopUpQuote>('GET', `/v1/topup/quote?${q}`).then((r) => r.data);
  }
  /** Register a top-up. Test mode: a simulated one. Live: the widget does this after the order exists (needs `orderId`). */
  createTopUp(args: { wallet: string; amountNaira: number; asset?: TopUpAsset; partnerRef?: string; orderId?: string }): Promise<TopUp> {
    return this.api<TopUp>('POST', '/v1/topups', args).then((r) => r.data);
  }
  getTopUp(id: string): Promise<TopUp> {
    return this.api<TopUp>('GET', `/v1/topups/${encodeURIComponent(id)}`).then((r) => r.data);
  }
  /** Secret key only. */
  listTopUps(args: { limit?: number; cursor?: string } = {}): Promise<Page<TopUp>> {
    const q = new URLSearchParams();
    if (args.limit) q.set('limit', String(args.limit));
    if (args.cursor) q.set('cursor', args.cursor);
    return this.api<Page<TopUp>>('GET', `/v1/topups${q.size ? `?${q}` : ''}`).then((r) => r.data);
  }
  /** Follow a top-up until it is finished. `onChange` runs when the status changes. */
  async watchTopUp(id: string, onChange: (t: TopUp) => void, opts: { signal?: AbortSignal; minIntervalMs?: number; maxIntervalMs?: number } = {}): Promise<TopUp> {
    let wait = opts.minIntervalMs ?? 3000;
    const max = opts.maxIntervalMs ?? 15000;
    let last: string | null = null;
    for (;;) {
      if (opts.signal?.aborted) throw new GoodCashError('unavailable', { detail: 'Aborted' });
      let t: TopUp | null = null;
      try {
        t = await this.getTopUp(id);
      } catch (e) {
        if (e instanceof GoodCashError && (e.code === 'not_found' || e.code === 'unauthorized' || e.code === 'partner_disabled' || e.code === 'topups_not_enabled')) throw e;
      }
      if (t) {
        if (t.status !== last) {
          last = t.status;
          onChange(t);
        }
        if (TOPUP_FINAL.includes(t.status)) return t;
      }
      await sleep(wait, opts.signal);
      wait = Math.min(Math.round(wait * 1.5), max);
    }
  }

  async watchCashOut(id: string, onChange: (c: CashOut) => void, opts: { signal?: AbortSignal; minIntervalMs?: number; maxIntervalMs?: number } = {}): Promise<CashOut> {
    let wait = opts.minIntervalMs ?? 3000;
    const max = opts.maxIntervalMs ?? 15000;
    let last: string | null = null;
    for (;;) {
      if (opts.signal?.aborted) throw new GoodCashError('unavailable', { detail: 'Aborted' });
      let c: CashOut | null = null;
      try {
        c = await this.getCashOut(id);
      } catch (e) {
        if (e instanceof GoodCashError && (e.code === 'not_found' || e.code === 'unauthorized' || e.code === 'partner_disabled')) throw e;
      }
      if (c) {
        if (c.status !== last) {
          last = c.status;
          onChange(c);
        }
        if (FINAL.includes(c.status)) return c;
      }
      await sleep(wait, opts.signal);
      wait = Math.min(Math.round(wait * 1.5), max);
    }
  }
}
