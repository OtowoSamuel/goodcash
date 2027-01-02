/**
 * GoodCash Order Service — Cloudflare Worker
 *
 * Keeps the Paycrest API key server-side only. The client never receives it.
 *
 * Routes:
 *   POST /orders               Create a Paycrest off-ramp order (USDT → NGN)
 *   GET  /orders/:id           Poll order status
 *   POST /webhooks/paycrest    Receive and verify Paycrest status webhooks
 */

import { runBonusEmails, type BonusEmailEnv } from './bonusEmail';
import { handleStopEmail, runStepEmails, sendTestEmails, stopEmailCommand, type StepEmailEnv } from './stepEmail';
import { recordSend, listSends, type SentDeps } from './sentHistory';
import { giveSendFee, sendFeeStatus, type SendFeeEnv } from './sendFee';
import { priceLooksWrong, readRelayWatch, watchRelay } from './relayWatch';
import { getDepositAddress, readDepositState, type DepositState } from './depositAddress';
import { onrampMaxNaira, readOnrampWatch, watchOnrampPrice } from './onrampWatch';
import { activeCampaigns, recordCampaignTap } from './campaigns';
import { explorerUrl } from './explorer';
import { watchPayoutPrice, payoutHealth } from './payoutWatch';
import { handleStats } from './stats';
import { canCoverPartnerFee, giveCashOutFee, givePartnerCashOutFee, cashOutFeeStatus, type CashOutFeeEnv } from './cashOutFee';
import { bonusFor, payFirstCashOutBonus, type BonusEnv } from './bonus';
import { recordBonusAnswer, recordBonusStep } from './bonusSteps';
import { firstBonusFor, firstBonusStatus, giveFirstBonus, liveFirstBonusDeps, parseFirstBonusBody, type FirstBonusEnv } from './firstBonus';
import { handleTelegramWebhook, runTelegramSchedule, tellOwner, WEBHOOK_PATH as TELEGRAM_WEBHOOK_PATH } from './telegram';
import { countTopUpSafely } from './topupStats';
import { handleVerified, verifiedGate } from './verified';
import { handleReferralStats } from './referralStats';
import { alertInvites, checkInvites, inviteView, joinInvite, payInvites, type InviteEnv } from './invite';
import { z } from 'zod';
import { handleV1, isV1Path, partnerOrderUpdated, runPartnerSchedule, type V1Deps } from './v1';
import { processLiveApprovals } from './v1/liveKeys';
import { minimumG } from './v1/pricing';
import { getLiveQuote, gToWei, type EthCall } from '@goodcash/core';
import { rootsOf } from './verified';
import { clearWorkIfIdle, markWork, shouldList } from './v1/work';
import { claimLock, type Claim } from './lock';
import { askClaimGas } from './claimGas';
import { checkWaitingFriends, G_TOKEN, inviterFrom, isWallet, joinReferral, liveChain, livePayer, payRewards, referralSummary, rpcFor, type ReferralEnv } from './referral';
import { founderData, hasFounderLink, invitesReply, isFounder } from './inviteFounder';
import { checkVerified, recordInviteStep, recordJoinRefusal } from './inviteSteps';
import { recordClaim, type ClaimRecordEnv } from './claimRecord';
import { parseRegisterBody, registerWithFlowState } from './vote';
import { giveVoteFee, tankStatusInfo, tankStatus, personOf, type TankEnv, type TankDeps } from './voteTank';
import { buildMilestones, buildWrapped, type WrappedSwap } from './wrapped';
import { indexedCashOuts, runCashOutIndex, type IndexDeps, type IndexTarget } from './cashOutIndex';
import { avatarFor, canHaveProfile, ensureProfile, findByName, findByWallet, liveProfileDeps, profileStatus, updateProfile } from './profile';

// The lock service (a Durable Object class) must be exported from the worker's entry file
export { KeyLock } from './lock';

// ---------------------------------------------------------------------------
// Environment bindings (declared in wrangler.toml or via CF dashboard)
// ---------------------------------------------------------------------------
export interface Env {
  PAYCREST_API_KEY: string;       // Never sent to client
  PAYCREST_API_SECRET: string;    // For webhook signature verification
  PAYCREST_BASE_URL: string;      // https://api.paycrest.io
  ORDER_STORE: KVNamespace;       // CF KV for lightweight order state
  KEY_LOCK?: DurableObjectNamespace; // One-caller-at-a-time locks (Durable Object). Unset in tests and local development
  ALLOWED_ORIGINS?: string;       // Comma-separated browser origins
  CELO_RPC_URL?: string;          // On-chain swap verification RPC
  ROUTER_ADDRESS?: string;        // GoodCashRouter address override
  STATS_EXCLUDE_WALLETS?: string; // Comma list of the team's own wallets: their test cash outs and top-ups are left out of the public numbers
  REQUIRE_VERIFIED?: string;      // "true": only GoodDollar-verified wallets can add G$ or cash out (see verified.ts)
  ROUTER_V2_ADDRESS?: string;     // One-tap router (GoodCashRouterV2). Unset means the one-tap flow is off
  ROUTER_V2_DEPLOY_BLOCK?: string; // Block the one-tap router was deployed in (where history scanning starts)
  SENDER_FEE?: string;            // Optional GoodCash fee in USDT (needs SENDER_FEE_ADDRESS)
  RELAY_API_KEY?: string;         // Optional key for the swap service (a secret; raises its limits)
  SENDER_FEE_ADDRESS?: string;    // Wallet that receives SENDER_FEE or SENDER_FEE_PERCENT
  SENDER_FEE_PERCENT?: string;    // GoodCash fee as a percent of each cash out (for example "1"). Needs SENDER_FEE_ADDRESS
  RESEND_API_KEY?: string;        // Optional: emails support tickets to SUPPORT_INBOX (secret)
  SUPPORT_INBOX?: string;         // Where support tickets are emailed. A secret: never put it in code or wrangler.toml
  RATE_LIMITER_READ?: { limit: (opts: { key: string }) => Promise<{ success: boolean }> };   // looser, for status polling
  RATE_LIMITER_STRICT?: { limit: (opts: { key: string }) => Promise<{ success: boolean }> }; // tight, for email-sending endpoints
  RATE_LIMITER?: { limit: (opts: { key: string }) => Promise<{ success: boolean }> }; // Cloudflare rate-limit binding (no storage writes)
  CASHOUT_FEE_ENABLED?: string;   // Cash Out Week: "true" lets verified people ask for the cash out network fee (cashOutFee.ts)
  CASHOUT_FEE_UNTIL?: string;
  BONUS_ENABLED?: string;         // Cash Out Week: "true" pays the first cash out bonus (bonus.ts)
  BONUS_G?: string;
  BONUS_START?: string;
  BONUS_END?: string;
  BONUS_MAX?: string;
  TELEGRAM_BOT_TOKEN?: string;    // GoodCash Support bot token (secret). See telegram.ts
  TELEGRAM_BOT_ENABLED?: string;  // "true" turns the Telegram bot on
  TELEGRAM_OWNER_ID?: string;     // The founder's Telegram id: only they get the private count
  RESEND_FROM?: string;           // Sender for customer emails, e.g. "GoodCash <hello@goodcash.xyz>" (needs a verified domain)
  BLOCKSCOUT_URL?: string;        // Indexer used to find a wallet's swaps (default celo.blockscout.com)
  BLOCKSCOUT_API_KEY?: string;    // Secret: free key from dev.blockscout.com, so Cloudflare's shared addresses are not limited
  VERIFY_SWAP_ONCHAIN?: string;   // "false" disables swap-proof checks (tests/local only)
  RATE_LIMIT_MAX?: string;        // Requests per window per IP
  RATE_LIMIT_WINDOW_SECONDS?: string;
  // Partner API (/v1)
  PARTNER_API_ENABLED?: string;   // "true" turns /v1 on. Anything else: /v1 answers 404 and nothing else changes
  PARTNER_ONRAMP_ENABLED?: string; // "true" lets partners offer naira-in (top-ups). Anything else: off. Live mode also needs the partner switched on
  PARTNER_SIGNUP_ENABLED?: string; // "true" lets partners get TEST keys themselves (email-confirmed). Anything else: off
  PARTNER_SIGNUP_DAILY_CAP?: string; // New sign-ups per day (default 20); keeps storage writes small
  WIDGET_ORIGINS?: string;        // Comma-separated widget sites allowed for every publishable key (default https://pay.goodcash.xyz)
  PARTNER_MAX_G?: string;         // Largest single partner cash out in G$ (default 1000000)
  PARTNER_SECRETS_KEY?: string;   // Secret: base64 32-byte key that encrypts partners' webhook signing secrets
  VOTE_TANK_ENABLED?: string;     // "true" turns the vote gas tank on (see voteTank.ts). Anything else: off
  VOTE_TANK_KEY?: string;         // Secret: the tank wallet's private key. Put only a small amount in that wallet
  VOTE_TANK_CELO?: string;        // Top-up size in CELO (default 0.1)
  VOTE_TANK_DAILY_CAP?: string;   // Top-ups per day (default 30)
  VOTE_TANK_RESERVE_CELO?: string; // The tank never goes below this (default 0.3)
  CLAIM_GAS_ENABLED?: string; // "false" stops asking GoodDollar's faucet for claim fees (src/claimGas.ts)
  REFERRAL_PAY_ENABLED?: string; // "true": referral rewards are paid automatically (src/referral.ts)
  INVITE_ENABLED?: string; // "true": Invite friends rewards are on (src/invite.ts)
  REFERRAL_KEY?: string; // Secret: the referral wallet's private key
  REFERRAL_DAILY_G?: string; // Most G$ of referral rewards paid per day (default 100,000)
  RATE_LIMITER_PARTNER?: { limit: (opts: { key: string }) => Promise<{ success: boolean }> }; // per partner, mode and key kind
  /** "true": the workers.dev address answers only the signed webhooks and /health */
  WORKERS_DEV_CLOSED?: string;
  RATE_LIMITER_PARTNER_IP?: { limit: (opts: { key: string }) => Promise<{ success: boolean }> }; // per caller of a publishable key
}

// Browser origins allowed to call the Worker. Override with ALLOWED_ORIGINS.
const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:4173',
  'https://goodcash.app',
  'https://www.goodcash.app',
  'https://goodcash.pages.dev',
];

// Celo mainnet contracts used for swap-proof verification.
const CELO_USDT = '0x48065fbbE25f71c9282ddf5e1cD6D6a887483d5e'.toLowerCase();
/** The retired original router. Read only to show people their own past cash outs (the last was 8 Nov 2026). Never used for new ones. */
const RETIRED_ROUTER_V1 = '0xa4338586d4b2f0e1641c54b8cf0d53cd06b5c407';
const CASH_OUT_TOPIC = '0xfd08ba0cf09cbb75e5d99933b03678a9b307c9a4839063749004850da25931dc';
/** keccak256("CashOutPaid(address,address,uint256,uint256,uint256,uint256,uint8,bytes32)"): the one-tap router's event */
const CASH_OUT_PAID_TOPIC = '0xf76a7b57d20e27c73ccada71d551173e9a82e46372f8dedf840cb08ad5ea60d7';
const G_DOLLAR_TOKEN = '0x62b8b11039fcfe5ab0c56e502b1c372a3d2a9c7a';
const CELO_RPC_FALLBACK = 'https://forno.celo.org';

// ---------------------------------------------------------------------------
// Paycrest minimum for Celo USDT (docs say $0.50 on most chains)
// ---------------------------------------------------------------------------
const PAYCREST_MIN_USDT = 0.50;

// ---------------------------------------------------------------------------
// Zod schemas
// ---------------------------------------------------------------------------

/**
 * Bank recipient — do NOT log any of these fields.
 */
const RecipientSchema = z.object({
  institution: z
    .string()
    .min(2)
    .max(20)
    .describe('SWIFT/bank code, e.g. GTBINGLA'),
  accountIdentifier: z
    .string()
    .min(10)
    .max(20)
    .describe('Account number or phone number'),
  accountName: z
    .string()
    .min(2)
    .max(80)
    .describe('Account holder name'),
  memo: z.string().max(50).optional().default('GoodCash'),
});

/**
 * Input body for POST /orders.
 * Fields that identify the bank recipient are validated but never logged.
 */
const PAYCREST_MIN_DISPLAY = PAYCREST_MIN_USDT.toFixed(2);

const CreateOrderSchema = z.object({
  /** USDT amount as a decimal string, e.g. "0.50" */
  amount: z
    .string()
    .regex(/^\d+(\.\d{1,6})?$/, 'Amount must be a decimal number string')
    .refine((v) => parseFloat(v) >= PAYCREST_MIN_USDT, {
      message: `Amount must be at least the minimum of $${PAYCREST_MIN_DISPLAY} USDT`,
    }),
  /** Celo wallet address used as the refund address if the order fails */
  refundAddress: z
    .string()
    .regex(/^0x[0-9a-fA-F]{40}$/, 'Must be a valid Ethereum/Celo address'),
  /** Confirmed swap transaction that produced the USDT being off-ramped */
  swapTxHash: z
    .string()
    .regex(/^0x[0-9a-fA-F]{64}$/, 'Must be a valid transaction hash')
    .optional(),
  /** Recipient bank details */
  recipient: RecipientSchema,
  /** Optional idempotency ref generated by the client (UUID recommended) */
  reference: z
    .string()
    .min(8)
    .max(64)
    .regex(/^[a-zA-Z0-9_-]+$/)
    .optional(),
  /** The GoodCash fee percent the customer's screen showed. The fee is charged only when this matches the server's setting. */
  feePercent: z.number().min(0).max(5).optional(),
});

type CreateOrderInput = z.infer<typeof CreateOrderSchema>;

const VerifyAccountSchema = z.object({
  institution: z.string().min(2).max(20),
  accountIdentifier: z.string().min(6).max(20),
  /** Optional caller wallet; validated so requests are attributable in logs. */
  walletAddress: z
    .string()
    .regex(/^0x[0-9a-fA-F]{40}$/, 'Must be a valid Ethereum/Celo address')
    .optional(),
});

// ---------------------------------------------------------------------------
// Paycrest API types (v2)
// ---------------------------------------------------------------------------

export interface PaycrestInstitution {
  name: string;
  code: string;
  type: string;
}

interface PaycrestOrderResponse {
  id: string;
  status: string;
  amount?: string;
  rate?: string;
  providerAccount: {
    network: string;
    receiveAddress: string;
    validUntil: string;
    amountToTransfer: string;
    currency: string;
    memo?: string;
  };
  senderFee: string;
  transactionFee: string;
}

interface PaycrestStatusResponse {
  id: string;
  status: string;
  providerAccount?: {
    receiveAddress: string;
    validUntil: string;
    amountToTransfer: string;
    network: string;
    currency: string;
    memo?: string;
  };
  paymentReference?: string | null;
}

// What we return to the client — no API key, no raw bank details
interface ClientOrderResponse {
  orderId: string;
  receiveAddress: string;
  amountToSend: string;
  currency: string;
  network: string;
  memo?: string;
  amount?: string;
  rate?: string;
  expectedNaira?: string;
  senderFee: string;
  transactionFee: string;
  validUntil: string;
  status: string;
}

interface ClientStatusResponse {
  orderId: string;
  status: string;
  receiveAddress?: string;
  amountToSend?: string;
  validUntil?: string;
  paymentReference?: string | null;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function corsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    Vary: 'Origin',
  };
  if (origin) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

function allowedOrigins(env: Env): string[] {
  return (env.ALLOWED_ORIGINS ?? DEFAULT_ALLOWED_ORIGINS.join(','))
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

function resolveCorsOrigin(request: Request, env: Env): string | null {
  const origin = request.headers.get('Origin');
  if (!origin) return null;
  return allowedOrigins(env).includes(origin) ? origin : null;
}

function withCors(response: Response, request: Request, env: Env): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(corsHeaders(resolveCorsOrigin(request, env)))) {
    headers.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function json(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...extraHeaders,
    },
  });
}

/**
 * A refused request, in words a customer understands. The technical reasons (which field, what was wrong) go to our
 * log as field names only, never the values.
 */
export function invalidRequest(issues: ReadonlyArray<{ path: PropertyKey[]; code?: string }>, where: string): Response {
  const fields = [...new Set(issues.map((i) => i.path.map(String).join('.') || '(body)'))].slice(0, 6).join(',');
  console.error(`[${where}] invalid request: ${fields}`);
  const tooSmall = issues.some((i) => i.path.map(String).join('.') === 'amount' && (i.code === 'custom' || i.code === 'too_small'));
  return err(tooSmall ? 'That amount is too small to cash out. Please try a larger amount.' : 'Some details were missing or not right. Please check them and try again.');
}

function err(message: string, status = 400): Response {
  return json({ error: message }, status);
}

/**
 * Paycrest docs wrap responses in `{ status, message, data }`, while some
 * deployed responses are already unwrapped. Accept both shapes.
 */
function unwrapPaycrestData<T>(payload: unknown): T {
  const wrapped = payload as { data?: T };
  return (wrapped?.data ?? payload) as T;
}

function expectedNairaFromOrder(order: PaycrestOrderResponse): string | undefined {
  const amount = Number(order.amount);
  const rate = Number(order.rate);
  if (!Number.isFinite(amount) || !Number.isFinite(rate) || amount <= 0 || rate <= 0) {
    return undefined;
  }
  return (amount * rate).toFixed(2);
}

/**
 * Timing-safe hex string comparison (constant time).
 */
async function timingSafeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const ka = await crypto.subtle.importKey('raw', enc.encode(a), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const kb = await crypto.subtle.importKey('raw', enc.encode(b), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sa = await crypto.subtle.sign('HMAC', ka, enc.encode('gc'));
  const sb = await crypto.subtle.sign('HMAC', kb, enc.encode('gc'));
  const va = new Uint8Array(sa);
  const vb = new Uint8Array(sb);
  if (va.length !== vb.length) return false;
  let diff = 0;
  for (let i = 0; i < va.length; i++) diff |= va[i] ^ vb[i];
  return diff === 0;
}

/**
 * Compute HMAC-SHA256 hex of `payload` using `secret`.
 */
async function hmacSha256Hex(secret: string, payload: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Generate a random reference if none provided.
 */
function generateRef(prefix = 'goodcash'): string {
  const rand = crypto.getRandomValues(new Uint8Array(12));
  const hex = Array.from(rand)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${prefix}-${hex}`;
}

function clientIp(request: Request): string {
  const cfIp = request.headers.get('CF-Connecting-IP');
  if (cfIp) return cfIp;
  const forwarded = request.headers.get('X-Forwarded-For');
  return forwarded?.split(',')[0]?.trim() || 'unknown';
}

/**
 * Fixed-window rate limit keyed by client IP + bucket. Uses the existing KV
 * binding so it works across Worker isolates without extra infrastructure.
 */
async function checkRateLimit(
  request: Request,
  env: Env,
  bucket: string,
  tier: 'normal' | 'read' | 'strict' = 'normal'
): Promise<Response | null> {
  // Preferred: Cloudflare's built-in rate limiter. It costs no storage writes, so it can never use up the KV quota.
  const limiter = tier === 'read' ? env.RATE_LIMITER_READ : tier === 'strict' ? env.RATE_LIMITER_STRICT : env.RATE_LIMITER;
  if (limiter) {
    try {
      const { success } = await limiter.limit({ key: `${bucket}:${clientIp(request)}` });
      return success ? null : err('Too many requests. Please try again later.', 429);
    } catch (e) {
      console.error('[orders] rate limiter unavailable:', e);
      return null; // never block customers because the limiter itself failed
    }
  }

  const max = Number(env.RATE_LIMIT_MAX ?? '30');
  if (!Number.isFinite(max) || max <= 0) return null;

  const windowSeconds = Number(env.RATE_LIMIT_WINDOW_SECONDS ?? '60');
  const windowMs = (Number.isFinite(windowSeconds) && windowSeconds > 0 ? windowSeconds : 60) * 1000;
  const windowStart = Math.floor(Date.now() / windowMs);
  const key = `rl:${bucket}:${clientIp(request)}:${windowStart}`;

  const current = Number((await env.ORDER_STORE.get(key)) ?? '0') || 0;
  if (current >= max) {
    return err('Too many requests. Please try again later.', 429);
  }

  await env.ORDER_STORE.put(key, String(current + 1), {
    expirationTtl: Math.max(Math.ceil((windowMs / 1000) * 2), 60),
  });
  return null;
}

interface RpcLog {
  address: string;
  topics: string[];
  data: string;
}

interface RpcReceipt {
  status: string;
  logs?: RpcLog[];
}

async function rpcCall(env: Env, method: string, params: unknown[]): Promise<unknown> {
  const res = await fetch(env.CELO_RPC_URL || CELO_RPC_FALLBACK, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const payload = (await res.json().catch(() => ({}))) as {
    result?: unknown;
    error?: { message?: string };
  };
  if (!res.ok || payload.error) {
    throw new Error(payload.error?.message || `RPC error (${res.status})`);
  }
  return payload.result;
}

function topicToAddress(topic: string | undefined): string | null {
  if (!topic || topic.length < 42) return null;
  return `0x${topic.slice(-40)}`.toLowerCase();
}

function toAtomic6(value: string): bigint {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 1_000_000n + BigInt((fraction + '000000').slice(0, 6));
}

/**
 * Proves that `swapTxHash` is a successful GoodCashRouter CashOut from
 * `refundAddress` to `refundAddress` with USDT output at least `amount`.
 * This prevents creating payout orders for swaps the caller does not own.
 */
async function verifySwapOnChain(
  swapTxHash: string | undefined,
  refundAddress: string,
  amount: string,
  env: Env
): Promise<Response | null> {
  if (env.VERIFY_SWAP_ONCHAIN === 'false') return null;
  if (!swapTxHash) {
    return err('swapTxHash is required to create a payout order', 400);
  }

  let receipt: RpcReceipt | null;
  try {
    receipt = (await rpcCall(env, 'eth_getTransactionReceipt', [swapTxHash])) as RpcReceipt | null;
  } catch (e) {
    console.error('[orders] Swap verification RPC failed:', e);
    return err('Could not verify the swap transaction. Please try again.', 503);
  }

  if (!receipt) return err('Swap transaction not found', 400);
  if (receipt.status !== '0x1') return err('Swap transaction did not succeed', 400);

  // The three-step flow is retired: with no router set, no new order is made from it
  const router = env.ROUTER_ADDRESS?.toLowerCase();
  if (!router) return err('This way of cashing out has stopped. Please cash out in the GoodCash app.', 410);
  const log = receipt.logs?.find(
    (entry) =>
      entry.address?.toLowerCase() === router &&
      entry.topics?.[0]?.toLowerCase() === CASH_OUT_TOPIC
  );
  if (!log) return err('Swap transaction has no GoodCashRouter CashOut event', 400);

  const user = topicToAddress(log.topics[1]);
  const recipient = topicToAddress(log.topics[2]);
  const tokenOut = topicToAddress(log.topics[3]);
  const wallet = refundAddress.toLowerCase();

  if (user !== wallet || recipient !== wallet) {
    return err('Swap does not belong to the refund wallet', 403);
  }
  if (tokenOut !== CELO_USDT) {
    return err('Swap output is not USDT', 400);
  }

  const data = log.data.startsWith('0x') ? log.data.slice(2) : log.data;
  if (data.length < 128) return err('CashOut event data is malformed', 400);
  const amountOut = BigInt(`0x${data.slice(64, 128)}`);
  if (toAtomic6(amount) > amountOut) {
    return err('Payout amount exceeds the verified swap output', 400);
  }

  return null;
}


// ---------------------------------------------------------------------------
// Swap <-> order bookkeeping, unfinished-swap detection and support tickets
// ---------------------------------------------------------------------------

/** Statuses meaning no money has reached the payout partner for this order. */
const UNPAID_STATUSES = new Set(['initiated', 'expired', 'refunded', 'cancelled', 'error']);
const ROUTER_DEPLOY_BLOCK = 81917173;
const THIRTY_DAYS_S = 60 * 60 * 24 * 30;


// The bank has been paid from "fulfilled" on; the later statuses are the partner's own bookkeeping
const PAID_STATUSES = new Set(['fulfilled', 'validated', 'settling', 'settled']);

const FINAL_STATUSES = new Set(['settled', 'refunded', 'expired', 'cancelled', 'error']);
const STATUS_RANK: Record<string, number> = { initiated: 0, deposited: 1, pending: 2, fulfilling: 3, validated: 4, settling: 5, settled: 6 };

/** True when `next` would undo progress already recorded (or change a final status). */
function statusMovesBackwards(current: string | undefined, next: string): boolean {
  if (!current || current === next) return false;
  if (FINAL_STATUSES.has(current)) return true;
  if (FINAL_STATUSES.has(next)) return false;
  return (STATUS_RANK[next] ?? 0) < (STATUS_RANK[current] ?? 0);
}

/** The "your naira is sent" email, in GoodCash's look. Inline styles only, because email apps ignore the rest. */
function paidEmailHtml(orderId: string, naira: string | null): string {
  const ref = orderId.slice(0, 8);
  return `<!doctype html><html><body style="margin:0;padding:0;background:#f5f4fd;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f4fd;padding:28px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;">
<tr><td style="padding:0 4px 14px;font-family:Manrope,Arial,Helvetica,sans-serif;font-size:24px;font-weight:800;color:#1c1434;letter-spacing:-0.3px;">GoodCash</td></tr>
<tr><td style="background:#ffffff;border:0;border-radius:22px;padding:28px 24px;text-align:center;font-family:Manrope,Arial,Helvetica,sans-serif;color:#1c1434;">
<div style="display:inline-block;width:54px;height:54px;line-height:54px;border-radius:50%;background:#d9f9e8;color:#0b6b3f;font-size:28px;font-weight:800;">&#10003;</div>
<div style="font-size:14px;font-weight:600;color:#5c5670;margin-top:14px;">Cash out complete</div>
<div style="font-size:40px;font-weight:700;line-height:1.1;margin:8px 0 4px;">${naira ? naira : 'Your naira'}</div>
<div style="font-size:16px;font-weight:600;">${naira ? 'has been sent to your bank' : 'has been sent to your bank'}</div>
<div style="font-size:14px;line-height:1.5;margin:16px 0 22px;color:#5c5670;">It can take a few minutes to show up in your account.</div>
<a href="https://goodcash.xyz" style="display:inline-block;background:#7145d2;color:#ffffff;text-decoration:none;font-weight:700;font-size:16px;padding:14px 28px;border:0;border-radius:999px;">Open GoodCash</a>
</td></tr>
<tr><td style="padding:16px 8px 0;font-family:Manrope,Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6;color:#5c5670;text-align:center;">
Reference: ${ref}<br>Not there after an hour? Open GoodCash, go to History, tap your cash out and choose Contact support.
</td></tr>
</table></td></tr></table></body></html>`;
}

/**
 * If the customer asked to be emailed when their naira lands, send it once and forget the address.
 * Safe to call as often as we like: it does nothing unless an address is waiting.
 */
async function sendPaidEmailIfRequested(orderId: string, env: Env): Promise<void> {
  if (!env.RESEND_API_KEY) return;
  const key = `notify:${orderId}`;
  const stored = await env.ORDER_STORE.get(key);
  if (!stored) return;
  // Older entries are just the address; newer ones also carry the naira amount to show in the email
  let email = stored;
  let naira: string | null = null;
  if (stored.startsWith('{')) {
    try {
      const parsed = JSON.parse(stored) as { email?: string; naira?: string };
      email = parsed.email ?? '';
      naira = parsed.naira ?? null;
    } catch {
      return;
    }
  }
  if (!email) return;
  // Forget it first, so a retry or a second poll can never send a duplicate
  await env.ORDER_STORE.delete(key);
  try {
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: env.RESEND_FROM || 'GoodCash <onboarding@resend.dev>',
        to: [email],
        subject: naira ? `Your ${naira} has been sent to your bank` : 'Your naira has been sent to your bank',
        html: paidEmailHtml(orderId, naira),
        text: [
          'Good news: your GoodCash cash out is complete.',
          '',
          naira
            ? `Your ${naira} has been sent to your bank account. It can take a few minutes to show up in your account.`
            : 'Your naira has been sent to your bank account. It can take a few minutes to show up in your account.',
          '',
          `Reference: ${orderId.slice(0, 8)}`,
          '',
          'If it has not arrived after an hour, open GoodCash, go to History, tap your cash out and choose Contact support.',
        ].join('\n'),
      }),
    });
  } catch (e) {
    console.error('[notify] email failed:', e);
  }
}

/** POST /notify - "email me when it lands". Stores the address for this order only, for three days. */
async function handleNotify(request: Request, env: Env): Promise<Response> {
  const limited = await checkRateLimit(request, env, 'notify', 'strict');
  if (limited) return limited;
  let body: { orderId?: unknown; email?: unknown; naira?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return err('Invalid JSON body');
  }
  const orderId = typeof body.orderId === 'string' ? body.orderId : '';
  const email = typeof body.email === 'string' ? body.email.trim() : '';
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) return err('Invalid order', 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 200) return err('Enter a valid email address.', 400);
  // The amount is only for display in the email, so accept nothing but a plain ₦ figure
  const naira = typeof body.naira === 'string' && /^₦[\d,]{1,12}$/.test(body.naira) ? body.naira : null;
  // The first address saved for an order wins, and each order is emailed at most once (security audit 22 Dec 2026:
  // order ids are public, so anyone could swap the address or send our "sent to your bank" email again and again)
  const onceKey = `notifyset:${orderId}`;
  if (await env.ORDER_STORE.get(onceKey)) return new Response(null, { status: 204 });
  await env.ORDER_STORE.put(onceKey, '1', { expirationTtl: 60 * 60 * 24 * 30 });
  await env.ORDER_STORE.put(`notify:${orderId}`, naira ? JSON.stringify({ email, naira }) : email, { expirationTtl: 60 * 60 * 24 * 3 });
  // If it already landed, tell them now
  const status = await lookupOrderStatus(orderId, env);
  if (status && PAID_STATUSES.has(status)) await sendPaidEmailIfRequested(orderId, env);
  return new Response(null, { status: 204 });
}

/** Current status of an order, preferring a live Paycrest answer over the saved copy. */
async function lookupOrderStatus(orderId: string, env: Env): Promise<string | null> {
  try {
    const res = await fetch(`${env.PAYCREST_BASE_URL}/v2/sender/orders/${orderId}`, {
      headers: { 'API-Key': env.PAYCREST_API_KEY },
    });
    if (res.ok) {
      const data = unwrapPaycrestData<{ status?: string }>(await res.json());
      if (data?.status) {
        if (PAID_STATUSES.has(data.status)) await sendPaidEmailIfRequested(orderId, env);
        return data.status;
      }
    }
  } catch {
    // fall through to the saved copy
  }
  const cached = await env.ORDER_STORE.get(`order:${orderId}`);
  if (cached) {
    try {
      return (JSON.parse(cached) as { status?: string }).status ?? null;
    } catch {
      return null;
    }
  }
  return null;
}


type SwapRow = { transactionHash: string; data: string; timeStamp: string; v2?: boolean; payTo?: string };

/**
 * A wallet's GoodCash swaps. The free block explorer allows only about 10 requests and shared servers
 * exhaust it (HTTP 429), so we read the chain ourselves instead: Celo's public node answers log queries
 * quickly but only 5,000 blocks at a time. We scan in small windows and remember where we got to, so a
 * normal refresh costs one or two windows. Answers are cached for 3 minutes, and if the node is
 * unavailable we serve the last list we saw.
 */
const LOG_WINDOW = 5000;
/** Blocks (about a second each) the scan stays behind the newest one, so every node behind the address has them. */
const CHAIN_HEAD_LAG = 10;
/** wrangler.toml [triggers]: the running list of cash outs (cashOutIndex.ts), every 5 minutes */
const CASHOUT_INDEX_CRON = '*/5 * * * *';
/** Log windows per run: 40 stays inside the smallest Workers request limit (50); the first pass takes about 4 hours */
const CASHOUT_INDEX_WINDOWS = 40;

interface ScanState {
  fwd: number; // next block not yet scanned going forward
  back: number; // highest block not yet scanned going backward (older history)
  rows: SwapRow[];
}

interface ScanTarget {
  router: string;
  topic0: string;
  deployBlock: number;
  stateKey: (wallet: string) => string;
  v2: boolean;
}

function scanTargets(env: Env): ScanTarget[] {
  const targets: ScanTarget[] = [
    {
      router: (env.ROUTER_ADDRESS || RETIRED_ROUTER_V1).toLowerCase(),
      topic0: CASH_OUT_TOPIC,
      deployBlock: ROUTER_DEPLOY_BLOCK,
      stateKey: (w) => `wscan:${w}`,
      v2: false,
    },
  ];
  if (env.ROUTER_V2_ADDRESS && /^0x[0-9a-fA-F]{40}$/.test(env.ROUTER_V2_ADDRESS)) {
    targets.push({
      router: env.ROUTER_V2_ADDRESS.toLowerCase(),
      topic0: CASH_OUT_PAID_TOPIC,
      deployBlock: Number(env.ROUTER_V2_DEPLOY_BLOCK) > 0 ? Number(env.ROUTER_V2_DEPLOY_BLOCK) : ROUTER_DEPLOY_BLOCK,
      stateKey: (w) => `wscan2:${w}`,
      v2: true,
    });
  }
  return targets;
}

async function scanWalletSwapsViaRpc(wallet: string, env: Env, target: ScanTarget = scanTargets(env)[0]): Promise<SwapRow[]> {
  const router = target.router;
  const w = wallet.toLowerCase();
  const topic1 = `0x${'0'.repeat(24)}${w.slice(2)}`;
  const stateKey = target.stateKey(w);

  // Celo's public node is several servers behind one address, and they can be a few blocks apart. Asking for a block the
  // next server has not seen yet fails with "block is out of range" (seen in the logs on 11 Nov), so stay a few blocks behind.
  const latest = parseInt((await rpcCall(env, 'eth_blockNumber', [])) as string, 16) - CHAIN_HEAD_LAG;
  const saved = await env.ORDER_STORE.get(stateKey);
  let state: ScanState = saved ? (JSON.parse(saved) as ScanState) : { fwd: latest + 1, back: latest, rows: [] };
  const start = JSON.stringify({ back: state.back, rowsLen: state.rows.length, fwd: state.fwd });

  const found = new Map(state.rows.map((r) => [r.transactionHash.toLowerCase(), r] as const));
  const logsIn = async (from: number, to: number) => {
    const logs = (await rpcCall(env, 'eth_getLogs', [
      { fromBlock: `0x${from.toString(16)}`, toBlock: `0x${to.toString(16)}`, address: router, topics: [target.topic0, topic1] },
    ])) as Array<{ transactionHash: string; data: string; blockNumber: string; topics: string[] }>;
    for (const l of logs) {
      if (found.has(l.transactionHash.toLowerCase())) continue;
      const block = (await rpcCall(env, 'eth_getBlockByNumber', [l.blockNumber, false])) as { timestamp?: string } | null;
      found.set(l.transactionHash.toLowerCase(), {
        transactionHash: l.transactionHash,
        data: l.data,
        timeStamp: block?.timestamp ?? '0x0',
        ...(target.v2 ? { v2: true, payTo: topicToAddress(l.topics?.[2]) ?? undefined } : {}),
      });
    }
  };

  // Forward: everything since the last scan, newest first so recent swaps always appear
  let to = latest;
  let windows = 0;
  while (to >= state.fwd && windows < 12) {
    const from = Math.max(state.fwd, to - LOG_WINDOW + 1);
    await logsIn(from, to);
    to = from - 1;
    windows++;
  }
  const fwd = to >= state.fwd ? state.fwd : latest + 1; // finished the gap, or keep working next time

  // Backward: older history, a few windows per call until the router's first block
  let back = state.back;
  let backWindows = 0;
  while (back >= target.deployBlock && backWindows < (saved ? 6 : 12)) {
    const from = Math.max(target.deployBlock, back - LOG_WINDOW + 1);
    await logsIn(from, back);
    back = from - 1;
    backWindows++;
  }

  const rows = [...found.values()];
  state = { fwd, back, rows };
  const changed =
    start !== JSON.stringify({ back: state.back, rowsLen: rows.length, fwd: state.fwd }) &&
    (rows.length !== (saved ? (JSON.parse(saved) as ScanState).rows.length : 0) ||
      back !== (saved ? (JSON.parse(saved) as ScanState).back : latest) ||
      latest + 1 - (saved ? (JSON.parse(saved) as ScanState).fwd : latest + 1) >= LOG_WINDOW);
  if (!saved || changed) await env.ORDER_STORE.put(stateKey, JSON.stringify(state), { expirationTtl: 60 * 60 * 24 * 120 });
  // Finished when nothing is left to scan in either direction (the backward scan takes a few calls for a new wallet)
  return Object.assign(rows, { complete: back < target.deployBlock && fwd === latest + 1 });
}

function cashOutIndexDeps(env: Env): IndexDeps {
  return {
    rpc: (method, params) => rpcCall(env, method, params),
    get: (key) => env.ORDER_STORE.get(key),
    put: (key, value) => env.ORDER_STORE.put(key, value),
  };
}
const cashOutIndexTargets = (env: Env): IndexTarget[] =>
  scanTargets(env).map((t) => ({ router: t.router, topic0: t.topic0, deployBlock: t.deployBlock, v2: t.v2 }));

/** A wallet's whole cash out past for Wrapped and Milestones: from the running list (cashOutIndex.ts) once it has
 *  reached today, else read from the chain the old way (which can take many visits for an older wallet). */
async function yearSwapRows(wallet: string, env: Env): Promise<SwapRow[]> {
  try {
    const rows = await indexedCashOuts(cashOutIndexDeps(env), cashOutIndexTargets(env), wallet);
    if (rows) return Object.assign(rows, { complete: true });
  } catch (e) {
    console.error('[cashout-index] read failed:', e instanceof Error ? e.message : 'unknown');
  }
  return getWalletSwapRows(wallet, env);
}

async function getWalletSwapRows(wallet: string, env: Env): Promise<SwapRow[]> {
  const w = wallet.toLowerCase();
  const edge = typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined;
  const cacheKey = new Request(`https://cache.goodcash.invalid/wallet-swaps/${w}`);
  if (edge) {
    const hit = await edge.match(cacheKey);
    if (hit) {
      try {
        return Object.assign((await hit.json()) as SwapRow[], { complete: true });
      } catch {
        // fall through to a fresh read
      }
    }
  }

  let rows: SwapRow[] | null = null;
  // False while a new wallet's history is still being read; the app then asks again shortly
  let complete = false;
  try {
    // The current router must answer. The one-tap router (when switched on) adds to it, and a hiccup there
    // never hides the rest of a customer's history.
    const targets = scanTargets(env);
    const settled = await Promise.allSettled(targets.map((t) => scanWalletSwapsViaRpc(w, env, t)));
    if (settled[0].status === 'rejected') throw settled[0].reason;
    rows = settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
    complete = settled.every((r) => r.status === 'fulfilled' && (r.value as { complete?: boolean }).complete === true);
    settled.forEach((r, i) => {
      if (i > 0 && r.status === 'rejected') console.error('[orders] one-tap chain scan failed:', r.reason);
    });
  } catch (e) {
    console.error('[orders] chain scan failed:', e);
  }

  // Last resort: the public block explorer (tight limits, so only when the node failed)
  if (!rows) {
    try {
      const router = (env.ROUTER_ADDRESS || RETIRED_ROUTER_V1).toLowerCase();
      const topic1 = `0x${'0'.repeat(24)}${w.slice(2)}`;
      const res = await fetch(
        explorerUrl(env, `/api?module=logs&action=getLogs&fromBlock=${ROUTER_DEPLOY_BLOCK}&toBlock=latest` +
          `&address=${router}&topic0=${CASH_OUT_TOPIC}&topic1=${topic1}&topic0_1_opr=and`)
      );
      if (!res.ok) throw new Error(`indexer ${res.status}`);
      const payload = (await res.json()) as { result?: unknown };
      rows = Array.isArray(payload.result) ? (payload.result as SwapRow[]) : [];
    } catch (e) {
      console.error('[orders] swap indexer lookup failed:', e);
    }
  }

  if (rows) {
    // Never cache a half-read history: that kept showing customers an incomplete list for minutes
    if (edge && complete) {
      await edge.put(cacheKey, new Response(JSON.stringify(rows), { headers: { 'Cache-Control': 'public, max-age=180' } }));
    }
    return Object.assign(rows, { complete });
  }

  const saved: SwapRow[] = [];
  let sawAny = false;
  for (const t of scanTargets(env)) {
    const state = await env.ORDER_STORE.get(t.stateKey(w));
    if (!state) continue;
    try {
      saved.push(...(JSON.parse(state) as ScanState).rows);
      sawAny = true;
    } catch {
      // unreadable
    }
  }
  if (sawAny) return saved;
  throw new Error('swap lookup unavailable');
}

/**
 * GET /swaps/unfinished?wallet=0x...
 * Finds recent GoodCash swaps made by this wallet that never got a payout (or whose payout
 * order was never paid), so the app can offer to finish them without the customer doing anything.
 */
async function handleUnfinishedSwaps(request: Request, env: Env): Promise<Response> {
  const limited = await checkRateLimit(request, env, 'unfinished');
  if (limited) return limited;

  const wallet = new URL(request.url).searchParams.get('wallet') ?? '';
  if (!/^0x[0-9a-fA-F]{40}$/.test(wallet)) return err('Invalid wallet address', 400);

  let rows: SwapRow[];
  try {
    rows = await getWalletSwapRows(wallet, env);
  } catch {
    return err('Could not check your swaps right now.', 503);
  }

  const now = Math.floor(Date.now() / 1000);
  const recent = rows
    .map((r) => ({
      txHash: r.transactionHash,
      at: parseInt(r.timeStamp, 16),
      data: r.data.startsWith('0x') ? r.data.slice(2) : r.data,
    }))
    .filter((r) => r.data.length >= 128 && now - r.at <= THIRTY_DAYS_S)
    .sort((a, b) => b.at - a.at)
    .slice(0, 8);
  const oneTapHashes = new Set(rows.filter((r) => r.v2).map((r) => r.transactionHash.toLowerCase()));

  const swaps: Array<{ txHash: string; amountG: string; usdtReceived: string; at: number }> = [];
  for (const r of recent) {
    // A one-tap cash out pays the partner in the same transaction, so there is never a payout left to finish
    if (oneTapHashes.has(r.txHash.toLowerCase())) continue;
    const orderId = await env.ORDER_STORE.get(`swap:${r.txHash.toLowerCase()}`);
    if (orderId) {
      const status = await lookupOrderStatus(orderId, env);
      if (status && !UNPAID_STATUSES.has(status)) continue; // already paid out or in progress
    }
    const amountIn = BigInt(`0x${r.data.slice(0, 64)}`);
    const amountOut = BigInt(`0x${r.data.slice(64, 128)}`);
    swaps.push({
      txHash: r.txHash,
      amountG: (Number(amountIn) / 1e18).toString(),
      usdtReceived: (Number(amountOut) / 1e6).toString(),
      at: r.at,
    });
  }
  return json({ swaps });
}

const SupportSchema = z.object({
  email: z.string().trim().email().max(200),
  topic: z.enum(['not_arrived', 'payment_failed', 'wrong_amount', 'charged_nothing', 'other']),
  message: z.string().trim().min(10).max(2000),
  context: z
    .object({
      orderId: z.string().max(80).optional(),
      txHash: z.string().max(80).optional(),
      wallet: z.string().max(60).optional(),
      status: z.string().max(60).optional(),
      amountG: z.string().max(40).optional(),
      naira: z.string().max(40).optional(),
      createdAt: z.string().max(60).optional(),
      page: z.string().max(200).optional(),
      userAgent: z.string().max(300).optional(),
    })
    .default({}),
});

const TOPIC_LABELS: Record<string, string> = {
  not_arrived: 'Naira has not arrived',
  payment_failed: "Payment didn't go through",
  wrong_amount: 'Amount looks wrong',
  charged_nothing: 'Charged but nothing happened',
  other: 'Something else',
};

/** POST /support - store a help request and (if configured) email it to the team. */
async function handleSupport(request: Request, env: Env): Promise<Response> {
  const limited = await checkRateLimit(request, env, 'support', 'strict');
  if (limited) return limited;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return err('Invalid JSON body');
  }
  const parsed = SupportSchema.safeParse(body);
  if (!parsed.success) return err('Please check your email and describe the problem (at least 10 characters).');

  const { email, topic, message, context } = parsed.data;
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  const ticketId = `GC-${Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('')}`;

  await env.ORDER_STORE.put(
    `ticket:${ticketId}`,
    JSON.stringify({ ticketId, email, topic, message, context, createdAt: new Date().toISOString() }),
    { expirationTtl: 60 * 60 * 24 * 90 }
  );
  // The team's log gets the ticket id and topic only; the email address stays in the ticket itself.
  console.error(`[support] ticket ${ticketId} topic=${topic} order=${context.orderId ?? '-'}`);

  if (env.RESEND_API_KEY && env.SUPPORT_INBOX) {
    const text = [
      `Ticket ${ticketId}`,
      `Topic: ${TOPIC_LABELS[topic]}`,
      `Customer email: ${email}`,
      '',
      message,
      '',
      '--- Attached automatically ---',
      `Order reference: ${context.orderId ?? '-'}`,
      `Swap transaction: ${context.txHash ? `https://celo.blockscout.com/tx/${context.txHash}` : '-'}`,
      `Wallet: ${context.wallet ?? '-'}`,
      `Status shown: ${context.status ?? '-'}`,
      `Amount: ${context.amountG ?? '-'} G$ -> ${context.naira ?? '-'}`,
      `Cash out time: ${context.createdAt ?? '-'}`,
      `Page: ${context.page ?? '-'}`,
      `Browser: ${context.userAgent ?? '-'}`,
    ].join('\n');
    try {
      await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: env.RESEND_FROM || 'GoodCash Support <onboarding@resend.dev>',
          to: [env.SUPPORT_INBOX],
          reply_to: email,
          subject: `[${ticketId}] ${TOPIC_LABELS[topic]}`,
          text,
        }),
      });
    } catch (e) {
      console.error('[support] email notification failed:', e);
    }
  }

  return json({ ticketId }, 201);
}


/**
 * POST /diag - quiet error reports from the app. Goes to the team's logs only, never shown to users.
 * Carries a short code and message; no bank details and no email addresses.
 */
async function handleDiag(request: Request, env: Env): Promise<Response> {
  const limited = await checkRateLimit(request, env, 'diag', 'strict');
  if (limited) return new Response(null, { status: 204 });
  try {
    const body = (await request.json()) as { kind?: unknown; message?: unknown; orderId?: unknown; txHash?: unknown };
    const clean = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/[\r\n]+/g, ' ').slice(0, n) : '-');
    console.error(
      `[diag] kind=${clean(body.kind, 40)} order=${clean(body.orderId, 60)} tx=${clean(body.txHash, 70)} msg=${clean(body.message, 300)}`
    );
  } catch {
    // ignore malformed reports
  }
  return new Response(null, { status: 204 });
}

/** GET /swaps/:txHash - which payout order belongs to a swap, and its current status. */
async function handleSwapOrder(txHash: string, env: Env): Promise<Response> {
  if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) return err('Invalid transaction hash', 400);
  const orderId = await env.ORDER_STORE.get(`swap:${txHash.toLowerCase()}`);
  if (!orderId) return err('No payout order for this swap', 404);
  const status = await lookupOrderStatus(orderId, env);
  return json({ orderId, status: status ?? 'initiated' });
}


/**
 * GET /history?wallet=0x...
 * Every GoodCash swap this wallet has made, with the payout status of each, so the same wallet shows
 * the same History on any phone or laptop. Public swap data plus order status only: no bank details.
 */
function sentDeps(env: Env): SentDeps {
  return {
    rpc: (method, params) => rpcCall(env, method, params),
    store: {
      get: (k) => env.ORDER_STORE.get(k),
      put: (k, v, o) => env.ORDER_STORE.put(k, v, o),
      list: (o) => env.ORDER_STORE.list(o) as Promise<{ keys: Array<{ name: string }>; list_complete?: boolean; cursor?: string }>,
    },
  };
}

async function handleWalletHistory(request: Request, env: Env): Promise<Response> {
  const limited = await checkRateLimit(request, env, 'history');
  if (limited) return limited;

  const wallet = new URL(request.url).searchParams.get('wallet') ?? '';
  if (!/^0x[0-9a-fA-F]{40}$/.test(wallet)) return err('Invalid wallet address', 400);

  let rows: SwapRow[];
  try {
    rows = await getWalletSwapRows(wallet, env);
  } catch {
    return err('Could not load your history right now.', 503);
  }

  const swaps = rows
    .map((r) => ({
      txHash: r.transactionHash,
      at: parseInt(r.timeStamp, 16),
      data: r.data.startsWith('0x') ? r.data.slice(2) : r.data,
      payTo: r.v2 ? r.payTo : undefined,
    }))
    .filter((r) => r.data.length >= 128)
    .sort((a, b) => b.at - a.at)
    .slice(0, 25);

  let liveLookups = 0;
  const out: Array<{
    txHash: string;
    amountG: string;
    usdtReceived: string;
    at: number;
    orderId?: string;
    status?: string;
    naira?: string;
    resent?: { orderId: string; status?: string };
  }> = [];
  for (const r of swaps) {
    const key = r.txHash.toLowerCase();
    let orderId = await env.ORDER_STORE.get(`swap:${key}`);
    // A one-tap cash out paid the partner's deposit address directly: find its order from that address
    if (!orderId && r.payTo) {
      const link = await env.ORDER_STORE.get(`rcv:${r.payTo.toLowerCase()}`);
      if (link) {
        try {
          const parsedLink = JSON.parse(link) as { o?: string; n?: string };
          if (parsedLink.o) {
            orderId = parsedLink.o;
            await env.ORDER_STORE.put(`swap:${key}`, orderId, { expirationTtl: 60 * 60 * 24 * 400 });
            if (parsedLink.n) await env.ORDER_STORE.put(`naira:${key}`, parsedLink.n, { expirationTtl: 60 * 60 * 24 * 400 });
          }
        } catch {
          // unreadable link: show the swap without an order
        }
      }
    }
    let status: string | undefined;
    if (orderId) {
      const done = await env.ORDER_STORE.get(`done:${key}`);
      if (done) {
        status = done;
      } else if (liveLookups < 8) {
        liveLookups += 1;
        status = (await lookupOrderStatus(orderId, env)) ?? undefined;
        if (status && PAID_STATUSES.has(status)) {
          await env.ORDER_STORE.put(`done:${key}`, status, { expirationTtl: 60 * 60 * 24 * 400 });
        }
      }
    }
    // Sent to the bank again after a refund (handleResend): show the newest payout made from it
    let resent: { orderId: string; status?: string } | undefined;
    if (orderId && status === 'refunded') {
      const again = await env.ORDER_STORE.get(`resend:${orderId}`);
      if (again) {
        const doneAgain = await env.ORDER_STORE.get(`done:${again}`);
        let againStatus = doneAgain ?? undefined;
        if (!againStatus && liveLookups < 8) {
          liveLookups += 1;
          againStatus = (await lookupOrderStatus(again, env)) ?? undefined;
          if (againStatus && PAID_STATUSES.has(againStatus)) await env.ORDER_STORE.put(`done:${again}`, againStatus, { expirationTtl: 60 * 60 * 24 * 400 });
        }
        resent = { orderId: again, ...(againStatus ? { status: againStatus } : {}) };
      }
    }
    const naira = (await env.ORDER_STORE.get(`naira:${key}`)) ?? undefined;
    out.push({
      txHash: r.txHash,
      amountG: (Number(BigInt(`0x${r.data.slice(0, 64)}`)) / 1e18).toString(),
      usdtReceived: (Number(BigInt(`0x${r.data.slice(64, 128)}`)) / 1e6).toString(),
      at: r.at,
      ...(orderId ? { orderId } : {}),
      ...(status ? { status } : {}),
      ...(naira ? { naira } : {}),
      ...(resent ? { resent } : {}),
    });
  }
  const sends = await listSends(wallet, sentDeps(env)).catch(() => []);
  return json({ swaps: out, onramps: await listWalletOnramps(wallet, env), sends: await withSendNames(sends, env), complete: (rows as { complete?: boolean }).complete !== false });
}

/**
 * Each send with the @name of the wallet it went to (toName), so History can say "Sent to @tunde" without the phone
 * asking for every name itself: people on the same mobile network share an IP, and the per-IP limit on /profile/find
 * then refused those lookups (28 Dec 2026). Up to 20 different wallets; a lookup that fails just leaves the name out.
 */
async function withSendNames<T extends { to: string }>(sends: T[], env: Env): Promise<Array<T & { toName?: string }>> {
  const wallets = [...new Set(sends.map((s) => s.to.toLowerCase()))].slice(0, 20);
  if (wallets.length === 0) return sends;
  const deps = liveProfileDeps(env, (w) => personOf({ rpc: rpcFor(env) } as unknown as TankDeps, w));
  const names = new Map<string, string>();
  await Promise.all(
    wallets.map(async (w) => {
      try {
        const p = await findByWallet(deps, w);
        if (p) names.set(w, p.name);
      } catch {
        /* leave this name out */
      }
    }),
  );
  return sends.map((s) => {
    const n = names.get(s.to.toLowerCase());
    return n ? { ...s, toName: n } : s;
  });
}

/** GET /milestones?wallet=0x... - counts for the Milestones badges (wrapped.ts). Never money. */
async function handleMilestones(request: Request, env: Env): Promise<Response> {
  const limited = await checkRateLimit(request, env, 'milestones', 'read');
  if (limited) return limited;
  const wallet = new URL(request.url).searchParams.get('wallet') ?? '';
  if (!/^0x[0-9a-fA-F]{40}$/.test(wallet)) return err('Invalid wallet address', 400);
  if (!canHaveProfile(wallet)) return err('Unknown wallet', 400);
  let rows: SwapRow[];
  try {
    rows = await yearSwapRows(wallet, env);
  } catch {
    return err('Could not load your milestones right now.', 503);
  }
  const swaps: WrappedSwap[] = rows
    .map((r) => ({ txHash: r.transactionHash, at: parseInt(r.timeStamp, 16), data: r.data.startsWith('0x') ? r.data.slice(2) : r.data }))
    .filter((r) => r.data.length >= 128)
    .map((r) => ({ txHash: r.txHash, at: r.at, usdt: Number(BigInt(`0x${r.data.slice(64, 128)}`)) / 1e6 }));
  const sends = await listSends(wallet, sentDeps(env)).catch(() => []);
  const topUps = (await listWalletOnramps(wallet, env).catch(() => [])).filter((o) => o.arrived).length;
  return json({ ...buildMilestones(swaps, sends.length, topUps), complete: (rows as { complete?: boolean }).complete !== false });
}

/** GET /wrapped?wallet=0x... - "Your 2026 with GoodCash": this wallet's year in counts (wrapped.ts). */
async function handleWrapped(request: Request, env: Env): Promise<Response> {
  const limited = await checkRateLimit(request, env, 'wrapped', 'read');
  if (limited) return limited;
  const wallet = new URL(request.url).searchParams.get('wallet') ?? '';
  if (!/^0x[0-9a-fA-F]{40}$/.test(wallet)) return err('Invalid wallet address', 400);
  if (!canHaveProfile(wallet)) return err('Unknown wallet', 400);
  let rows: SwapRow[];
  try {
    rows = await yearSwapRows(wallet, env);
  } catch {
    return err('Could not load your year right now.', 503);
  }
  const swaps: WrappedSwap[] = rows
    .map((r) => ({ txHash: r.transactionHash, at: parseInt(r.timeStamp, 16), data: r.data.startsWith('0x') ? r.data.slice(2) : r.data }))
    .filter((r) => r.data.length >= 128)
    .map((r) => ({ txHash: r.txHash, at: r.at, usdt: Number(BigInt(`0x${r.data.slice(64, 128)}`)) / 1e6 }));
  const sends = await listSends(wallet, sentDeps(env)).catch(() => []);
  const deps = liveProfileDeps(env, (w) => personOf({ rpc: rpcFor(env) } as unknown as TankDeps, w));
  const year = await buildWrapped(2026, swaps, sends.map((s) => ({ to: s.to, at: s.at })), {
    nairaOf: async (tx) => {
      const v = Number(await env.ORDER_STORE.get(`naira:${tx.toLowerCase()}`));
      return Number.isFinite(v) && v > 0 ? v : null;
    },
    nameOf: async (w) => (await findByWallet(deps, w))?.name ?? null,
  });
  return json({ ...year, complete: (rows as { complete?: boolean }).complete !== false });
}

// ---------------------------------------------------------------------------
// Route handlers
// ---------------------------------------------------------------------------

/**
 * POST /orders
 * Create a Paycrest off-ramp order. The Paycrest API key stays server-side.
 */
/**
 * Ask the payout partner for an off-ramp order. Returns the order, or a ready-made friendly error response.
 * The partner's API key stays on the server.
 */
/**
 * GoodCash's own fee on a cash out, as a percent of the payout. Off unless BOTH a percent and an EVM fee address
 * are configured. Capped at 5 so a typo can never charge a customer a lot.
 */
export function goodcashFeePercent(env: Env): number {
  const pct = Number(env.SENDER_FEE_PERCENT);
  if (!Number.isFinite(pct) || pct <= 0 || pct > 5) return 0;
  if (!env.SENDER_FEE_ADDRESS || !/^0x[0-9a-fA-F]{40}$/.test(env.SENDER_FEE_ADDRESS)) return 0;
  return pct;
}

/**
 * The fee we actually charge on this order: the configured percent, but only when the customer's screen showed that
 * same percent. An older screen (or a different build) that does not show the fee is never charged it.
 */
export function chargedFeePercent(env: Env, shown: number | undefined): number {
  const configured = goodcashFeePercent(env);
  return configured > 0 && typeof shown === 'number' && Math.abs(shown - configured) < 1e-9 ? configured : 0;
}

/**
 * A partner error, safe for our logs: the field and message only, with long digit runs (account numbers, BVN/NIN,
 * phone numbers) and email addresses masked, because the partner may echo back what we sent.
 */
export function safePartnerError(text: string): string {
  let field = '';
  let message = text;
  try {
    const j = JSON.parse(text) as { field?: unknown; message?: unknown; error?: unknown };
    field = typeof j.field === 'string' ? j.field : '';
    message = typeof j.message === 'string' ? j.message : typeof j.error === 'string' ? j.error : text;
  } catch {
    // not JSON: keep the raw text, masked below
  }
  const masked = message
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]')
    .replace(/\d{6,}/g, '[number]')
    .replace(/[\r\n]+/g, ' ')
    .slice(0, 160);
  return `${field ? `field=${field} ` : ''}${masked}`;
}

async function createPaycrestOrderRaw(
  env: Env,
  input: {
    amount: string;
    refundAddress: string;
    recipient: { institution: string; accountIdentifier: string; accountName: string; memo?: string };
    reference: string;
    /** The fee percent the customer's screen showed (see chargedFeePercent) */
    feePercentShown?: number;
    /** Partner orders: the exact total fee percent (GoodCash + partner) already checked against what was shown */
    feePercentOverride?: number;
  }
): Promise<{ order: PaycrestOrderResponse } | { response: Response }> {
  const feePct =
    input.feePercentOverride !== undefined
      ? input.feePercentOverride > 0 && input.feePercentOverride <= 5 && /^0x[0-9a-fA-F]{40}$/.test(env.SENDER_FEE_ADDRESS ?? '')
        ? input.feePercentOverride
        : 0
      : chargedFeePercent(env, input.feePercentShown);
  const feeFields: Record<string, string> =
    feePct > 0
      ? // A percent fee. "customer" pays the partner's own transaction fee on top, so GoodCash earns the full percent
        // even on small orders (otherwise the partner's fee would swallow it).
        { senderFeePercent: String(feePct), senderFeeAddress: env.SENDER_FEE_ADDRESS as string, transactionFeePayer: 'customer' }
      : // Paycrest rejects an explicit zero fee ("Sender fee must be greater than zero") and requires a fee address
        // whenever a fee is set. So send no fee at all unless the team configures both.
        env.SENDER_FEE && Number(env.SENDER_FEE) > 0 && env.SENDER_FEE_ADDRESS
        ? { senderFee: env.SENDER_FEE, senderFeeAddress: env.SENDER_FEE_ADDRESS }
        : {};
  const paycrestBody = {
    amount: input.amount,
    ...feeFields,
    source: {
      type: 'crypto',
      currency: 'USDT',
      network: 'celo',
      refundAddress: input.refundAddress,
    },
    destination: {
      type: 'fiat',
      currency: 'NGN',
      recipient: {
        institution: input.recipient.institution,
        accountIdentifier: input.recipient.accountIdentifier,
        accountName: input.recipient.accountName,
        memo: input.recipient.memo ?? 'GoodCash',
      },
    },
    reference: input.reference,
  };

  const post = (body: unknown) =>
    fetch(`${env.PAYCREST_BASE_URL}/v2/sender/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'API-Key': env.PAYCREST_API_KEY,
      },
      body: JSON.stringify(body),
    });

  try {
    let res = await post(paycrestBody);
    if (!res.ok && feePct > 0 && (res.status === 400 || res.status === 422)) {
      // The partner may refuse our fee setting (for example a cap on the profile). Never block a customer's cash out
      // over our own fee: log it for the team and create the order without the fee.
      console.error(`[orders] Paycrest refused the GoodCash fee (${res.status}): ${safePartnerError(await res.text())}. Retrying without it.`);
      const { senderFeePercent: _a, senderFeeAddress: _b, transactionFeePayer: _c, ...noFee } = paycrestBody as Record<string, unknown>;
      res = await post(noFee);
    }
    if (!res.ok) {
      const errText = await res.text();
      // Sanitise: do not forward raw Paycrest error which may contain internal details
      console.error(`[orders] Paycrest error ${res.status} (order amount ${input.amount}): ${safePartnerError(errText)}`);
      // Low liquidity: the partner has no provider for this size right now. Never tell the customer to go bigger.
      if (/no provider|liquidity/i.test(errText)) {
        return { response: err("Our bank partner can't send this much right now. Nothing was sent. Please try a smaller amount, or try again later.", 400) };
      }
      // A refusal of the order itself (not an outage) usually means it is too small for the partner: say so plainly
      if (res.status === 400 || res.status === 422) {
        return { response: err('The payout partner could not take an order this small. Please try a slightly larger amount.', 400) };
      }
      return { response: err('The payout partner could not create the order right now. Please try again shortly.', 502) };
    }
    return { order: unwrapPaycrestData<PaycrestOrderResponse>(await res.json()) };
  } catch (e) {
    console.error('[orders] Paycrest fetch failed:', e);
    return { response: err('Off-ramp provider is unreachable. Please try again later.', 503) };
  }
}

/** A one-way fingerprint of where an order pays out, so we can tell whether two orders are for the same bank account. */
async function recipientFingerprint(input: { recipient: { institution: string; accountIdentifier: string } ; refundAddress: string }): Promise<string> {
  const data = new TextEncoder().encode(`${input.recipient.institution}|${input.recipient.accountIdentifier}|${input.refundAddress.toLowerCase()}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function toClientOrder(o: PaycrestOrderResponse): ClientOrderResponse {
  return {
    orderId: o.id,
    receiveAddress: o.providerAccount.receiveAddress,
    amountToSend: o.providerAccount.amountToTransfer,
    currency: o.providerAccount.currency,
    network: o.providerAccount.network,
    memo: o.providerAccount.memo,
    amount: o.amount,
    rate: o.rate,
    expectedNaira: expectedNairaFromOrder(o),
    senderFee: o.senderFee ?? '0',
    transactionFee: o.transactionFee,
    validUntil: o.providerAccount.validUntil,
    status: o.status ?? 'initiated',
  };
}

async function fetchPaycrestOrder(orderId: string, env: Env): Promise<PaycrestOrderResponse | null> {
  try {
    const res = await fetch(`${env.PAYCREST_BASE_URL}/v2/sender/orders/${orderId}`, { headers: { 'API-Key': env.PAYCREST_API_KEY } });
    if (!res.ok) return null;
    const o = unwrapPaycrestData<PaycrestOrderResponse>(await res.json());
    return o?.providerAccount ? { ...o, id: o.id ?? orderId } : null;
  } catch {
    return null;
  }
}

async function handleCreateOrder(request: Request, env: Env): Promise<Response> {
  const limited = await checkRateLimit(request, env, 'orders');
  if (limited) return limited;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return err('Invalid JSON body');
  }

  const parsed = CreateOrderSchema.safeParse(body);
  if (!parsed.success) {
    return invalidRequest(parsed.error.issues, 'orders');
  }
  const notVerified = await verifiedGate(env, parsed.data.refundAddress);
  if (notVerified) return notVerified;

  const swapCheck = await verifySwapOnChain(
    parsed.data.swapTxHash,
    parsed.data.refundAddress,
    parsed.data.amount,
    env
  );
  if (swapCheck) return swapCheck;

  // One swap should only ever be paid out once. An earlier order that is still unpaid may be replaced.
  const swapKey = parsed.data.swapTxHash ? `swap:${parsed.data.swapTxHash.toLowerCase()}` : null;
  const previousOrderId = swapKey ? await env.ORDER_STORE.get(swapKey) : null;
  if (previousOrderId) {
    const previous = await lookupOrderStatus(previousOrderId, env);
    if (previous && !UNPAID_STATUSES.has(previous)) {
      return err('This swap already has a payout in progress.', 409);
    }
    // An order that is still open (and may be mid-payment) is handed back, never replaced by a second one.
    // Only when it was made for the SAME bank account: anyone can ask for an order on a public swap, and a
    // customer must never be handed an order that pays out to somebody else's bank.
    const sameRecipient =
      swapKey !== null && (await env.ORDER_STORE.get(`swaprec:${swapKey.slice(5)}`)) === (await recipientFingerprint(parsed.data));
    if (previous === 'initiated' && sameRecipient) {
      const open = await fetchPaycrestOrder(previousOrderId, env);
      const until = open?.providerAccount?.validUntil ? new Date(open.providerAccount.validUntil).getTime() : 0;
      if (open && open.status === 'initiated' && until - Date.now() > 120_000 && open.providerAccount.amountToTransfer) {
        const sameAmount = Math.abs(Number(open.providerAccount.amountToTransfer) - Number(parsed.data.amount)) < 0.05;
        if (sameAmount) return json(toClientOrder(open), 200);
      }
    }
  }

  const input: CreateOrderInput = parsed.data;
  const created = await createPaycrestOrderRaw(env, {
    amount: input.amount,
    refundAddress: input.refundAddress,
    recipient: input.recipient,
    reference: input.reference ?? generateRef(),
    feePercentShown: input.feePercent,
  });
  if ('response' in created) return created.response;
  const paycrestResponse = created.order;

  // Store lightweight state in KV so webhooks can update it
  const orderState = {
    status: paycrestResponse.status ?? 'initiated',
    receiveAddress: paycrestResponse.providerAccount.receiveAddress,
    amountToTransfer: paycrestResponse.providerAccount.amountToTransfer,
    validUntil: paycrestResponse.providerAccount.validUntil,
    paymentReference: null as string | null,
    createdAt: Date.now(),
  };
  await env.ORDER_STORE.put(
    `order:${paycrestResponse.id}`,
    JSON.stringify(orderState),
    { expirationTtl: 86400 }, // 24 hours
  );
  await markWork(env, 'orders');

  if (swapKey) {
    await env.ORDER_STORE.put(swapKey, paycrestResponse.id, { expirationTtl: 60 * 60 * 24 * 400 });
    await env.ORDER_STORE.put(`swaprec:${swapKey.slice(5)}`, await recipientFingerprint(parsed.data), { expirationTtl: 60 * 60 * 3 });
    const naira = expectedNairaFromOrder(paycrestResponse);
    if (naira) {
      await env.ORDER_STORE.put(`naira:${swapKey.slice(5)}`, naira, { expirationTtl: 60 * 60 * 24 * 400 });
    }
  }

  return json(toClientOrder(paycrestResponse), 201);
}

/**
 * GET /orders/:id
 * Poll order status. Reads from KV (updated by webhook) for fast response.
 * Falls back to Paycrest API if KV has no entry.
 */
async function handleGetOrder(orderId: string, env: Env): Promise<Response> {
  if (!orderId || !/^[0-9a-f-]{36}$/.test(orderId)) {
    return err('Invalid order ID format', 400);
  }

  // Statuses that never change again can be served straight from KV
  const TERMINAL = new Set(['settled', 'refunded', 'expired', 'cancelled', 'error']);

  type CachedState = {
    status: string;
    receiveAddress: string;
    amountToTransfer: string;
    validUntil: string;
    paymentReference: string | null;
  };
  const cachedRaw = await env.ORDER_STORE.get(`order:${orderId}`);
  const cached = cachedRaw ? (JSON.parse(cachedRaw) as CachedState) : null;

  const fromCache = (state: CachedState): ClientStatusResponse => ({
    orderId,
    status: state.status,
    receiveAddress: state.receiveAddress,
    amountToSend: state.amountToTransfer,
    validUntil: state.validUntil,
    paymentReference: state.paymentReference,
  });

  if (cached && TERMINAL.has(cached.status)) return json(fromCache(cached));

  // Not final yet: ask Paycrest, because the webhook may not be set up or may be late
  let res: Response;
  try {
    res = await fetch(`${env.PAYCREST_BASE_URL}/v2/sender/orders/${orderId}`, {
      headers: { 'API-Key': env.PAYCREST_API_KEY },
    });
  } catch {
    if (cached) return json(fromCache(cached));
    return err('The payout partner is unreachable right now.', 503);
  }

  if (res.status === 404) return err('Order not found', 404);
  if (!res.ok) {
    console.error(`[orders] Paycrest order lookup error ${res.status}`);
    if (cached) return json(fromCache(cached));
    return err('The payout partner could not be reached right now.', 502);
  }

  const data = unwrapPaycrestData<PaycrestStatusResponse>(await res.json());
  if (PAID_STATUSES.has(data.status)) await sendPaidEmailIfRequested(orderId, env);
  const clientStatus: ClientStatusResponse = {
    orderId: data.id ?? orderId,
    status: data.status,
    receiveAddress: data.providerAccount?.receiveAddress ?? cached?.receiveAddress,
    amountToSend: data.providerAccount?.amountToTransfer ?? cached?.amountToTransfer,
    validUntil: data.providerAccount?.validUntil ?? cached?.validUntil,
    paymentReference: data.paymentReference ?? cached?.paymentReference ?? null,
  };

  if (cached && data.status && data.status !== cached.status) {
    await env.ORDER_STORE.put(
      `order:${orderId}`,
      JSON.stringify({ ...cached, status: data.status, paymentReference: clientStatus.paymentReference ?? null }),
      { expirationTtl: 86400 }
    );
  }
  return json(clientStatus);
}

/**
 * POST /webhooks/paycrest
 * Receives signed Paycrest events and updates KV order state.
 * Bank details are NOT stored or logged.
 */
async function handleWebhook(request: Request, env: Env, waitUntil?: (p: Promise<unknown>) => void): Promise<Response> {
  const rawBody = await request.text();

  // Verify signature: X-Paycrest-Signature header is HMAC-SHA256(secret, body)
  const signatureHeader = request.headers.get('X-Paycrest-Signature')?.trim().toLowerCase() ?? '';
  const expectedSig = await hmacSha256Hex(env.PAYCREST_API_SECRET, rawBody);

  const valid = await timingSafeEqual(signatureHeader, expectedSig);
  if (!valid) {
    console.warn('[webhook] Invalid signature — rejected');
    return new Response('Forbidden', { status: 403 });
  }

  let event: { event: string; data: { id: string; status: string; paymentReference?: string | null } };
  try {
    event = JSON.parse(rawBody);
  } catch {
    return new Response('Bad Request', { status: 400 });
  }

  const { id, status, paymentReference } = event.data ?? {};
  if (!id) return new Response('OK', { status: 200 }); // ignore malformed

  // Naira-in order delivered: tell the customer even if the app is closed
  if (status === 'settled' && (await env.ORDER_STORE.get(`onramp:${id}`))) {
    await updateOnrampHistory(env, id, { stage: 'done' });
    await countTopUpSafely(env.ORDER_STORE, id, env.STATS_EXCLUDE_WALLETS);
    await maybeSendOnrampReady(id, env);
    return new Response('OK', { status: 200 });
  }

  // Naira-in order held for a compliance review: the status stays "pending", so remember it separately
  if (event.event === 'payment_order.compliance_hold' && (await env.ORDER_STORE.get(`onramp:${id}`))) {
    await env.ORDER_STORE.put(`onramphold:${id}`, '1', { expirationTtl: 14 * 24 * 3600 });
    await updateOnrampHistory(env, id, { stage: 'review' });
    return new Response('OK', { status: 200 });
  }

  // Update KV — only status and paymentReference (no PII)
  const existing = await env.ORDER_STORE.get(`order:${id}`);
  if (existing) {
    const state = JSON.parse(existing);
    // A late or repeated message must never move an order backwards (e.g. "settled" back to "pending")
    if (status && !statusMovesBackwards(state.status, status)) state.status = status;
    state.paymentReference = paymentReference ?? state.paymentReference ?? null;
    await env.ORDER_STORE.put(`order:${id}`, JSON.stringify(state), { expirationTtl: 86400 });
  }

  if (status && PAID_STATUSES.has(status)) await sendPaidEmailIfRequested(id, env);

  // A partner's cash out: refresh it and send the partner's webhook (in the background when possible)
  await partnerOrderUpdated(env, id, v1Deps, waitUntil);

  // Return 200 quickly so Paycrest does not retry
  return new Response('OK', { status: 200 });
}

/**
 * GET /institutions/:currency
 * Proxies Paycrest's supported-institution list so the API key stays server-side.
 */
async function handleGetInstitutions(currency: string, env: Env): Promise<Response> {
  if (!/^[A-Z]{3}$/.test(currency)) {
    return err('Currency must be a three-letter uppercase ISO code', 400);
  }

  const out = await fetchInstitutionList(currency, env);
  return 'institutions' in out ? json({ institutions: out.institutions }) : err(out.error, out.status);
}

/** The payout partner's bank list for a currency. Shared by the app and the partner API. */
export async function fetchInstitutionList(
  currency: string,
  env: Env
): Promise<{ institutions: PaycrestInstitution[] } | { error: string; status: number }> {
  const base = env.PAYCREST_BASE_URL || 'https://api.paycrest.io';
  try {
    const res = await fetch(`${base}/v2/institutions/${currency}`, {
      headers: {
        Accept: 'application/json',
        'API-Key': env.PAYCREST_API_KEY,
      },
    });
    if (!res.ok) {
      console.error(`[orders] Paycrest institutions error ${res.status}`);
      return { error: `Institution list unavailable (${res.status})`, status: 502 };
    }

    const payload = (await res.json()) as { data?: PaycrestInstitution[] };
    const institutions = Array.isArray(payload.data)
      ? payload.data.filter(
          (item): item is PaycrestInstitution =>
            typeof item?.name === 'string' &&
            typeof item?.code === 'string' &&
            typeof item?.type === 'string'
        )
      : [];

    return { institutions };
  } catch (e) {
    console.error('[orders] Paycrest institutions fetch failed:', e);
    return { error: 'Institution list unavailable', status: 503 };
  }
}

/** The bank list for naira, cached at the edge for an hour (same cache as the app). Null when unavailable. */
export async function cachedInstitutionList(env: Env): Promise<PaycrestInstitution[] | null> {
  const res = await edgeCached('institutions-NGN', 3600, () => handleGetInstitutions('NGN', env));
  if (!res.ok) return null;
  const d = (await res.json().catch(() => ({}))) as { institutions?: PaycrestInstitution[] };
  return Array.isArray(d.institutions) ? d.institutions : null;
}

/**
 * POST /verify-account
 * Resolves a bank account name through Paycrest before an order is created.
 */
async function handleVerifyAccount(request: Request, env: Env): Promise<Response> {
  const limited = await checkRateLimit(request, env, 'verify-account');
  if (limited) return limited;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return err('Invalid JSON body');
  }

  const parsed = VerifyAccountSchema.safeParse(body);
  if (!parsed.success) {
    return err('institution and accountIdentifier are required');
  }
  const out = await verifyAccountName(parsed.data, env);
  if ('error' in out) return err(out.error, out.status);
  return json({ accountName: out.accountName, message: out.message });
}

/** The account holder's name for a bank account, from the payout partner. Shared by the app and the partner API. */
export async function verifyAccountName(
  input: { institution: string; accountIdentifier: string },
  env: Env
): Promise<{ accountName: string; message: string } | { error: string; status: number; reason: 'not_found' | 'unavailable' }> {
  const base = env.PAYCREST_BASE_URL || 'https://api.paycrest.io';
  let res: Response;
  try {
    res = await fetch(`${base}/v2/verify-account`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'API-Key': env.PAYCREST_API_KEY,
      },
      body: JSON.stringify({ institution: input.institution, accountIdentifier: input.accountIdentifier }),
    });
  } catch (e) {
    console.error('[orders] Paycrest verify-account fetch failed:', e);
    return { error: 'Failed to verify account. Please try again.', status: 503, reason: 'unavailable' };
  }

  const payload = (await res.json().catch(() => ({}))) as { message?: string; data?: unknown };

  if (res.status === 400) {
    return { error: payload.message || 'Account could not be verified. Check the institution and account number.', status: 400, reason: 'not_found' };
  }
  if (!res.ok) {
    return { error: payload.message || 'Failed to verify account. Please try again.', status: 503, reason: 'unavailable' };
  }

  const accountName = typeof payload.data === 'string' ? payload.data.trim() : '';
  if (!accountName || accountName.toUpperCase() === 'OK') {
    return { error: 'Account name could not be resolved for this account.', status: 503, reason: 'unavailable' };
  }

  return { accountName, message: payload.message ?? 'Account name was fetched successfully' };
}

/**
 * GET /rates
 * Proxies Paycrest rates endpoint with CORS headers.
 */
async function edgeCached(key: string, ttlSeconds: number, make: () => Promise<Response>): Promise<Response> {
  const edge = typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined;
  if (!edge) return make();
  const cacheKey = new Request(`https://cache.goodcash.invalid/${key}`);
  const hit = await edge.match(cacheKey);
  if (hit) return new Response(hit.body, { status: hit.status, headers: { 'Content-Type': 'application/json' } });
  const fresh = await make();
  if (fresh.ok) {
    await edge.put(cacheKey, new Response(await fresh.clone().text(), { headers: { 'Cache-Control': `public, max-age=${ttlSeconds}`, 'Content-Type': 'application/json' } }));
  }
  return fresh;
}

async function handleGetRates(env: Env): Promise<Response> {
  return edgeCached('rates', 15, () => fetchRates(env));
}

/** Naira per dollar the payout partner pays right now (cached at the edge for 15 seconds). Null when unavailable. */
export async function fetchNgnRate(env: Env): Promise<number | null> {
  try {
    const res = await handleGetRates(env);
    if (!res.ok) return null;
    const data = (await res.json()) as { data?: { sell?: { rate?: unknown } } };
    const rate = Number(data?.data?.sell?.rate);
    return Number.isFinite(rate) && rate > 0 ? rate : null;
  } catch {
    return null;
  }
}

async function fetchRates(env: Env): Promise<Response> {
  const base = env.PAYCREST_BASE_URL || 'https://api.paycrest.io';
  try {
    const res = await fetch(`${base}/v2/rates/celo/USDT/1/NGN?side=sell`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      return err(`Paycrest rate error (${res.status})`, 502);
    }
    const data = (await res.json()) as { data?: { sell?: { rate?: unknown } } };
    const sellRate = data?.data?.sell?.rate;
    if (sellRate === undefined || sellRate === null || sellRate === '') {
      return err('Paycrest sell rate missing from response', 502);
    }
    return json(data);
  } catch (e) {
    console.error('[orders] Paycrest rates fetch failed:', e);
    return err('Paycrest rate service unreachable', 503);
  }
}

// ---------------------------------------------------------------------------
// One-tap cash out (GoodCashRouterV2)
//
// The customer's single wallet confirmation swaps their G$ and pays the payout partner in the same
// transaction. For that, the payout order has to exist BEFORE the swap, sized to the swap's guaranteed
// minimum, and the router pays the partner exactly the order's amount (anything left goes back to the customer).
// ---------------------------------------------------------------------------

const OneTapOrderSchema = z.object({
  /** The least USDT the swap will produce (the customer's price protection), 6 decimals */
  minUsdt: z.string().regex(/^\d+(\.\d{1,6})?$/, 'Must be a decimal number string'),
  /** G$ the customer is about to cash out (checked against their balance) */
  amountG: z.string().regex(/^\d+(\.\d{1,6})?$/, 'Must be a decimal number string'),
  refundAddress: z.string().regex(/^0x[0-9a-fA-F]{40}$/, 'Must be a valid Ethereum/Celo address'),
  recipient: RecipientSchema,
  reference: z.string().min(8).max(64).regex(/^[a-zA-Z0-9_-]+$/).optional(),
  /** The GoodCash fee percent the customer's screen showed. The fee is charged only when this matches the server's setting. */
  feePercent: z.number().min(0).max(5).optional(),
});

/** The payout partner keeps about this much of the dollars; the order is sized below the minimum by it. */
const ONE_TAP_FEE_RESERVE_ATOMIC = 20_000n; // 0.02 USDT

function toAtomic18(value: string): bigint {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 10n ** 18n + BigInt((fraction + '0'.repeat(18)).slice(0, 18));
}

function fromAtomic6Str(v: bigint): string {
  const whole = v / 1_000_000n;
  const frac = (v % 1_000_000n).toString().padStart(6, '0');
  return `${whole}.${frac}`;
}

/**
 * Create a payout order sized so that payout + fees never exceed the swap's guaranteed minimum, and remember it.
 * Shared by the app's one-tap flow and the partner API.
 */
export async function createSizedOneTapOrder(
  env: Env,
  input: {
    minUsdtAtomic: bigint;
    refundAddress: string;
    recipient: { institution: string; accountIdentifier: string; accountName: string; memo?: string };
    reference: string;
    feePercentShown?: number;
    feePercentOverride?: number;
  }
): Promise<{ order: PaycrestOrderResponse; receive: string; payAmountAtomic: bigint } | { response: Response; reason?: 'amount_too_small' }> {
  const minAtomic = input.minUsdtAtomic;
  const floor = toAtomic6(PAYCREST_MIN_USDT.toFixed(2));
  // Start from what fits: (guaranteed minimum - partner fee) / (1 + GoodCash fee %). The loop below corrects any rounding.
  const feePct = input.feePercentOverride !== undefined ? input.feePercentOverride : chargedFeePercent(env, input.feePercentShown);
  const feeBps = BigInt(Math.round(feePct * 100));
  let amountAtomic = ((minAtomic - ONE_TAP_FEE_RESERVE_ATOMIC) * 10_000n) / (10_000n + feeBps);
  const tooSmall = () => ({ response: err('That amount is too small to pay out after fees. Try a larger amount.', 400), reason: 'amount_too_small' as const });
  if (amountAtomic < floor) return tooSmall();

  // The partner's fee is added on top of the order amount. The total to send must never exceed the guaranteed minimum.
  let order: PaycrestOrderResponse | null = null;
  const reference = input.reference;
  for (let attempt = 0; attempt < 3; attempt++) {
    const created = await createPaycrestOrderRaw(env, {
      amount: fromAtomic6Str(amountAtomic),
      refundAddress: input.refundAddress,
      recipient: input.recipient,
      reference: attempt === 0 ? reference : `${reference}-${attempt}`.slice(0, 64),
      feePercentShown: input.feePercentShown,
      feePercentOverride: input.feePercentOverride,
    });
    if ('response' in created) return { response: created.response };
    const toSend = toAtomic6(created.order.providerAccount.amountToTransfer);
    if (toSend <= minAtomic) {
      order = created.order;
      break;
    }
    amountAtomic -= toSend - minAtomic;
    if (amountAtomic < floor) return tooSmall();
  }
  if (!order) return { response: err('The payout partner could not create the order right now. Please try again shortly.', 502) };

  const receive = order.providerAccount.receiveAddress ?? '';
  if (!/^0x[0-9a-fA-F]{40}$/.test(receive) || /^0x0{40}$/.test(receive)) {
    console.error('[orders] one-tap order had an unusable deposit address');
    return { response: err('The payout partner could not create the order right now. Please try again shortly.', 502) };
  }
  const validUntil = new Date(order.providerAccount.validUntil).getTime();
  if (!Number.isFinite(validUntil) || validUntil - Date.now() < 5 * 60 * 1000) {
    return { response: err('The payout partner could not create the order right now. Please try again shortly.', 502) };
  }

  await env.ORDER_STORE.put(
    `order:${order.id}`,
    JSON.stringify({
      status: order.status ?? 'initiated',
      receiveAddress: receive,
      amountToTransfer: order.providerAccount.amountToTransfer,
      validUntil: order.providerAccount.validUntil,
      paymentReference: null as string | null,
      createdAt: Date.now(),
    }),
    { expirationTtl: 86400 }
  );
  await markWork(env, 'orders');
  // Lets us find the order from the deposit address later (the swap pays that address directly)
  const naira = expectedNairaFromOrder(order);
  await env.ORDER_STORE.put(`rcv:${receive.toLowerCase()}`, JSON.stringify({ o: order.id, ...(naira ? { n: naira } : {}) }), {
    expirationTtl: 60 * 60 * 24 * 14,
  });

  return { order, receive, payAmountAtomic: toAtomic6(order.providerAccount.amountToTransfer) };
}

// ---------------------------------------------------------------------------
// Send a refunded cash out to the bank again (board docs/design/usdt-retry.html, founder 18 Dec 2026)
//
// When a bank payout fails, the payout partner sends the dollars (USDT on Celo) back to the customer's wallet.
// The customer can send those same dollars to a bank again: we make a new payout order and the customer pays it
// with one plain USDT transfer. The partner's own record of the refunded order proves it was ours, from this
// wallet, and how much came back; the bank details are read from it too, so we never store them.
// Each refund can be sent again once at a time: resend:<first order> points at the newest order made from it.
// ---------------------------------------------------------------------------

type PartnerOrder = {
  id?: string;
  status?: string;
  amount?: string;
  senderFee?: string;
  amountReturned?: string;
  source?: { refundAddress?: string };
  destination?: { recipient?: { institution?: string; institutionName?: string; accountIdentifier?: string; accountName?: string } };
  providerAccount?: { validUntil?: string; amountToTransfer?: string };
};

async function fetchPartnerOrder(orderId: string, env: Env): Promise<PartnerOrder | null> {
  try {
    const res = await fetch(`${env.PAYCREST_BASE_URL}/v2/sender/orders/${orderId}`, { headers: { 'API-Key': env.PAYCREST_API_KEY } });
    if (!res.ok) return null;
    return unwrapPaycrestData<PartnerOrder>(await res.json()) ?? null;
  } catch {
    return null;
  }
}

/** What came back to the wallet from a refunded order: the order amount plus our fee (the network fee is kept). */
export function refundedAtomic(o: PartnerOrder): bigint {
  const dec = (v: unknown) => (typeof v === 'string' && /^\d+(\.\d+)?$/.test(v) ? toAtomic6(v) : 0n);
  const returned = dec(o.amountReturned);
  return returned > 0n ? returned : dec(o.amount) + dec(o.senderFee);
}

const RESEND_TTL = 60 * 60 * 24 * 400;
const RESEND_OPEN = new Set(['initiated']);
const RESEND_OVER = new Set(['expired', 'cancelled', 'refunded', 'error']);

export type ResendCheck =
  | { ok: true; root: PartnerOrder; from: PartnerOrder; latestId: string | null; latest: PartnerOrder | null; capAtomic: bigint }
  | { ok: false; status: number; reason: string; error: string; resentOrderId?: string };

/** Can this wallet send this refunded order to the bank again? Reads the partner's records only. */
export async function checkResend(rootId: string, wallet: string, env: Env): Promise<ResendCheck> {
  const root = await fetchPartnerOrder(rootId, env);
  if (!root) return { ok: false, status: 404, reason: 'not_found', error: 'We could not find that cash out.' };
  if (String(root.source?.refundAddress ?? '').toLowerCase() !== wallet) {
    return { ok: false, status: 403, reason: 'wrong_wallet', error: 'That cash out belongs to a different wallet.' };
  }
  if (root.status !== 'refunded') return { ok: false, status: 409, reason: 'not_refunded', error: 'This cash out was not refunded, so there is nothing to send again.' };
  const latestId = await env.ORDER_STORE.get(`resend:${rootId}`);
  let latest: PartnerOrder | null = null;
  let from = root;
  if (latestId) {
    latest = await fetchPartnerOrder(latestId, env);
    if (!latest?.status) return { ok: false, status: 503, reason: 'unavailable', error: 'Could not check this right now. Please try again.' };
    if (!RESEND_OPEN.has(latest.status) && !RESEND_OVER.has(latest.status)) {
      return { ok: false, status: 409, reason: 'already_sent', error: 'This money is already on its way to your bank.', resentOrderId: latestId };
    }
    if (latest.status === 'refunded') from = latest;
  }
  return { ok: true, root, from, latestId, latest, capAtomic: refundedAtomic(from) };
}

async function usdtBalanceAtomic(wallet: string, env: Env): Promise<bigint> {
  const raw = (await rpcCall(env, 'eth_call', [{ to: CELO_USDT, data: `0x70a08231${'0'.repeat(24)}${wallet.slice(2)}` }, 'latest'])) as string;
  return raw && raw !== '0x' ? BigInt(raw) : 0n;
}

type PartnerRecipient = { institution?: string; institutionName?: string; accountIdentifier?: string; accountName?: string };
/** "ADA OKAFOR" -> "ADA O.": enough for the owner to recognise the account, never the full name (these routes need no
 * signature, and anyone can look up a wallet's refunded orders; security audit 22 Dec 2026). */
export function maskName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return `${parts[0].slice(0, 1)}.`;
  return `${parts[0]} ${parts[parts.length - 1].slice(0, 1)}.`;
}

function maskedBank(r: PartnerRecipient | undefined) {
  const acct = String(r?.accountIdentifier ?? '');
  return { institution: r?.institution ?? '', institutionName: r?.institutionName ?? r?.institution ?? '', last4: acct.slice(-4), accountName: maskName(String(r?.accountName ?? '')) };
}

export type ResendInfo = {
  canResend: boolean;
  reason?: string;
  cameBack?: string;
  available?: string;
  bank?: ReturnType<typeof maskedBank>;
  resentOrderId?: string;
};

/** What can be sent again for this refunded order and wallet. Shared by the app and the partner API. */
export async function resendInfoFor(orderId: string, wallet: string, env: Env): Promise<ResendInfo | { error: string; status: number }> {
  const check = await checkResend(orderId, wallet, env);
  if (!check.ok) return { canResend: false, reason: check.reason, ...(check.resentOrderId ? { resentOrderId: check.resentOrderId } : {}) };
  let balance: bigint;
  try {
    balance = await usdtBalanceAtomic(wallet, env);
  } catch {
    return { error: 'Could not check your wallet right now. Please try again.', status: 503 };
  }
  const available = balance < check.capAtomic ? balance : check.capAtomic;
  const reason = balance < 1_000n ? 'moved' : available < toAtomic6(PAYCREST_MIN_USDT.toFixed(2)) + ONE_TAP_FEE_RESERVE_ATOMIC ? 'too_small' : null;
  return {
    canResend: reason === null,
    ...(reason ? { reason } : {}),
    cameBack: fromAtomic6Str(check.capAtomic),
    available: fromAtomic6Str(available),
    bank: maskedBank(check.from.destination?.recipient ?? check.root.destination?.recipient),
    ...(check.latestId ? { resentOrderId: check.latestId } : {}),
  };
}

/** GET /orders/:id/resend?wallet=0x... - what the app shows before sending a refund to the bank again. */
async function handleResendInfo(orderId: string, request: Request, env: Env): Promise<Response> {
  const limited = await checkRateLimit(request, env, 'read', 'read');
  if (limited) return limited;
  const wallet = (new URL(request.url).searchParams.get('wallet') ?? '').toLowerCase();
  if (!/^[0-9a-f-]{36}$/i.test(orderId) || !/^0x[0-9a-f]{40}$/.test(wallet)) return err('Some details were missing or not right. Please try again.', 400);
  const info = await resendInfoFor(orderId, wallet, env);
  if ('error' in info) return err(info.error, info.status);
  return json(info);
}

const ResendSchema = z.object({
  wallet: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
  /** Leave out to pay the same bank as before */
  recipient: RecipientSchema.optional(),
  feePercent: z.number().min(0).max(5).optional(),
});

export type ResendMade =
  | { order: PaycrestOrderResponse; payAmountAtomic: bigint; capAtomic: bigint; bank: ReturnType<typeof maskedBank> }
  | { error: string; status: number; reason?: string; resentOrderId?: string; response?: Response };

/**
 * A new payout order for the dollars that came back, to the same bank unless a new one is given. Call it holding the
 * resend:<orderId> lock. Shared by the app (POST /orders/:id/resend) and the partner API (POST /v1/cashouts/:id/resend).
 */
export async function createResendOrder(
  env: Env,
  input: { orderId: string; wallet: string; recipient?: { institution: string; accountIdentifier: string; accountName: string }; feePercentShown?: number; feePercentOverride?: number }
): Promise<ResendMade> {
  const { orderId, wallet } = input;
  const check = await checkResend(orderId, wallet, env);
  if (!check.ok) return { error: check.error, status: check.status, reason: check.reason, ...(check.resentOrderId ? { resentOrderId: check.resentOrderId } : {}) };

  const old = check.from.destination?.recipient ?? check.root.destination?.recipient;
  const recipient =
    input.recipient ??
    (old?.institution && old.accountIdentifier && old.accountName ? { institution: old.institution, accountIdentifier: old.accountIdentifier, accountName: old.accountName } : null);
  if (!recipient) return { error: 'Please choose the bank to send to.', status: 400, reason: 'no_bank' };

  let balance: bigint;
  try {
    balance = await usdtBalanceAtomic(wallet, env);
  } catch {
    return { error: 'Could not check your wallet right now. Please try again.', status: 503, reason: 'unavailable' };
  }
  if (balance < 1_000n) return { error: 'These dollars are no longer in your wallet, so there is nothing to send.', status: 409, reason: 'moved' };
  const available = balance < check.capAtomic ? balance : check.capAtomic;

  const created = await createSizedOneTapOrder(env, {
    minUsdtAtomic: available,
    refundAddress: wallet,
    recipient,
    reference: generateRef('goodcash-again'),
    feePercentShown: input.feePercentShown,
    feePercentOverride: input.feePercentOverride,
  });
  if ('response' in created) {
    if (created.reason === 'amount_too_small') return { error: 'This is too small to send to a bank. It stays in your wallet as dollars.', status: 400, reason: 'too_small' };
    const detail = ((await created.response.clone().json().catch(() => ({}))) as { error?: string }).error;
    return { error: detail ?? 'This is not available right now. Please try again in a moment.', status: created.response.status, reason: 'unavailable', response: created.response };
  }
  await env.ORDER_STORE.put(`resend:${orderId}`, created.order.id, { expirationTtl: RESEND_TTL });
  await env.ORDER_STORE.put(`resendof:${created.order.id}`, orderId, { expirationTtl: RESEND_TTL });
  return { order: created.order, payAmountAtomic: created.payAmountAtomic, capAtomic: available, bank: maskedBank(recipient) };
}

/** POST /orders/:id/resend - a new payout order for the dollars that came back. The customer then pays it once. */
async function handleResend(orderId: string, request: Request, env: Env): Promise<Response> {
  const limited = await checkRateLimit(request, env, 'orders');
  if (limited) return limited;
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) return err('Invalid order ID format', 400);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return err('Invalid JSON body');
  }
  const parsed = ResendSchema.safeParse(body);
  if (!parsed.success) return invalidRequest(parsed.error.issues, 'orders-resend');
  const wallet = parsed.data.wallet.toLowerCase();
  const notVerified = await verifiedGate(env, wallet);
  if (notVerified) return notVerified;

  let claim: Claim;
  try {
    claim = await claimLock(env, `resend:${orderId}`, 30_000);
  } catch {
    return err('Could not start this right now. Please try again.', 503);
  }
  if (!claim.ok) return err('This is already being set up. Please wait a moment.', 409);
  try {
    const made = await createResendOrder(env, { orderId, wallet, recipient: parsed.data.recipient, feePercentShown: parsed.data.feePercent });
    if ('error' in made) return json({ error: made.error, ...(made.reason ? { reason: made.reason } : {}), ...(made.resentOrderId ? { resentOrderId: made.resentOrderId } : {}) }, made.status);
    return json({ ...toClientOrder(made.order), payAmountAtomic: made.payAmountAtomic.toString(), bank: made.bank, resendOf: orderId }, 201);
  } finally {
    await claim.release();
  }
}

/** POST /orders/v2 - create the payout order BEFORE a one-tap swap. */
async function handleCreateOneTapOrder(request: Request, env: Env): Promise<Response> {
  const limited = await checkRateLimit(request, env, 'orders');
  if (limited) return limited;

  const routerV2 = env.ROUTER_V2_ADDRESS && /^0x[0-9a-fA-F]{40}$/.test(env.ROUTER_V2_ADDRESS) ? env.ROUTER_V2_ADDRESS : null;
  if (!routerV2) return err('This is not available right now. Please try again later.', 503);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return err('Invalid JSON body');
  }
  const parsed = OneTapOrderSchema.safeParse(body);
  if (!parsed.success) return invalidRequest(parsed.error.issues, 'orders-v2');
  const input = parsed.data;
  const notVerified = await verifiedGate(env, input.refundAddress);
  if (notVerified) return notVerified;

  // Only people who really hold the G$ can ask for an order (keeps junk orders out)
  try {
    const word = `0x70a08231${'0'.repeat(24)}${input.refundAddress.slice(2).toLowerCase()}`;
    const raw = (await rpcCall(env, 'eth_call', [{ to: G_DOLLAR_TOKEN, data: word }, 'latest'])) as string;
    if (BigInt(raw) < toAtomic18(input.amountG)) return err("That's more G$ than your wallet holds.", 400);
  } catch (e) {
    console.error('[orders] one-tap balance check failed:', e);
    return err('Could not check your balance right now. Please try again.', 503);
  }

  const created = await createSizedOneTapOrder(env, {
    minUsdtAtomic: toAtomic6(input.minUsdt),
    refundAddress: input.refundAddress,
    recipient: input.recipient,
    reference: input.reference ?? generateRef(),
    feePercentShown: input.feePercent,
  });
  if ('response' in created) return created.response;
  const { order } = created;

  const client = toClientOrder(order);
  return json({ ...client, payAmountAtomic: toAtomic6(order.providerAccount.amountToTransfer).toString(), routerAddress: routerV2 }, 201);
}

/**
 * Check on chain that `txHash` is a successful one-tap cash out by `wallet` that paid order `orderId` exactly,
 * then remember the link. Shared by the app and the partner API.
 */
export async function linkOneTapSwap(
  orderId: string,
  txHash: string,
  wallet: string,
  env: Env
): Promise<{ ok: true } | { pending: true } | { error: string; status: number; reason: string }> {
  const routerV2 = env.ROUTER_V2_ADDRESS?.toLowerCase();
  if (!routerV2) return { error: 'This is not available right now. Please try again later.', status: 503, reason: 'unavailable' };
  const stateRaw = await env.ORDER_STORE.get(`order:${orderId}`);
  if (!stateRaw) return { error: 'We could not find that order.', status: 404, reason: 'not_found' };
  const state = JSON.parse(stateRaw) as { receiveAddress: string; amountToTransfer: string };

  let receipt: RpcReceipt | null;
  try {
    receipt = (await rpcCall(env, 'eth_getTransactionReceipt', [txHash])) as RpcReceipt | null;
  } catch (e) {
    console.error('[orders] one-tap link RPC failed:', e);
    return { error: 'Could not check the transaction right now. Please try again.', status: 503, reason: 'unavailable' };
  }
  if (!receipt) return { pending: true };
  if (receipt.status !== '0x1') return { error: 'That transaction did not succeed.', status: 400, reason: 'transaction_failed' };

  const log = receipt.logs?.find((l) => l.address?.toLowerCase() === routerV2 && l.topics?.[0]?.toLowerCase() === CASH_OUT_PAID_TOPIC);
  if (!log) return { error: 'That transaction is not a cash out.', status: 400, reason: 'not_a_cashout' };
  if (topicToAddress(log.topics[1]) !== wallet) return { error: 'That cash out belongs to a different wallet.', status: 403, reason: 'wrong_wallet' };
  if (topicToAddress(log.topics[2]) !== state.receiveAddress.toLowerCase()) return { error: 'That cash out was not paid to this order.', status: 400, reason: 'wrong_order' };
  const data = log.data.startsWith('0x') ? log.data.slice(2) : log.data;
  if (data.length < 192) return { error: 'That cash out looks malformed.', status: 400, reason: 'malformed' };
  const paid = BigInt(`0x${data.slice(128, 192)}`);
  if (paid !== toAtomic6(state.amountToTransfer)) return { error: 'That cash out does not match this order.', status: 400, reason: 'wrong_amount' };

  const key = txHash.toLowerCase();
  await env.ORDER_STORE.put(`swap:${key}`, orderId, { expirationTtl: 60 * 60 * 24 * 400 });
  const link = await env.ORDER_STORE.get(`rcv:${state.receiveAddress.toLowerCase()}`);
  try {
    const n = link ? (JSON.parse(link) as { n?: string }).n : undefined;
    if (n) await env.ORDER_STORE.put(`naira:${key}`, n, { expirationTtl: 60 * 60 * 24 * 400 });
  } catch {
    // optional
  }
  return { ok: true };
}

/** POST /orders/:id/swap - link a finished one-tap swap to its order, after checking the chain. */
async function handleLinkOneTapSwap(orderId: string, request: Request, env: Env): Promise<Response> {
  const limited = await checkRateLimit(request, env, 'orders');
  if (limited) return limited;
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) return err('Invalid order ID format', 400);
  const routerV2 = env.ROUTER_V2_ADDRESS?.toLowerCase();
  if (!routerV2) return err('This is not available right now. Please try again later.', 503);

  let body: { txHash?: unknown; wallet?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return err('Invalid JSON body');
  }
  const txHash = typeof body.txHash === 'string' ? body.txHash : '';
  const wallet = typeof body.wallet === 'string' ? body.wallet.toLowerCase() : '';
  if (!/^0x[0-9a-fA-F]{64}$/.test(txHash) || !/^0x[0-9a-f]{40}$/.test(wallet)) return err('Some details were missing or not right. Please try again.', 400);

  const linked = await linkOneTapSwap(orderId, txHash, wallet, env);
  if ('pending' in linked) return json({ pending: true }, 202);
  if ('error' in linked) return err(linked.error, linked.status);
  return new Response(null, { status: 204 });
}

// ---------------------------------------------------------------------------
// Add G$ (naira -> G$): live quote
//
// Path: the customer pays naira by bank transfer; the payout partner delivers dollars (USDT) on Base to
// the customer's own wallet; one cross-chain swap then turns those dollars into G$ on Celo, in the same wallet.
// This endpoint only READS prices. It creates no order and moves no money.
// ---------------------------------------------------------------------------

const BASE_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const CELO_G_DOLLAR = '0x62B8B11039FcfE5aB0C56E502b1C372A3d2a9c7A';
/** What a naira order can end up as in the customer's wallet on Celo: G$, or CELO (the coin that pays network fees). */
export type OnrampAsset = 'g' | 'celo';
const ONRAMP_ASSETS: Record<OnrampAsset, { address: string; label: string }> = {
  g: { address: CELO_G_DOLLAR, label: 'G$' },
  celo: { address: '0x0000000000000000000000000000000000000000', label: 'CELO' },
};
function parseAsset(v: unknown): OnrampAsset {
  return v === 'celo' ? 'celo' : 'g';
}
/** Assumed partner fee for a naira order, in dollars. UNVERIFIED: the real fee comes back when an order is created. */
const ONRAMP_FEE_RESERVE_USDT = 0.02;
const ONRAMP_MIN_USDT = 0.5;
/** The least naira an Add G$ order may be. Smaller orders have not gone through (the app has always asked for 1,000). */
const ONRAMP_MIN_NAIRA = 1000;
const ONRAMP_MAX_NAIRA = 2_000_000;
const QUOTE_WALLET_PLACEHOLDER = '0x000000000000000000000000000000000000dEaD'; // only used when no wallet is connected yet

interface LifiQuote {
  tool?: string;
  estimate?: {
    toAmount?: string;
    toAmountMin?: string;
    executionDuration?: number;
    feeCosts?: Array<{ amountUSD?: string }>;
    gasCosts?: Array<{ amountUSD?: string }>;
  };
}

interface RelayQuote {
  fees?: { relayer?: { amountUsd?: string }; gas?: { amountUsd?: string }; app?: { amountUsd?: string } };
  details?: { currencyOut?: { amount?: string; minimumAmount?: string } };
}

interface OnrampPaycrestOrder {
  id: string;
  status?: string;
  providerAccount?: { institution?: string; accountIdentifier?: string; accountName?: string; amountToTransfer?: string; currency?: string; validUntil?: string };
}

/** What the partner charges for dollars on Base (naira per dollar), or null when it cannot be read. */
async function fetchOnrampRate(naira: number, env: Env): Promise<number | null> {
  try {
    const base = env.PAYCREST_BASE_URL || 'https://api.paycrest.io';
    const guess = Math.max(ONRAMP_MIN_USDT, Math.round((naira / 1385) * 100) / 100);
    const res = await fetch(`${base}/v2/rates/base/USDC/${guess}/NGN?side=buy`, { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const body = (await res.json()) as { data?: { buy?: { rate?: string } } };
    const rate = Number(body?.data?.buy?.rate);
    return Number.isFinite(rate) && rate > 0 ? rate : null;
  } catch (e) {
    console.error('[onramp] partner rate failed:', e);
    return null;
  }
}

/** The dollars (6 decimals) one naira order is expected to deliver after the partner fee. The most its conversion may use. */
function onrampMaxUsdc(naira: number, rate: number): bigint {
  return BigInt(Math.max(0, Math.floor((naira / rate - ONRAMP_FEE_RESERVE_USDT) * 1e6)));
}

/**
 * The most this order's conversion may use. Stored when the order was made; an order made before that was recorded
 * is worked out again from its naira amount at today's rate. Null when it cannot be worked out.
 */
async function onrampOrderCap(orderId: string, env: Env): Promise<{ wallet: string; asset: OnrampAsset; maxUsdc: bigint } | null> {
  const raw = await env.ORDER_STORE.get(`onramp:${orderId}`);
  if (!raw) return null;
  let m: { wallet?: string; naira?: number; asset?: string; usdc?: string };
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof m.wallet !== 'string' || typeof m.naira !== 'number') return null;
  const asset = parseAsset(m.asset);
  if (typeof m.usdc === 'string' && /^\d{1,12}$/.test(m.usdc)) return { wallet: m.wallet, asset, maxUsdc: BigInt(m.usdc) };
  const rate = await fetchOnrampRate(m.naira, env);
  return rate === null ? null : { wallet: m.wallet, asset, maxUsdc: onrampMaxUsdc(m.naira, rate) };
}

async function handleOnrampQuote(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const naira = Number(url.searchParams.get('naira'));
  const wallet = url.searchParams.get('wallet') ?? '';
  const asset = parseAsset(url.searchParams.get('asset'));
  if (!Number.isFinite(naira) || naira <= 0) return err('Enter an amount in naira.', 400);
  if (naira > ONRAMP_MAX_NAIRA) return err(`The most you can add at once is ₦${ONRAMP_MAX_NAIRA.toLocaleString('en-US')}.`, 400);
  if (wallet && !/^0x[0-9a-fA-F]{40}$/.test(wallet)) return err('Invalid wallet address', 400);

  const label = ONRAMP_ASSETS[asset].label;
  const unavailable = () => err(`Adding ${label} is not available right now. Please try again later.`, 503);
  const paused = () => err(`Adding ${label} with naira is paused right now. Please try again later. Nothing has been taken.`, 503);

  // What the two partners can take right now (onrampWatch.ts, relayWatch.ts)
  const [onrampWatch, relayWatch] = await Promise.all([readOnrampWatch(env.ORDER_STORE), readRelayWatch(env.ORDER_STORE)]);
  const watch = relayWatch?.[asset] ?? null;
  const maxNaira = onrampMaxNaira(onrampWatch);
  /** The least naira the swap can take, at this naira rate (null when the swap has no floor) */
  const swapFloor = (r: number) => (watch?.minUsd != null ? Math.ceil(((watch.minUsd + ONRAMP_FEE_RESERVE_USDT) * r) / 100) * 100 : null);
  /** True when no amount fits both the naira partner's most and the swap's least */
  const nothingFits = (r: number) => maxNaira !== null && (maxNaira < ONRAMP_MIN_NAIRA || (swapFloor(r) ?? 0) > maxNaira);

  // 1. What the partner charges for dollars on Base (naira per dollar)
  const rate = await fetchOnrampRate(naira, env);
  if (rate === null) {
    // No naira provider for this amount: say what does work, instead of a vague message
    const r = onrampWatch?.rate ?? null;
    if (onrampWatch?.health === 'down' || r === null || nothingFits(r)) return onrampWatch ? paused() : unavailable();
    if (maxNaira !== null && naira > maxNaira) {
      return json({ error: `For now, the most you can add is ₦${maxNaira.toLocaleString('en-US')}. Bigger amounts can't be added at the moment.`, maxNaira }, 400);
    }
    return unavailable();
  }
  if (nothingFits(rate)) return paused();

  // 2. Dollars that actually reach the customer's wallet after the partner fee
  const usdtDelivered = naira / rate - ONRAMP_FEE_RESERVE_USDT;
  const minNaira = Math.max(ONRAMP_MIN_NAIRA, Math.ceil(((ONRAMP_MIN_USDT + ONRAMP_FEE_RESERVE_USDT) * rate) / 100) * 100);
  if (naira < minNaira || usdtDelivered < ONRAMP_MIN_USDT) {
    return json({ error: `The least you can add is ₦${minNaira.toLocaleString('en-US')}.`, minNaira }, 400);
  }
  const atomic = BigInt(Math.floor(usdtDelivered * 1e6));

  // 3. What one gasless swap turns those dollars into (G$ on Celo, same wallet)
  const from = wallet || QUOTE_WALLET_PLACEHOLDER;
  let relay: RelayQuote;
  try {
    const res = await fetch('https://api.relay.link/quote/v2', {
      method: 'POST',
      headers: relayHeaders(env),
      body: JSON.stringify({
        user: from,
        recipient: from,
        originChainId: 8453,
        originCurrency: BASE_USDC,
        destinationChainId: 42220,
        destinationCurrency: ONRAMP_ASSETS[asset].address,
        tradeType: 'EXACT_INPUT',
        amount: atomic.toString(),
        usePermit: true,
      }),
    });
    if (!res.ok) return unavailable();
    relay = (await res.json()) as RelayQuote;
  } catch (e) {
    console.error('[onramp] swap quote failed:', e);
    return unavailable();
  }
  const out = relay.details?.currencyOut;
  if (!out?.amount) return unavailable();
  const gOut = Number(BigInt(out.amount)) / 1e18;
  const minOut = relay.details?.currencyOut?.minimumAmount ? Number(BigInt(relay.details.currencyOut.minimumAmount)) / 1e18 : gOut * 0.99;
  // Relay keeps quoting even when it cannot deliver (relayWatch.ts): refuse before the customer pays any naira
  if (watch?.health === 'down') return paused();
  const tooSmall = watch?.minUsd != null && usdtDelivered < watch.minUsd;
  if (tooSmall || priceLooksWrong(gOut / usdtDelivered, watch?.refPerUsd ?? null)) {
    if (watch?.minUsd != null && usdtDelivered < watch.minUsd) {
      const least = Math.max(minNaira, Math.ceil(((watch.minUsd + ONRAMP_FEE_RESERVE_USDT) * rate) / 100) * 100);
      return json({ error: `For now, the least you can add is ₦${least.toLocaleString('en-US')}. Smaller amounts can't be turned into ${label} at the moment.`, minNaira: least }, 400);
    }
    console.error(`[onramp] ${label} price looks wrong: ${Math.round(gOut / usdtDelivered)} per dollar, normal ${Math.round(watch?.refPerUsd ?? 0)}`);
    return paused();
  }
  const feeUsd = Number(relay.fees?.relayer?.amountUsd ?? 0) + Number(relay.fees?.gas?.amountUsd ?? 0) + Number(relay.fees?.app?.amountUsd ?? 0);
  return json({
    naira,
    ngnPerUsd: rate,
    usdtDelivered,
    partnerFeeUsd: ONRAMP_FEE_RESERVE_USDT,
    swapFeeUsd: Math.round(feeUsd * 10_000) / 10_000,
    networkFeeUsd: 0,
    asset,
    // gOut / gOutMin keep their old names (they hold the amount of whichever asset was asked for)
    gOut,
    gOutMin: minOut,
    amountOut: gOut,
    amountOutMin: minOut,
    seconds: null,
    minNaira,
    // Quotes move; the app must ask again if it is older than this
    validForSeconds: 30,
  });
}

// ---------------------------------------------------------------------------
// Add G$: create the naira order, and follow it
//
// The customer's ID details (name, birth date, BVN or NIN) go straight to the payout partner, which the partner
// requires to take naira. We never write them to storage and never log them.
// ---------------------------------------------------------------------------

const OnrampOrderSchema = z.object({
  naira: z.number().int().min(1000).max(ONRAMP_MAX_NAIRA),
  wallet: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
  fullName: z.string().trim().min(3).max(100),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  idType: z.enum(['BVN', 'NIN']),
  idNumber: z.string().regex(/^\d{11}$/),
  asset: z.enum(['g', 'celo']).optional(),
  /** A friend's wallet from a shared link. Never refuses an order: anything that is not an address is ignored. */
  ref: z.string().max(64).optional(),
  /** What the app told the customer they would get. Only used to label their History; never affects the order. */
  expectedOut: z.number().positive().max(1_000_000_000_000).optional(),
  /** Dollars the app said would reach the wallet. Only used to label History. */
  expectedUsd: z.number().positive().max(1_000_000_000).optional(),
  refundAccount: z.object({
    institution: z.string().regex(/^[A-Za-z0-9]{4,16}$/),
    accountIdentifier: z.string().regex(/^\d{10}$/),
    accountName: z.string().trim().min(3).max(100),
  }),
});

export function isAdult(birthDate: string, now = Date.now()): boolean {
  const [y, m, d] = birthDate.split('-').map(Number);
  const born = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(born.getTime()) || born.getUTCMonth() !== m - 1 || y < 1900) return false;
  const t = new Date(now);
  let age = t.getUTCFullYear() - y;
  if (t.getUTCMonth() < m - 1 || (t.getUTCMonth() === m - 1 && t.getUTCDate() < d)) age -= 1;
  return age >= 18;
}

async function handleCreateOnrampOrder(request: Request, env: Env): Promise<Response> {
  const limited = await checkRateLimit(request, env, 'onramp', 'strict');
  if (limited) return limited;
  if (Number(request.headers.get('Content-Length') ?? '0') > 8_192) return err('Request too large', 413);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return err('Invalid JSON body');
  }
  const parsed = OnrampOrderSchema.safeParse(body);
  if (!parsed.success) return err('Please check your details and try again.');
  const input = parsed.data;
  if (!isAdult(input.birthDate)) return err('You must be 18 or older to use this.', 400);
  const notVerified = await verifiedGate(env, input.wallet);
  if (notVerified) return notVerified;

  // The most this order's conversion may ever use: what the order is expected to deliver (see /relay/quote)
  const asset = parseAsset(input.asset);
  const label = ONRAMP_ASSETS[asset].label;
  const orderRate = await fetchOnrampRate(input.naira, env);
  if (orderRate === null) {
    return (await readOnrampWatch(env.ORDER_STORE))?.health === 'down'
      ? err(`Adding ${label} with naira is paused right now. Please try again later. Nothing has been taken.`, 503)
      : err(`Adding ${label} is not available right now. Please try again later.`, 503);
  }
  const maxUsdc = onrampMaxUsdc(input.naira, orderRate);

  // No signature (depositAddress.ts): the dollars go to a one-time Relay address that can only deliver to this wallet
  // Never to the wallet itself: that would leave dollars the customer could only move with the old signature
  let deposit: { address: string; requestId: string };
  try {
    const d = await getDepositAddress(env, { wallet: input.wallet, asset, amountUsdc: maxUsdc });
    const watched = (await readRelayWatch(env.ORDER_STORE).catch(() => null))?.[asset] ?? null;
    const perUsd = Number(d.amountOut) / 1e18 / (Number(maxUsdc) / 1e6);
    if (watched && priceLooksWrong(perUsd, watched.refPerUsd)) throw new Error(`price looks wrong: ${Math.round(perUsd)} per dollar`);
    deposit = { address: d.address, requestId: d.requestId };
  } catch (e) {
    console.error('[onramp] no deposit address:', (e as Error)?.message);
    return err(`Adding ${label} is not available right now. Please try again later. Nothing has been taken.`, 503);
  }

  const reference = generateRef('goodcash-in');
  const paycrestBody = {
    amount: String(input.naira),
    amountIn: 'fiat',
    source: {
      type: 'fiat',
      currency: 'NGN',
      refundAccount: input.refundAccount,
      kyc: {
        entityType: 'person',
        personDetails: {
          fullName: input.fullName,
          birthDate: input.birthDate,
          idDocument: { type: input.idType === 'BVN' ? 'BVN' : 'nationalID', number: input.idNumber, issuerCountry: 'NG' },
        },
      },
    },
    destination: { type: 'crypto', currency: 'USDC', recipient: { address: deposit.address, network: 'base' } },
    reference,
  };

  let res: Response;
  try {
    res = await fetch(`${env.PAYCREST_BASE_URL}/v2/sender/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'API-Key': env.PAYCREST_API_KEY },
      body: JSON.stringify(paycrestBody),
    });
  } catch (e) {
    console.error('[onramp] partner unreachable:', e);
    return err('Adding G$ is not available right now. Please try again later.', 503);
  }
  if (!res.ok) {
    const text = (await res.text()).slice(0, 300);
    // The partner's message can quote back the customer's details, so log only the status and the field name
    console.error(`[onramp] partner error ${res.status}: ${(text.match(/"field":"([A-Za-z]+)"/) ?? [])[1] ?? 'unknown'}`);
    if (res.status === 400 && /name does not match/i.test(text)) {
      return err('The name on your details must match the name on the bank account you will pay from.', 400);
    }
    return err('We could not start this order. Please check your details and try again.', res.status >= 500 ? 502 : 400);
  }
  const order = unwrapPaycrestData<OnrampPaycrestOrder>(await res.json());
  const pa = order?.providerAccount;
  if (!order?.id || !pa?.accountIdentifier || !pa.amountToTransfer) {
    console.error('[onramp] unexpected partner response shape');
    return err('We could not start this order. Please try again.', 502);
  }
  const createdAt = Date.now();
  await env.ORDER_STORE.put(
    `onramp:${order.id}`,
    JSON.stringify({
      wallet: input.wallet.toLowerCase(),
      naira: input.naira,
      asset,
      createdAt,
      usdc: maxUsdc.toString(),
      deposit: deposit.address,
      depositRequest: deposit.requestId,
      ...(inviterFrom(input.ref) ? { ref: inviterFrom(input.ref) } : {}),
    }),
    { expirationTtl: 14 * 24 * 3600 }
  );
  // The scheduled job finishes no-signature orders (History, "arrived" email) even when the app is closed
  await env.ORDER_STORE.put(`onrampdirect:${order.id}`, '1', { expirationTtl: 4 * 24 * 3600 }).catch(() => undefined);
  // History is a convenience. The order already exists at the partner, so a storage hiccup here must never turn into
  // an error for the customer (they would think nothing was created and might pay twice).
  try {
    await saveOnrampHistory(env, input.wallet, order.id, {
      naira: input.naira,
      asset,
      at: Math.floor(createdAt / 1000),
      stage: 'waiting',
      ...(input.expectedOut ? { out: input.expectedOut } : {}),
      ...(input.expectedUsd ? { usd: input.expectedUsd } : {}),
    });
  } catch (e) {
    console.error('[onramp] could not save the History row:', (e as Error)?.message);
  }
  return json(
    {
      orderId: order.id,
      status: order.status ?? 'initiated',
      bank: { institution: pa.institution, accountIdentifier: pa.accountIdentifier, accountName: pa.accountName },
      amountToTransfer: pa.amountToTransfer,
      validUntil: pa.validUntil,
      maxUsdc: maxUsdc.toString(),
      // The G$ arrives by itself: the app shows no "Get my G$" step
      auto: true,
    },
    201
  );
}

// The swap service's key (if any) stays on the server
function relayHeaders(env: Env): Record<string, string> {
  return { 'Content-Type': 'application/json', Accept: 'application/json', ...(env.RELAY_API_KEY ? { 'x-api-key': env.RELAY_API_KEY } : {}) };
}

/**
 * Customer-facing stages for a naira order (Paycrest on-ramp lifecycle):
 * initiated -> pending (matched to a provider, STILL WAITING for the bank transfer) -> fulfilling (naira received)
 * -> validated -> settling -> settled (dollars delivered to the wallet).
 * A compliance hold is a webhook event, not a status: the order stays "pending", so it is passed in separately.
 */
export function onrampStage(status: string, held = false): 'waiting' | 'received' | 'done' | 'expired' | 'refund' | 'review' {
  switch (status) {
    case 'settled':
      return 'done';
    case 'fulfilling':
    case 'fulfilled':
    case 'validated':
    case 'settling':
      return 'received';
    case 'expired':
    case 'cancelled':
      return 'expired';
    case 'refunding':
    case 'refunded':
      return 'refund';
    case 'pending':
      return held ? 'review' : 'waiting';
    default:
      return 'waiting';
  }
}

// ---------------------------------------------------------------------------
// Naira-in History
//
// A naira order is stored by its partner id (used to follow it and to email the customer). History needs
// the same order to be found from the customer's wallet, so a small row per order is kept under a
// wallet-scoped key. It carries no personal details: just the naira paid, the asset bought and the stage.
// ---------------------------------------------------------------------------

const ONRAMP_HISTORY_TTL = 60 * 60 * 24 * 400; // 400 days, the same window as cash-out history
const ONRAMP_HISTORY_PREFIX = 'onramp-wallet:';
const ONRAMP_HISTORY_REFRESH_MS = 10 * 60 * 1000;

export type OnrampStage = 'waiting' | 'received' | 'done' | 'expired' | 'refund' | 'review';

interface OnrampHistoryEntry {
  naira: number;
  asset: OnrampAsset;
  at: number;
  stage?: OnrampStage;
  /** The G$ / CELO swap finished and landed in the wallet. */
  arrived?: boolean;
  /** What the app said the customer would get (label only). */
  out?: number;
  /** Dollars delivered to the wallet (label only, same as a cash out's USDT line). */
  usd?: number;
  /** Celo transaction for the swap into G$ / CELO, once it has landed. */
  txHash?: string;
  checkedAt?: number;
  /** `out`, `usd` and `txHash` are the real delivery (read from the transfer itself), not what the app quoted. */
  actual?: boolean;
  /** When we last tried to find the delivery (so the transfer service is asked rarely). */
  arrivalCheckedAt?: number;
}

export interface OnrampHistoryRow {
  orderId: string;
  naira: number;
  asset: OnrampAsset;
  at: number;
  stage: OnrampStage;
  arrived: boolean;
  out?: number;
  usd?: number;
  txHash?: string;
  /** `out`, `usd` and `txHash` are the real delivery */
  actual?: boolean;
}

function onrampHistoryKey(wallet: string, orderId: string): string {
  return `${ONRAMP_HISTORY_PREFIX}${wallet.toLowerCase()}:${orderId}`;
}

async function saveOnrampHistory(env: Env, wallet: string, orderId: string, entry: OnrampHistoryEntry): Promise<void> {
  await env.ORDER_STORE.put(onrampHistoryKey(wallet, orderId), JSON.stringify(entry), { expirationTtl: ONRAMP_HISTORY_TTL });
}

/** Keep a wallet's history row in step with its order. History must never break the order flow. */
async function updateOnrampHistory(env: Env, orderId: string, patch: Partial<OnrampHistoryEntry>): Promise<void> {
  try {
    const raw = await env.ORDER_STORE.get(`onramp:${orderId}`);
    if (!raw) return;
    const meta = JSON.parse(raw) as { wallet?: string };
    if (!meta.wallet) return;
    const key = onrampHistoryKey(meta.wallet, orderId);
    const stored = await env.ORDER_STORE.get(key);
    if (!stored) return;
    const entry = JSON.parse(stored) as OnrampHistoryEntry;
    // The app asks for an order's status every few seconds while the customer waits. Writing on every ask would burn
    // through storage writes, so only write when something actually changed.
    const changed = (Object.keys(patch) as Array<keyof OnrampHistoryEntry>).some((k) => patch[k] !== undefined && entry[k] !== patch[k]);
    if (!changed) return;
    await saveOnrampHistory(env, meta.wallet, orderId, { ...entry, ...patch, at: entry.at });
  } catch {
    // Convenience only.
  }
}

const BACKFILL_DONE_KEY = 'onramp-backfill:done';
const BACKFILL_CURSOR_KEY = 'onramp-backfill:cursor';
const BACKFILL_BATCH = 20;

/**
 * One-time catch-up for naira orders made BEFORE History knew about them. Those orders only exist under
 * `onramp:<id>` (kept 14 days: wallet, naira, asset, time), so this gives each one the wallet-scoped History row it
 * would have got. It runs on the worker's 10-minute schedule, a few at a time (storage calls per run are limited),
 * skips rows that already exist, and stops for good once it has seen every order. No personal details are involved.
 * The stage is left empty on purpose: History asks the payout partner for it the first time the wallet looks.
 */
export async function backfillOnrampHistory(env: Env): Promise<{ scanned: number; added: number; done: boolean }> {
  if (await env.ORDER_STORE.get(BACKFILL_DONE_KEY)) return { scanned: 0, added: 0, done: true };
  const cursor = (await env.ORDER_STORE.get(BACKFILL_CURSOR_KEY)) ?? undefined;
  const page = (await env.ORDER_STORE.list({ prefix: 'onramp:', limit: BACKFILL_BATCH, ...(cursor ? { cursor } : {}) })) as {
    keys: Array<{ name: string }>;
    list_complete?: boolean;
    cursor?: string;
  };
  let added = 0;
  for (const key of page.keys) {
    const orderId = key.name.slice('onramp:'.length);
    if (!/^[0-9a-f-]{36}$/i.test(orderId)) continue;
    try {
      const raw = await env.ORDER_STORE.get(key.name);
      if (!raw) continue;
      const meta = JSON.parse(raw) as { wallet?: unknown; naira?: unknown; asset?: unknown; createdAt?: unknown };
      if (typeof meta.wallet !== 'string' || !/^0x[0-9a-f]{40}$/i.test(meta.wallet)) continue;
      const naira = Number(meta.naira);
      const createdAt = Number(meta.createdAt);
      if (!Number.isFinite(naira) || naira <= 0 || !Number.isFinite(createdAt) || createdAt <= 0) continue;
      if (await env.ORDER_STORE.get(onrampHistoryKey(meta.wallet, orderId))) continue;
      await saveOnrampHistory(env, meta.wallet, orderId, { naira, asset: parseAsset(meta.asset), at: Math.floor(createdAt / 1000) });
      added += 1;
    } catch {
      // one unreadable order must not stop the rest
    }
  }
  const done = page.list_complete !== false;
  if (done) await env.ORDER_STORE.put(BACKFILL_DONE_KEY, String(Date.now()), { expirationTtl: ONRAMP_HISTORY_TTL });
  else if (page.cursor) await env.ORDER_STORE.put(BACKFILL_CURSOR_KEY, page.cursor, { expirationTtl: 60 * 60 * 24 });
  return { scanned: page.keys.length, added, done };
}

/** One finished delivery of G$ or CELO into a wallet, as far as History needs it. */
export interface OnrampDelivery {
  txHash: string;
  /** Amount received, in G$ or CELO */
  out: number;
  /** Unix seconds */
  at: number;
  asset: OnrampAsset;
}

/**
 * The cross-chain service's relayer. A delivery into the customer's wallet is a transaction SENT by this address, so
 * a UBI claim, a normal swap or a plain transfer (all started by the customer or someone else) is never mistaken
 * for a purchase. If this ever changes, orders simply stay "On its way" until it is updated; nothing is mislabelled.
 */
const DELIVERY_SENDER = '0xf70da97812cb96acdf810712aa562db8dfa3dbef';
const CELO_TOKEN = '0x471ece3750da237f93b8e339c536989b8978a438';
/** The explorer and the chain are asked about a wallet at most this often. */
const ARRIVAL_CHECK_MS = 15 * 60 * 1000;
/** A delivery fulfils an order only if it lands within this long after the order began (naira is paid within the
 * hour and delivery takes minutes). Without a limit, one delivery missing from the list shifts every later order onto
 * the next one (seen 22 Dec 2026). An order delivered later than this keeps the expected amount, which is safe. */
const DELIVERY_WINDOW_SEC = 12 * 3600;

/**
 * Which of a wallet's naira orders did each delivery fulfil?
 * Orders that already know their transaction are matched exactly. The rest go oldest first, and each delivery is used
 * once: the first unused delivery made after the order began, of the same asset.
 * An order whose real delivery was already read (`actual`) only ever takes its own transaction: otherwise an older
 * finished order, whose own delivery is too old to be in the list, would take a newer order's delivery (seen 21 Dec
 * 2026: six no-signature top-ups kept the expected amount because older orders took their deliveries).
 */
export function matchOnrampDeliveries(
  orders: Array<{ orderId: string; asset: OnrampAsset; at: number; txHash?: string; actual?: boolean }>,
  deliveries: OnrampDelivery[]
): Map<string, OnrampDelivery> {
  const pool = [...deliveries].sort((a, b) => a.at - b.at).map((d) => ({ d, used: false }));
  const found = new Map<string, OnrampDelivery>();
  for (const o of orders) {
    const known = o.txHash?.toLowerCase();
    const c = known ? pool.find((x) => !x.used && x.d.txHash.toLowerCase() === known) : undefined;
    if (c) {
      c.used = true;
      found.set(o.orderId, c.d);
    }
  }
  for (const o of [...orders].sort((a, b) => a.at - b.at)) {
    if (found.has(o.orderId) || o.actual) continue;
    const c = pool.find((x) => !x.used && x.d.at >= o.at - 60 && x.d.at <= o.at + DELIVERY_WINDOW_SEC && x.d.asset === o.asset);
    if (c) {
      c.used = true;
      found.set(o.orderId, c.d);
    }
  }
  return found;
}

/**
 * G$ / CELO that reached this wallet since `sinceSec`, from the explorer's transfer list, keeping only the ones
 * delivered by the cross-chain relayer (checked on the chain). Null when the explorer could not be reached.
 */
async function fetchDeliveries(wallet: string, sinceSec: number, env: Env, assets?: ReadonlySet<OnrampAsset>): Promise<OnrampDelivery[] | null> {
  let items: Array<Record<string, any>>;
  try {
    const res = await fetch(explorerUrl(env, `/api/v2/addresses/${wallet.toLowerCase()}/token-transfers?type=ERC-20&filter=to`), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const d = (await res.json()) as { items?: Array<Record<string, any>> };
    items = Array.isArray(d.items) ? d.items : [];
  } catch {
    return null;
  }
  const candidates: OnrampDelivery[] = [];
  for (const it of items) {
    const token = String(it?.token?.address ?? it?.token?.address_hash ?? '').toLowerCase();
    const asset: OnrampAsset | null = token === G_DOLLAR_TOKEN ? 'g' : token === CELO_TOKEN ? 'celo' : null;
    const txHash = String(it?.transaction_hash ?? '');
    const at = Date.parse(String(it?.timestamp ?? '')) / 1000;
    const decimals = Number(it?.total?.decimals ?? 18);
    const out = Number(BigInt(String(it?.total?.value ?? '0'))) / 10 ** decimals;
    if (!asset || (assets && !assets.has(asset)) || !/^0x[0-9a-fA-F]{64}$/.test(txHash) || !Number.isFinite(at) || at < sinceSec - 60 || !(out > 0)) continue;
    candidates.push({ txHash: txHash.toLowerCase(), out, at, asset });
    // Newest first, and only the assets still waiting (a wallet that also receives G$ often must not push its CELO
    // deliveries out). Each candidate costs one chain call, so the list stays short.
    if (candidates.length >= 12) break;
  }
  // Checked one at a time (a burst trips the public node's limit). If any check cannot be made, the whole answer waits
  // for the next try: a delivery silently missing from the list would let a later order take the wrong one.
  const verified: OnrampDelivery[] = [];
  for (const c of candidates) {
    let tx: { from?: string } | null;
    try {
      tx = (await rpcCall(env, 'eth_getTransactionByHash', [c.txHash])) as { from?: string } | null;
    } catch {
      return null;
    }
    if (!tx) return null;
    if (tx.from?.toLowerCase() === DELIVERY_SENDER) verified.push(c);
  }
  return verified;
}

/** This wallet's naira-in orders, newest first, refreshed from the partner at most a few at a time. */
async function listWalletOnramps(wallet: string, env: Env): Promise<OnrampHistoryRow[]> {
  const prefix = `${ONRAMP_HISTORY_PREFIX}${wallet.toLowerCase()}:`;
  let listed: { keys: Array<{ name: string }> };
  try {
    listed = await env.ORDER_STORE.list({ prefix, limit: 100 });
  } catch {
    return [];
  }

  const entries: Array<{ orderId: string; entry: OnrampHistoryEntry }> = [];
  for (const key of listed.keys) {
    const raw = await env.ORDER_STORE.get(key.name);
    if (!raw) continue;
    try {
      entries.push({ orderId: key.name.slice(prefix.length), entry: JSON.parse(raw) as OnrampHistoryEntry });
    } catch {
      // skip a row we cannot read
    }
  }

  // Ask the payout partner about open orders: a few at a time, all together, never longer than 4 seconds, so one
  // slow answer cannot hold the whole History page back.
  const open = entries
    .filter(({ entry }) => {
      const stage = entry.stage;
      return (
        entry.arrived !== true &&
        stage !== 'done' &&
        stage !== 'expired' &&
        stage !== 'refund' &&
        (!entry.checkedAt || Date.now() - entry.checkedAt > ONRAMP_HISTORY_REFRESH_MS)
      );
    })
    .slice(0, 6);
  await Promise.all(
    open.map(async (item) => {
      try {
        const res = await fetch(`${env.PAYCREST_BASE_URL}/v2/sender/orders/${item.orderId}`, {
          headers: { 'API-Key': env.PAYCREST_API_KEY },
          signal: AbortSignal.timeout(4000),
        });
        if (!res.ok) return;
        const o = unwrapPaycrestData<OnrampPaycrestOrder>(await res.json());
        const held = (await env.ORDER_STORE.get(`onramphold:${item.orderId}`)) !== null;
        item.entry = { ...item.entry, stage: onrampStage(String(o?.status ?? 'initiated'), held), checkedAt: Date.now() };
        await saveOnrampHistory(env, wallet, item.orderId, item.entry);
      } catch {
        // Keep the last known stage.
      }
    })
  );

  // Orders the payout partner has settled (or that the app marked as arrived) whose real delivery we have not read yet:
  // find the G$ / CELO that reached the wallet. This gives older orders their real amount, their receipt and their Paid
  // status, which only the customer's own phone used to know. Asked rarely (see above) and never blocks History.
  const stamp = Date.now();
  const waiting = entries.filter(({ entry }) => entry.actual !== true && (entry.arrived === true || entry.stage === 'done') && (!entry.arrivalCheckedAt || stamp - entry.arrivalCheckedAt > ARRIVAL_CHECK_MS));
  if (waiting.length > 0) {
    const since = Math.min(...waiting.map(({ entry }) => entry.at));
    const deliveries = await fetchDeliveries(wallet, since, env, new Set(waiting.map(({ entry }) => entry.asset ?? 'g')));
    const found = deliveries
      ? matchOnrampDeliveries(
          entries
            .filter(({ entry }) => entry.arrived === true || entry.stage === 'done' || entry.actual === true)
            .map(({ orderId, entry }) => ({ orderId, asset: entry.asset ?? 'g', at: entry.at, txHash: entry.txHash, actual: entry.actual === true })),
          deliveries
        )
      : new Map<string, OnrampDelivery>();
    for (const item of waiting) {
      const hit = found.get(item.orderId);
      // Not found, or the explorer did not answer: try again later, not on every visit
      item.entry = hit
        ? { ...item.entry, arrived: true, stage: 'done', actual: true, txHash: hit.txHash, out: hit.out, arrivalCheckedAt: stamp }
        : { ...item.entry, arrivalCheckedAt: stamp };
      try {
        await saveOnrampHistory(env, wallet, item.orderId, item.entry);
      } catch {
        // History is a convenience
      }
    }
  }

  const rows: OnrampHistoryRow[] = entries.map(({ orderId, entry }) => {
    const arrived = entry.arrived === true;
    return {
      orderId,
      naira: entry.naira,
      asset: entry.asset ?? 'g',
      at: entry.at,
      stage: arrived ? 'done' : entry.stage ?? 'waiting',
      arrived,
      ...(entry.out ? { out: entry.out } : {}),
      ...(entry.usd ? { usd: entry.usd } : {}),
      ...(entry.txHash ? { txHash: entry.txHash } : {}),
      ...(entry.actual ? { actual: true } : {}),
    };
  });

  return rows.sort((a, b) => b.at - a.at).slice(0, 25);
}

// ---------------------------------------------------------------------------
// Add G$ emails: "your money is ready" (naira arrived, tap to get G$) and "your G$ is in your wallet".
// Kept apart from the cash-out email on purpose (different keys, different words).
// ---------------------------------------------------------------------------

function onrampEmailHtml(kind: 'ready' | 'arrived', orderId: string, naira: string | null, asset: OnrampAsset = 'g'): string {
  const ref = orderId.slice(0, 8);
  const what = ONRAMP_ASSETS[asset].label;
  const headline = kind === 'ready' ? 'Your money is ready' : `${what} added`;
  const big = kind === 'ready' ? 'One last tap' : `Your ${what} is in your wallet`;
  const small =
    kind === 'ready'
      ? `${naira ? `Your ${naira} has arrived. ` : 'Your naira has arrived. '}Open GoodCash and tap <b>Get my ${what}</b> to finish. It costs you no fee.`
      : asset === 'celo'
      ? 'It is in your wallet now. It pays the small network fee when you cash out.'
      : 'It is in your wallet now. You can cash out any time.';
  const button = kind === 'ready' ? `Get my ${what}` : 'Open GoodCash';
  return `<!doctype html><html><body style="margin:0;padding:0;background:#f5f4fd;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f4fd;padding:28px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;">
<tr><td style="padding:0 4px 14px;font-family:Manrope,Arial,Helvetica,sans-serif;font-size:24px;font-weight:800;color:#1c1434;letter-spacing:-0.3px;">GoodCash</td></tr>
<tr><td style="background:#ffffff;border:0;border-radius:22px;padding:28px 24px;text-align:center;font-family:Manrope,Arial,Helvetica,sans-serif;color:#1c1434;">
<div style="display:inline-block;width:54px;height:54px;line-height:54px;border-radius:50%;background:#d9f9e8;color:#0b6b3f;font-size:28px;font-weight:800;">&#10003;</div>
<div style="font-size:14px;font-weight:600;color:#5c5670;margin-top:14px;">${headline}</div>
<div style="font-size:30px;font-weight:700;line-height:1.15;margin:8px 0 10px;">${big}</div>
<div style="font-size:15px;line-height:1.5;margin:0 0 22px;color:#5c5670;">${small}</div>
<a href="https://goodcash.xyz" style="display:inline-block;background:#7145d2;color:#ffffff;text-decoration:none;font-weight:700;font-size:16px;padding:14px 28px;border:0;border-radius:999px;">${button}</a>
</td></tr>
<tr><td style="padding:16px 8px 0;font-family:Manrope,Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6;color:#5c5670;text-align:center;">
Reference: ${ref}<br>Questions? Open GoodCash and choose Contact support.
</td></tr>
</table></td></tr></table></body></html>`;
}

/** Which asset a naira order was for (older orders had no choice: G$). */
async function onrampAssetOf(orderId: string, env: Env): Promise<OnrampAsset> {
  try {
    const raw = await env.ORDER_STORE.get(`onramp:${orderId}`);
    return raw ? parseAsset((JSON.parse(raw) as { asset?: unknown }).asset) : 'g';
  } catch {
    return 'g';
  }
}

interface OnrampNotify {
  email: string;
  naira: string | null;
  readySent?: boolean;
}

async function sendOnrampEmail(kind: 'ready' | 'arrived', orderId: string, to: OnrampNotify, env: Env): Promise<void> {
  if (!env.RESEND_API_KEY) return;
  const asset = await onrampAssetOf(orderId, env);
  const what = ONRAMP_ASSETS[asset].label;
  const subject = kind === 'ready' ? `Your money is ready. Tap to get your ${what}` : `Your ${what} is in your wallet`;
  const text =
    kind === 'ready'
      ? `${to.naira ? `Your ${to.naira} has arrived. ` : 'Your naira has arrived. '}Open GoodCash (https://goodcash.xyz) and tap "Get my ${what}" to finish. It costs you no fee.\n\nReference: ${orderId.slice(0, 8)}`
      : `Your ${what} is in your wallet now. ${asset === 'celo' ? 'It pays the small network fee when you cash out.' : 'You can cash out any time.'}\n\nReference: ${orderId.slice(0, 8)}`;
  try {
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.RESEND_FROM || 'GoodCash <onboarding@resend.dev>', to: [to.email], subject, html: onrampEmailHtml(kind, orderId, to.naira, asset), text }),
    });
  } catch (e) {
    console.error('[onramp-notify] email failed:', e);
  }
}

/** Sends "your money is ready" once, the first time the naira order is seen as delivered. */
async function maybeSendOnrampReady(orderId: string, env: Env): Promise<void> {
  if ((await directOnrampMeta(orderId, env)) !== null) return; // nothing to tap: only the "arrived" email is sent
  const raw = await env.ORDER_STORE.get(`onrampnotify:${orderId}`);
  if (!raw) return;
  const n = JSON.parse(raw) as OnrampNotify;
  if (n.readySent) return;
  // Mark first, so two quick checks can never send two emails
  await env.ORDER_STORE.put(`onrampnotify:${orderId}`, JSON.stringify({ ...n, readySent: true }), { expirationTtl: 3 * 24 * 3600 });
  await sendOnrampEmail('ready', orderId, n, env);
}

async function handleOnrampNotify(orderId: string, request: Request, env: Env): Promise<Response> {
  const limited = await checkRateLimit(request, env, 'onramp-notify', 'strict');
  if (limited) return limited;
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) return err('Invalid order', 400);
  if (!(await env.ORDER_STORE.get(`onramp:${orderId}`))) return err('Order not found', 404);
  let body: { email?: unknown; naira?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return err('Invalid JSON body');
  }
  const email = typeof body.email === 'string' ? body.email.trim() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 200) return err('Enter a valid email address.', 400);
  const naira = typeof body.naira === 'string' && /^₦[\d,]{1,12}$/.test(body.naira) ? body.naira : null;
  // First address wins, once per order (see handleNotify)
  const onceKey = `onrampnotifyset:${orderId}`;
  if (await env.ORDER_STORE.get(onceKey)) return new Response(null, { status: 204 });
  await env.ORDER_STORE.put(onceKey, '1', { expirationTtl: 30 * 24 * 3600 });
  await env.ORDER_STORE.put(`onrampnotify:${orderId}`, JSON.stringify({ email, naira } satisfies OnrampNotify), { expirationTtl: 3 * 24 * 3600 });
  // If the naira already arrived, say so now
  try {
    const res = await fetch(`${env.PAYCREST_BASE_URL}/v2/sender/orders/${orderId}`, { headers: { 'API-Key': env.PAYCREST_API_KEY } });
    if (res.ok) {
      const o = unwrapPaycrestData<OnrampPaycrestOrder>(await res.json());
      if (onrampStage(String(o?.status ?? '')) === 'done') await maybeSendOnrampReady(orderId, env);
    }
  } catch {
    // the next status check will send it
  }
  return new Response(null, { status: 204 });
}

/** Sends "your G$ is in your wallet" once, if the customer left an email. */
async function sendOnrampArrivedOnce(orderId: string, env: Env): Promise<void> {
  const raw = await env.ORDER_STORE.get(`onrampnotify:${orderId}`);
  if (!raw) return;
  const n = JSON.parse(raw) as OnrampNotify;
  await env.ORDER_STORE.delete(`onrampnotify:${orderId}`); // forget first: one email only
  await sendOnrampEmail('arrived', orderId, n, env);
}

/** A no-signature order's wallet and one-time deposit address (depositAddress.ts); null for any other order. */
async function directOnrampMeta(orderId: string, env: Env): Promise<{ wallet: string; deposit: string } | null> {
  try {
    const m = JSON.parse((await env.ORDER_STORE.get(`onramp:${orderId}`)) ?? 'null') as { wallet?: string; deposit?: string } | null;
    return m && typeof m.wallet === 'string' && typeof m.deposit === 'string' ? { wallet: m.wallet, deposit: m.deposit } : null;
  } catch {
    return null;
  }
}

/**
 * Where Relay is with a no-signature order. When it has delivered, History is marked and the "arrived" email goes
 * out once; when it sent the dollars back, History says so and the team is told in the logs.
 */
async function followDirectOnramp(orderId: string, meta: { wallet: string; deposit: string }, env: Env): Promise<DepositState> {
  const st = await readDepositState(env, meta.deposit);
  if (st.state === 'done') {
    const row = await env.ORDER_STORE.get(onrampHistoryKey(meta.wallet, orderId));
    const already = row ? (JSON.parse(row) as OnrampHistoryEntry).arrived === true : false;
    if (!already) {
      await updateOnrampHistory(env, orderId, { arrived: true, stage: 'done', ...(st.txHash ? { txHash: st.txHash } : {}) });
      await sendOnrampArrivedOnce(orderId, env);
    }
    await env.ORDER_STORE.delete(`onrampdirect:${orderId}`).catch(() => undefined);
  } else if (st.state === 'refund') {
    if (await env.ORDER_STORE.get(`onrampdirect:${orderId}`)) {
      console.error(`[onramp] Relay sent order ${orderId} back to the customer's wallet on Base`);
      await updateOnrampHistory(env, orderId, { stage: 'refund' });
      await env.ORDER_STORE.delete(`onrampdirect:${orderId}`).catch(() => undefined);
    }
  }
  return st;
}

/** Scheduled: finishes no-signature orders whose dollars have reached Relay, so the email goes out with the app closed. */
async function finishDirectOnramps(env: Env): Promise<{ checked: number; done: number }> {
  const list = await env.ORDER_STORE.list({ prefix: 'onrampdirect:', limit: 50 });
  let done = 0;
  for (const k of list.keys) {
    const orderId = k.name.slice('onrampdirect:'.length);
    const meta = await directOnrampMeta(orderId, env);
    if (!meta) {
      await env.ORDER_STORE.delete(k.name).catch(() => undefined);
      continue;
    }
    try {
      const st = await followDirectOnramp(orderId, meta, env);
      if (st.state === 'done') done += 1;
    } catch (e) {
      console.error('[onramp-direct] status failed:', (e as Error)?.message);
    }
  }
  return { checked: list.keys.length, done };
}

/**
 * The app says the G$ arrived. Nothing the caller sends is trusted (security audit 22 Dec 2026: any successful Relay
 * request id used to mark any order delivered and hide a refund). The server follows the order's own one-time deposit
 * address with Relay; only that marks it done and sends the email.
 */
async function handleOnrampArrived(orderId: string, request: Request, env: Env): Promise<Response> {
  const limited = await checkRateLimit(request, env, 'onramp-notify', 'strict');
  if (limited) return limited;
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) return err('Invalid order', 400);
  const direct = await directOnrampMeta(orderId, env);
  if (!direct) return new Response(null, { status: 204 });
  try {
    const st = await followDirectOnramp(orderId, direct, env);
    return st.state === 'done' ? new Response(null, { status: 204 }) : err('Not finished yet', 409);
  } catch {
    return err('Could not check this right now.', 503);
  }
}

async function handleGetOnrampOrder(orderId: string, env: Env): Promise<Response> {
  if (!/^[0-9a-f-]{36}$/.test(orderId)) return err('Invalid order ID format', 400);
  const known = await env.ORDER_STORE.get(`onramp:${orderId}`);
  if (!known) return err('Order not found', 404);
  try {
    const res = await fetch(`${env.PAYCREST_BASE_URL}/v2/sender/orders/${orderId}`, { headers: { 'API-Key': env.PAYCREST_API_KEY } });
    if (!res.ok) return err('Could not check this order right now.', 502);
    const o = unwrapPaycrestData<OnrampPaycrestOrder>(await res.json());
    const status = String(o?.status ?? 'initiated');
    const held = (await env.ORDER_STORE.get(`onramphold:${orderId}`)) !== null;
    const stage = onrampStage(status, held);
    await updateOnrampHistory(env, orderId, { stage });
    let arrived = false;
    let txHash: string | undefined;
    try {
      const meta = JSON.parse(known) as { wallet?: string };
      if (meta.wallet) {
        const row = await env.ORDER_STORE.get(onrampHistoryKey(meta.wallet, orderId));
        if (row) {
          const entry = JSON.parse(row) as OnrampHistoryEntry;
          arrived = entry.arrived === true;
          txHash = entry.txHash;
        }
      }
    } catch {
      // History is optional; the order itself is still followed.
    }
    if (stage === 'done') {
      await countTopUpSafely(env.ORDER_STORE, orderId, env.STATS_EXCLUDE_WALLETS);
      await maybeSendOnrampReady(orderId, env);
    }
    // No-signature order: once the dollars are sent, follow Relay turning them into G$
    const direct = await directOnrampMeta(orderId, env);
    let convert: DepositState['state'] | undefined;
    if (direct) {
      convert = arrived ? 'done' : 'waiting';
      if (stage === 'done' && !arrived) {
        try {
          const st = await followDirectOnramp(orderId, direct, env);
          convert = st.state;
          if (st.state === 'done') {
            arrived = true;
            txHash = st.txHash ?? txHash;
          }
        } catch {
          convert = 'working'; // Relay could not be read this time; the next check tries again
        }
      }
    }
    const cap = await onrampOrderCap(orderId, env).catch(() => null);
    return json({
      orderId,
      status,
      stage,
      arrived,
      ...(txHash ? { txHash } : {}),
      ...(cap ? { maxUsdc: cap.maxUsdc.toString() } : {}),
      ...(direct ? { auto: true, convert } : {}),
    });
  } catch {
    return err('Could not check this order right now.', 502);
  }
}

// ---------------------------------------------------------------------------
// Slow-payout alert for the team
//
// A paid order should reach "settled" within minutes. If one sits in a paid-but-not-finished status for too
// long, tell the team once, with the order reference only (never bank details), so nobody has to wait for a
// customer to complain. Runs on a schedule (Cloudflare cron, free on the free plan).
// ---------------------------------------------------------------------------

/** Statuses meaning the partner already has the customer's deposit but has not finished. */
// Paid but not yet paid out to the bank ("fulfilled" and later mean the bank already has it)
const IN_FLIGHT_STATUSES = new Set(['deposited', 'pending', 'fulfilling']);
const SLOW_PAYOUT_MINUTES = 25;

export async function alertSlowPayouts(env: Env, now = Date.now()): Promise<{ checked: number; alerted: number }> {
  let checked = 0;
  let alerted = 0;
  if (!(await shouldList(env, 'orders', now))) return { checked, alerted };
  const startedAt = Date.now();
  const list = (await env.ORDER_STORE.list({ prefix: 'order:', limit: 100 })) as { keys: Array<{ name: string }>; list_complete?: boolean };
  let anyOpen = false;
  for (const key of list.keys) {
    const id = key.name.slice('order:'.length);
    const raw = await env.ORDER_STORE.get(key.name);
    if (!raw) continue;
    let state: { status?: string; createdAt?: number };
    try {
      state = JSON.parse(raw);
    } catch {
      continue;
    }
    if (!state.status || !FINAL_STATUSES.has(state.status)) anyOpen = true;
    if (!state.createdAt || now - state.createdAt < SLOW_PAYOUT_MINUTES * 60_000) continue;
    if (state.status && FINAL_STATUSES.has(state.status)) continue;
    checked++;
    if (await env.ORDER_STORE.get(`alerted:${id}`)) continue;

    // Ask the partner for the live status (the saved copy can be out of date)
    const live = await lookupOrderStatus(id, env);
    if (!live || !IN_FLIGHT_STATUSES.has(live)) continue; // never paid, or already finished

    await env.ORDER_STORE.put(`alerted:${id}`, String(now), { expirationTtl: 60 * 60 * 24 * 3 });
    alerted++;
    const minutes = Math.round((now - state.createdAt) / 60_000);
    console.error(`[slow-payout] order ${id} has been "${live}" for about ${minutes} minutes`);
    if (env.RESEND_API_KEY && env.SUPPORT_INBOX) {
      try {
        await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            from: env.RESEND_FROM || 'GoodCash Alerts <onboarding@resend.dev>',
            to: [env.SUPPORT_INBOX],
            subject: `[GoodCash] Slow payout: ${id.slice(0, 8)} is "${live}" after ${minutes} min`,
            text: [
              `A payout is taking longer than expected.`,
              ``,
              `Order: ${id}`,
              `Status: ${live}`,
              `Age: about ${minutes} minutes`,
              ``,
              `The customer's deposit was received by the payout partner, but the payout has not finished.`,
              `Check it in the partner dashboard (https://app.paycrest.io) and contact the partner if it is stuck.`,
              `(No bank details are included in this alert.)`,
            ].join('\n'),
          }),
        });
      } catch (e) {
        console.error('[slow-payout] alert email failed:', e);
      }
    }
  }
  if (!anyOpen && list.list_complete !== false) await clearWorkIfIdle(env, 'orders', startedAt);
  return { checked, alerted };
}

// ---------------------------------------------------------------------------
// Main fetch handler
// ---------------------------------------------------------------------------

async function handleRequest(request: Request, env: Env, waitUntil?: (p: Promise<unknown>) => void): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;
  const m = request.method;

  // CORS pre-flight
  if (m === 'OPTIONS') {
    return new Response(null, { status: 204 });
  }

  // Telegram bot updates (checked with a secret header; before the rate limits, Telegram sends from few addresses)
  if (m === 'POST' && pathname === TELEGRAM_WEBHOOK_PATH) return handleTelegramWebhook(request, env, { readMoneyPeople: () => readMoneyPeople(env), readRate: () => fetchNgnRate(env), invites: (arg) => invitesReply(env as unknown as InviteEnv, livePayer(env as ReferralEnv), arg), stopMail: (arg) => stopEmailCommand(env as unknown as StepEmailEnv, arg) });

  // "Stop these emails" in a reminder email (stepEmail.ts). Opened from a mail app, so it answers with a page
  if (pathname === '/email/stop' && (m === 'GET' || m === 'POST')) {
    const limited = await checkRateLimit(request, env, 'email-stop', 'normal');
    return limited ?? handleStopEmail(env as unknown as StepEmailEnv, m, url.searchParams.get('p'));
  }

  // Read-only endpoints share a looser limit (many people sit behind one phone-network address)
  if (m === 'GET' && (pathname === '/rates' || pathname === '/onramp/quote' || /^\/(institutions|orders|swaps\/0x)/i.test(pathname) || pathname === '/stats' || pathname === '/referral/me' || pathname === '/invite/me' || pathname === '/referral/stats' || pathname === '/vote/tank/status' || pathname === '/verified' || pathname === '/campaigns' || pathname === '/bonus/me' || pathname === '/first-bonus' || pathname === '/profile')) {
    const limited = await checkRateLimit(request, env, 'read', 'read');
    if (limited) return limited;
  }

  // Requests that carry free text can't be huge
  if (m === 'POST' && (['/support', '/diag', '/notify', '/vote/register', '/vote/tank', '/cashout/fee', '/send/fee', '/first-bonus', '/first-bonus/step', '/profile', '/invite/step', '/invite/founder'].includes(pathname) || /^\/onramp\/orders\/[^/]+\/(notify|arrived)$/i.test(pathname))) {
    if (Number(request.headers.get('Content-Length') ?? '0') > 16_384) return err('Request too large', 413);
  }

  // Who has this @name, or this wallet's profile (board "Send to @name", 21 Dec 2026). Read-only, never makes a profile.
  // Exact names only, and its own limit, so nobody can list our users by guessing names quickly.
  if (pathname === '/profile/find' && m === 'GET') {
    const limited = await checkRateLimit(request, env, 'profile-find', 'normal');
    if (limited) return limited;
    const name = url.searchParams.get('name');
    const wallet = url.searchParams.get('wallet');
    if (wallet !== null && !isWallet(wallet)) return err('Unknown wallet', 400);
    if (name === null && wallet === null) return err('Missing name', 400);
    try {
      const deps = liveProfileDeps(env, (w) => personOf({ rpc: rpcFor(env) } as unknown as TankDeps, w));
      const found = wallet !== null ? await findByWallet(deps, wallet) : await findByName(deps, name ?? '');
      return found ? json(found, 200, { 'Cache-Control': 'no-store' }) : json({ error: 'not_found' }, 404, { 'Cache-Control': 'no-store' });
    } catch (e) {
      console.error('[profile] find failed', e);
      return err('Please try again.', 503);
    }
  }

  // Profiles: everyone's avatar and @name (board "Your avatar and @name", 21 Dec 2026). GET makes one the first time.
  if (pathname === '/profile' && (m === 'GET' || m === 'POST')) {
    const deps = liveProfileDeps(env, (w) => personOf({ rpc: rpcFor(env) } as unknown as TankDeps, w));
    if (m === 'GET') {
      const wallet = url.searchParams.get('wallet') ?? '';
      if (!isWallet(wallet) || !canHaveProfile(wallet)) return err('Unknown wallet', 400);
      try {
        return json(await ensureProfile(deps, wallet), 200, { 'Cache-Control': 'no-store' });
      } catch (e) {
        console.error('[profile] read failed', e);
        return err('Please try again.', 503);
      }
    }
    const limited = await checkRateLimit(request, env, 'profile', 'strict');
    if (limited) return limited;
    const body = await request.json().catch(() => null);
    const result = await updateProfile(deps, body);
    return json(result, profileStatus(result));
  }

  // Get G$ faster: the partner campaigns that are live now, and a count each time someone taps Open on one
  if (m === 'GET' && pathname === '/campaigns') return json({ campaigns: activeCampaigns() }, 200, { 'Cache-Control': 'public, max-age=300' });
  if (m === 'POST' && pathname === '/campaigns/tap') {
    const limited = await checkRateLimit(request, env, 'ctap', 'strict');
    if (limited) return limited;
    if (Number(request.headers.get('Content-Length') ?? '0') > 2_048) return err('Request too large', 413);
    const body = (await request.json().catch(() => null)) as { id?: unknown; wallet?: unknown } | null;
    const ok = await recordCampaignTap(env.ORDER_STORE, String(body?.id ?? ''), String(body?.wallet ?? ''));
    return ok ? new Response(null, { status: 204 }) : err('Unknown campaign or wallet', 400);
  }

  // POST /onramp/orders - start a naira order; GET /onramp/orders/:id - follow it
  if (m === 'POST' && pathname === '/onramp/orders') return handleCreateOnrampOrder(request, env);
  const onrampNotifyMatch = pathname.match(/^\/onramp\/orders\/([^/]+)\/(notify|arrived)$/i);
  if (m === 'POST' && onrampNotifyMatch) {
    return onrampNotifyMatch[2].toLowerCase() === 'notify'
      ? handleOnrampNotify(onrampNotifyMatch[1], request, env)
      : handleOnrampArrived(onrampNotifyMatch[1], request, env);
  }
  const onrampMatch = pathname.match(/^\/onramp\/orders\/([^/]+)$/i);
  if (m === 'GET' && onrampMatch) {
    const limitedRead = await checkRateLimit(request, env, 'read', 'read');
    if (limitedRead) return limitedRead;
    return handleGetOnrampOrder(onrampMatch[1], env);
  }

  // GET /verified?wallet=0x... - is this wallet GoodDollar-verified (read-only; the app asks before showing the screens)
  if (m === 'GET' && pathname === '/verified') return handleVerified(env, url.searchParams.get('wallet') ?? '');

  // GET /referral/me?wallet=0x... - how many friends this wallet's link has brought in (read-only)
  if (m === 'GET' && pathname === '/referral/me') {
    const wallet = url.searchParams.get('wallet') ?? '';
    if (!isWallet(wallet)) return err('Invalid wallet address', 400);
    return json(await referralSummary(env.ORDER_STORE, liveChain(env), wallet));
  }

  // GET /invite/me?wallet=0x... - the Invite friends screen: is it running, what they earned, and their friends (invite.ts)
  if (m === 'GET' && pathname === '/invite/me') {
    const wallet = url.searchParams.get('wallet') ?? '';
    if (!isWallet(wallet)) return err('Invalid wallet address', 400);
    const profiles = liveProfileDeps(env, (w) => personOf({ rpc: rpcFor(env) } as unknown as TankDeps, w));
    const view = await inviteView(env as unknown as InviteEnv, liveChain(env), wallet, async (w) => (await findByWallet(profiles, w)) ?? { name: null, avatar: avatarFor(w) });
    return json(view, 200, { 'Cache-Control': 'no-store' });
  }

  // GET /referral/stats - the referral campaign at a glance for the team's dashboard (totals, shortened wallets)
  if (m === 'GET' && pathname === '/referral/stats') return handleReferralStats(env as ReferralEnv, liveChain(env));

  // POST /claim/gas { wallet } - a verified person short of CELO asks GoodDollar's faucet for the claim's network fee
  if (m === 'POST' && pathname === '/claim/gas') {
    const limited = await checkRateLimit(request, env, 'claim-gas', 'strict');
    if (limited) return limited;
    let body: { wallet?: unknown };
    try {
      body = (await request.json()) as { wallet?: unknown };
    } catch {
      return err('Invalid JSON body');
    }
    const result = await askClaimGas(env, body?.wallet);
    return json(result, !result.ok && result.reason === 'bad_wallet' ? 400 : !result.ok && result.reason === 'error' ? 502 : 200);
  }

  // POST /claim/record { wallet, tx } - the app reports a daily claim it just made with the Claim button in GoodCash.
  // Recorded only when the chain shows a successful claim for that wallet, within minutes (claimRecord.ts).
  if (m === 'POST' && pathname === '/claim/record') {
    const limited = await checkRateLimit(request, env, 'claim-record', 'strict');
    if (limited) return limited;
    let body: { wallet?: unknown; tx?: unknown };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return err('Invalid JSON body');
    }
    const result = await recordClaim(env as ClaimRecordEnv, { wallet: body?.wallet, tx: body?.tx }, { rpc: rpcFor(env), now: Date.now });
    return json(result, !result.ok && result.reason === 'bad_input' ? 400 : !result.ok && result.reason === 'error' ? 502 : 200);
  }

  // POST /referral/join { wallet, ref, signature, issuedAt } - a friend accepts an invite, signed by their own wallet.
  // Only a wallet GoodDollar has not verified yet is recorded; it counts later, once verified and claimed (on the schedule).
  if (m === 'POST' && pathname === '/referral/join') {
    // Normal limit, not strict: many phones on one Nigerian mobile network share one address, and the signature already
    // proves each request (strict, 5 a minute, turned friends away on 4 Dec 2026)
    const limited = await checkRateLimit(request, env, 'referral-join');
    if (limited) return limited;
    let body: { wallet?: unknown; ref?: unknown; signature?: unknown; issuedAt?: unknown };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return err('Invalid JSON body');
    }
    const input = { wallet: body?.wallet, ref: body?.ref, signature: body?.signature, issuedAt: body?.issuedAt };
    // While the round in invite.ts is on, accepting joins that one
    const result = env.INVITE_ENABLED === 'true' ? await joinInvite(env as unknown as InviteEnv, liveChain(env), input) : await joinReferral(env.ORDER_STORE, liveChain(env), input);
    await recordJoinRefusal(env as unknown as InviteEnv, body?.wallet, result);
    return json(result, !result.ok && result.reason === 'bad_wallet' ? 400 : result.ok || result.reason !== 'error' ? 200 : 502);
  }

  // POST /invite/step - how far an invited friend got, sent by the app (inviteSteps.ts). For counting only
  if (m === 'POST' && pathname === '/invite/step') {
    const limited = await checkRateLimit(request, env, 'invite-step');
    if (limited) return limited;
    const saved = await recordInviteStep(env as unknown as InviteEnv, await request.json().catch(() => null)).catch(() => false);
    return json({ ok: saved });
  }

  // POST /invite/founder - the founder's view of invites, only when opened by the founder from Telegram or with their private link (inviteFounder.ts)
  if (m === 'POST' && pathname === '/invite/founder') {
    const limited = await checkRateLimit(request, env, 'invite-founder');
    if (limited) return limited;
    const auth = request.headers.get('Authorization');
    if (!(await isFounder(auth, env)) && !(await hasFounderLink(auth, env.ORDER_STORE))) return err('Not found', 404);
    const profiles = liveProfileDeps(env, (w) => personOf({ rpc: rpcFor(env) } as unknown as TankDeps, w));
    const data = await founderData(env as unknown as InviteEnv, livePayer(env as ReferralEnv), await request.json().catch(() => null), async (w) => (await findByWallet(profiles, w)) ?? { name: null, avatar: avatarFor(w) });
    return data ? json(data, 200, { 'Cache-Control': 'no-store' }) : err('Not found', 404);
  }

  // POST /vote/register - pass a customer's signed message to Flow State so their wallet can vote for GoodCash
  if (m === 'POST' && pathname === '/vote/register') {
    const limited = await checkRateLimit(request, env, 'vote-register', 'strict');
    if (limited) return limited;
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return err('Invalid JSON body');
    }
    const input = parseRegisterBody(body);
    if (!input) return err('Please try again.', 400);
    const result = await registerWithFlowState(input);
    return json(result, result.ok ? 200 : result.reason === 'error' ? 502 : result.reason === 'busy' ? 503 : 200);
  }

  // POST /vote/tank - give a verified person's wallet the small network fee for their vote (see voteTank.ts)
  // GET /vote/tank/status - can the vote fee tank give fees right now; its public address and CELO (read-only)
  if (m === 'GET' && pathname === '/vote/tank/status') return json(await tankStatusInfo(env as TankEnv));

  if (m === 'POST' && pathname === '/vote/tank') {
    const limited = await checkRateLimit(request, env, 'vote-tank', 'strict');
    if (limited) return limited;
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return err('Invalid JSON body');
    }
    const input = parseRegisterBody(body);
    if (!input) return err('Please try again.', 400);
    const result = await giveVoteFee(env as TankEnv, { ...input, kind: (body as { kind?: unknown })?.kind === 'claim' ? 'claim' : 'fee' });
    return json(result, tankStatus(result));
  }

  // Cash Out Week: GoodCash pays the network fee for a cash out (once per verified person)
  // POST /send/fee - free network fee for one G$ send (board docs/design/send-free-fee.html)
  if (m === 'POST' && pathname === '/send/fee') {
    const limited = await checkRateLimit(request, env, 'send-fee', 'strict');
    if (limited) return limited;
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return err('Invalid JSON body');
    }
    const input = parseRegisterBody(body);
    if (!input) return err('Please try again.', 400);
    const result = await giveSendFee(env as unknown as SendFeeEnv, input);
    return json(result, sendFeeStatus(result));
  }

  if (m === 'POST' && pathname === '/cashout/fee') {
    const limited = await checkRateLimit(request, env, 'cashout-fee', 'strict');
    if (limited) return limited;
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return err('Invalid JSON body');
    }
    const input = parseRegisterBody(body);
    if (!input) return err('Please try again.', 400);
    const result = await giveCashOutFee(env as unknown as CashOutFeeEnv, input);
    return json(result, cashOutFeeStatus(result));
  }

  // Cash Out Week: the first cash out bonus row on Home
  if (m === 'GET' && pathname === '/bonus/me') {
    const wallet = url.searchParams.get('wallet') ?? '';
    return json(await bonusFor(env as unknown as BonusEnv, wallet).catch(() => ({ state: 'none', naira: 300, endsAt: null })), 200, { 'Cache-Control': 'no-store' });
  }

  // First cash out bonus (firstBonus.ts): what the Home row shows, and asking for it. Off unless FIRST_BONUS_ENABLED
  if (m === 'GET' && pathname === '/first-bonus') {
    const fb = env as unknown as FirstBonusEnv;
    const state = await firstBonusFor(fb, url.searchParams.get('wallet') ?? '', { now: Date.now, roots: (w) => rootsOf(fb, w) }).catch(() => ({ state: 'none' }));
    return json(state, 200, { 'Cache-Control': 'no-store' });
  }
  if (m === 'POST' && pathname === '/first-bonus') {
    const limited = await checkRateLimit(request, env, 'first-bonus', 'strict');
    if (limited) return limited;
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return err('Invalid JSON body');
    }
    const input = parseFirstBonusBody(body);
    if (!input) return err('Please try again.', 400);
    const rpc = rpcFor(env);
    const call: EthCall = async (to, data) => (await rpc('eth_call', [{ to, data }, 'latest'])) as `0x${string}`;
    const result = await giveFirstBonus(env as unknown as FirstBonusEnv, input, liveFirstBonusDeps(env as unknown as FirstBonusEnv, {
      gOf: async (w) => BigInt((await rpc('eth_call', [{ to: G_TOKEN, data: `0x70a08231${'0'.repeat(24)}${w.slice(2)}` }, 'latest'])) as string),
      minimumG: async () => minimumG({ amountG: '10000', usdtOut: (await getLiveQuote(gToWei(10_000), call)).usdtOut, feePercent: goodcashFeePercent(env) }),
      bankOk: async (institution, account) => {
        const out = await verifyAccountName({ institution, accountIdentifier: account }, env);
        return 'accountName' in out ? true : out.reason === 'not_found' ? false : null;
      },
    }));
    await recordBonusAnswer(env as unknown as FirstBonusEnv, input.address, result);
    return json(result, firstBonusStatus(result));
  }
  // Which step of the bonus someone reached (bonusSteps.ts). For counting only; the answer never matters to the app
  if (m === 'POST' && pathname === '/first-bonus/step') {
    const limited = await checkRateLimit(request, env, 'first-bonus-step');
    if (limited) return limited;
    const saved = await recordBonusStep(env as unknown as FirstBonusEnv, await request.json().catch(() => null)).catch(() => false);
    return json({ ok: saved });
  }

  // The old Add G$ signature (USDC authorization to the swap service) is gone for good, 18 Dec 2026: the G$ now
  // arrives by itself through a one-time deposit address (depositAddress.ts). Nothing here can ask for a signature.
  if (pathname === '/relay/quote' || pathname === '/relay/execute' || pathname === '/relay/status') {
    return err('Adding G$ no longer needs a signature. Your G$ arrives by itself.', 410);
  }

  // GET /onramp/quote?naira=5000&wallet=0x... - what naira buys in G$ (read-only)
  if (m === 'GET' && pathname === '/onramp/quote') {
    return handleOnrampQuote(request, env);
  }

  // GET /rates — CORS-safe proxy for Paycrest rates
  if (m === 'GET' && pathname === '/rates') {
    return handleGetRates(env);
  }

  // GET /institutions/:currency — Paycrest's supported institution list
  const institutionMatch = pathname.match(/^\/institutions\/([A-Za-z]{3})$/);
  if (m === 'GET' && institutionMatch) {
    return edgeCached(`institutions-${institutionMatch[1].toUpperCase()}`, 3600, () => handleGetInstitutions(institutionMatch[1].toUpperCase(), env));
  }

  // POST /verify-account — resolve bank account name through Paycrest
  if (m === 'POST' && pathname === '/verify-account') {
    return handleVerifyAccount(request, env);
  }

  // POST /orders/v2 - payout order created BEFORE a one-tap swap
  if (m === 'POST' && pathname === '/orders/v2') {
    return handleCreateOneTapOrder(request, env);
  }

  // GET/POST /orders/:id/resend - send a refunded cash out to the bank again
  const resendMatch = pathname.match(/^\/orders\/([^/]+)\/resend$/i);
  if (resendMatch && m === 'GET') return handleResendInfo(resendMatch[1], request, env);
  if (resendMatch && m === 'POST') return handleResend(resendMatch[1], request, env);

  // POST /orders/:id/swap - link a finished one-tap swap to its order
  const linkMatch = pathname.match(/^\/orders\/([^/]+)\/swap$/i);
  if (m === 'POST' && linkMatch) {
    return handleLinkOneTapSwap(linkMatch[1], request, env);
  }

  // POST /orders
  if (m === 'POST' && pathname === '/orders') {
    return handleCreateOrder(request, env);
  }

  // GET /orders/:id — accept any non-empty path segment, validate format inside handler
  const orderMatch = pathname.match(/^\/orders\/([^/]+)$/i);
  if (m === 'GET' && orderMatch) {
    return handleGetOrder(orderMatch[1], env);
  }

  // GET /history?wallet=0x... - this wallet's cash outs on any device
  if (m === 'GET' && pathname === '/history') {
    return handleWalletHistory(request, env);
  }

  // GET /milestones?wallet=0x... - counts for the Milestones badges
  if (m === 'GET' && pathname === '/milestones') {
    return handleMilestones(request, env);
  }

  // GET /wrapped?wallet=0x... - this wallet's 2026 in counts
  if (m === 'GET' && pathname === '/wrapped') {
    return handleWrapped(request, env);
  }

  // POST /history/send {wallet, txHash} - keep a "Sent to another wallet" row, after reading the transaction on Celo
  if (m === 'POST' && pathname === '/history/send') {
    const limited = await checkRateLimit(request, env, 'hsend', 'strict');
    if (limited) return limited;
    if (Number(request.headers.get('Content-Length') ?? '0') > 2_048) return err('Request too large', 413);
    const body = (await request.json().catch(() => null)) as { wallet?: unknown; txHash?: unknown } | null;
    const res = await recordSend(body?.wallet, body?.txHash, sentDeps(env));
    return res.ok ? json({ ok: true, send: res.row }) : err(res.error, res.status);
  }

  // GET /swaps/unfinished?wallet=0x... - swaps that still need a payout
  if (m === 'GET' && pathname === '/swaps/unfinished') {
    return handleUnfinishedSwaps(request, env);
  }

  // POST /diag - quiet error reports for the team
  if (m === 'POST' && pathname === '/diag') {
    return handleDiag(request, env);
  }

  // GET /swaps/:txHash - the payout order for a swap
  const swapOrderMatch = pathname.match(/^\/swaps\/(0x[0-9a-fA-F]{64})$/);
  if (m === 'GET' && swapOrderMatch) {
    return handleSwapOrder(swapOrderMatch[1], env);
  }

  // POST /notify - email me when my naira lands
  if (m === 'POST' && pathname === '/notify') {
    return handleNotify(request, env);
  }

  // POST /support - help requests
  if (m === 'POST' && pathname === '/support') {
    return handleSupport(request, env);
  }

  // POST /webhooks/paycrest
  if (m === 'POST' && pathname === '/webhooks/paycrest') {
    return handleWebhook(request, env, waitUntil);
  }

  // Public numbers for the stats page (from the chain, cached)
  if (m === 'GET' && pathname === '/stats') return handleStats(env);

  // Health check
  if (m === 'GET' && pathname === '/health') {
    const payouts = await payoutHealth(env).catch(() => ({ health: 'ok' as const, since: null }));
    return json({ ok: true, service: 'goodcash-orders', version: '1.0.0', payouts: payouts.health, payoutsSince: payouts.since ? new Date(payouts.since).toISOString() : null });
  }

  return err('Not found', 404);
}

/** The worker functions the partner API (/v1) reuses, so both share one implementation. */
const v1Deps: V1Deps = {
  rpcCall,
  generateRef,
  lookupOrderStatus,
  goodcashFeePercent,
  fetchNgnRate,
  createSizedOneTapOrder,
  linkOneTapSwap,
  verifyAccountName,
  cachedInstitutionList,
  clientIp,
  resendInfo: resendInfoFor,
  createResend: createResendOrder,
  async findUsername(env: Env, q: { name: string } | { wallet: string }) {
    const deps = liveProfileDeps(env, (w) => personOf({ rpc: rpcFor(env) } as unknown as TankDeps, w));
    const found = 'name' in q ? await findByName(deps, q.name) : await findByWallet(deps, q.wallet);
    return found ? { name: found.name, wallet: found.wallet } : null;
  },
  canCoverNetworkFee: (env: Env, wallet: string) => canCoverPartnerFee(env as unknown as CashOutFeeEnv & { PARTNER_FEE_ENABLED?: string }, wallet),
  async coverNetworkFee(env: Env, wallet: string) {
    const r = await givePartnerCashOutFee(env as unknown as CashOutFeeEnv & { PARTNER_FEE_ENABLED?: string }, wallet);
    if (!r.ok) return { status: 'not_covered' as const, reason: r.reason };
    if (r.status === 'enough') return { status: 'enough' as const };
    // Wait (briefly) for the CELO to land, so the customer's wallet sees it when it asks them to sign
    for (let i = 0; i < 8; i++) {
      try {
        const receipt = (await rpcCall(env, 'eth_getTransactionReceipt', [r.hash])) as { status?: string } | null;
        if (receipt && receipt.status) break;
      } catch {
        /* keep waiting */
      }
      await new Promise((ok) => setTimeout(ok, 1000));
    }
    return { status: 'sent' as const, amountCelo: r.amountCelo, transactionHash: r.hash };
  },
  async onrampQuote(env: Env, input: { naira: number; asset: 'g' | 'celo'; wallet: string }) {
    const qs = new URLSearchParams({ naira: String(input.naira), asset: input.asset });
    if (input.wallet) qs.set('wallet', input.wallet);
    const res = await handleOnrampQuote(new Request(`https://internal.invalid/onramp/quote?${qs}`), env);
    const body = (await res.json().catch(() => ({}))) as Record<string, number | string | undefined>;
    if (!res.ok) return { error: String(body.error ?? 'Adding G$ is not available right now. Please try again later.'), status: res.status };
    return {
      amountOut: Number(body.amountOut),
      amountOutMin: Number(body.amountOutMin),
      partnerFeeUsd: Number(body.partnerFeeUsd ?? 0),
      swapFeeUsd: Number(body.swapFeeUsd ?? 0),
      minNaira: Number(body.minNaira),
      validForSeconds: Number(body.validForSeconds ?? 30),
    };
  },
  async onrampOrderMeta(env: Env, orderId: string) {
    if (!/^[0-9a-f-]{36}$/.test(orderId)) return null;
    const raw = await env.ORDER_STORE.get(`onramp:${orderId}`);
    if (!raw) return null;
    try {
      const m = JSON.parse(raw) as { wallet?: string; naira?: number; asset?: string };
      if (typeof m.wallet !== 'string' || typeof m.naira !== 'number') return null;
      return { wallet: m.wallet, naira: m.naira, asset: parseAsset(m.asset) };
    } catch {
      return null;
    }
  },
  async onrampOrderStatus(env: Env, orderId: string) {
    const res = await handleGetOnrampOrder(orderId, env);
    if (!res.ok) return null;
    const b = (await res.json().catch(() => null)) as { stage?: string; arrived?: boolean; txHash?: string; convert?: string } | null;
    if (!b?.stage) return null;
    return { stage: b.convert === 'refund' ? 'refund' : b.stage, arrived: b.arrived === true, ...(b.txHash ? { txHash: b.txHash } : {}) };
  },
};

/** People who moved money (cash out or top up), as the stats count them. Null when they cannot be read. */
async function readMoneyPeople(env: Env): Promise<number | null> {
  try {
    const body = (await (await handleStats(env)).json()) as { people?: { moneyPeople?: number } };
    return typeof body.people?.moneyPeople === 'number' ? body.people.moneyPeople : null;
  } catch {
    return null;
  }
}

export default {
  async fetch(request: Request, env: Env, ctx?: { waitUntil(p: Promise<unknown>): void }): Promise<Response> {
    // The workers.dev address skips the firewall and bot rules on goodcash.xyz (security audit 22 Dec 2026). With
    // WORKERS_DEV_CLOSED it answers only the signed webhooks and /health; everything else must use api.goodcash.xyz.
    const u0 = new URL(request.url);
    if (env.WORKERS_DEV_CLOSED === 'true' && u0.hostname.endsWith('.workers.dev')) {
      const open = (request.method === 'POST' && (u0.pathname === '/webhooks/paycrest' || u0.pathname === TELEGRAM_WEBHOOK_PATH)) || u0.pathname === '/health';
      if (!open) return new Response('Not found', { status: 404 });
    }
    // Partner API: its own keys, CORS and errors. Off unless PARTNER_API_ENABLED is "true".
    if (isV1Path(u0.pathname)) return handleV1(request, env, v1Deps, ctx ? (p) => ctx.waitUntil(p) : undefined);
    const response = await handleRequest(request, env, ctx ? (p) => ctx.waitUntil(p) : undefined);
    return withCors(response, request, env);
  },
  /** Runs on a schedule: tells the team about payouts that are taking too long. */
  async scheduled(event: { cron?: string }, env: Env): Promise<void> {
    // The running list of cash outs has its own trigger, so its chain reads never take room from the jobs below
    if (event?.cron === CASHOUT_INDEX_CRON) {
      try {
        const out = await runCashOutIndex(cashOutIndexDeps(env), cashOutIndexTargets(env), CASHOUT_INDEX_WINDOWS);
        if (out.found > 0 || !out.caughtUp) {
          console.log(`[cashout-index] read ${out.windows} windows, ${out.found} cash outs for ${out.wallets} wallets${out.caughtUp ? ', up to date' : ''}`);
        }
      } catch (e) {
        console.error('[cashout-index] failed:', e instanceof Error ? e.message : 'unknown');
      }
      return;
    }
    try {
      const out = await alertSlowPayouts(env);
      if (out.alerted > 0) console.error(`[slow-payout] alerted ${out.alerted} of ${out.checked} open orders`);
    } catch (e) {
      console.error('[slow-payout] check failed:', e);
    }
    try {
      const out = await finishDirectOnramps(env);
      if (out.done > 0) console.log(`[onramp-direct] finished ${out.done} of ${out.checked}`);
    } catch (e) {
      console.error('[onramp-direct] failed:', e);
    }
    try {
      await runPartnerSchedule(env, v1Deps);
    } catch (e) {
      console.error('[v1-schedule] failed:', e);
    }
    try {
      const out = await processLiveApprovals(env);
      if (out.issued > 0 || out.waiting > 0) console.log(`[live-keys] emailed ${out.issued}, still waiting ${out.waiting}`);
    } catch (e) {
      console.error('[live-keys] failed:', e);
    }
    try {
      const out = await backfillOnrampHistory(env);
      if (out.added > 0 || out.done) console.log(`[onramp-backfill] scanned ${out.scanned}, added ${out.added}${out.done ? ', finished' : ''}`);
    } catch (e) {
      console.error('[onramp-backfill] failed:', e);
    }
    try {
      const checked = await checkWaitingFriends(env.ORDER_STORE, liveChain(env));
      if (checked.counted > 0) console.log(`[referral] counted ${checked.counted} friends`);
      const out = await payRewards(env as ReferralEnv);
      if (out.paid > 0 || out.check > 0) console.log(`[referral] paid ${out.paid}, to check ${out.check}`);
    } catch (e) {
      console.error('[referral] schedule failed:', e);
    }
    try {
      const inv = env as unknown as InviteEnv;
      const payer = livePayer(env as ReferralEnv);
      const checked = await checkInvites(inv, liveChain(env), payer);
      const out = await payInvites(inv, payer);
      if (checked.counted || out.paid || out.check) console.log(`[invite] counted ${checked.counted}, paid ${out.paid}, to check ${out.check}`);
      await alertInvites(inv, (text) => tellOwner(env, text));
      await checkVerified(inv, liveChain(env));
    } catch (e) {
      console.error('[invite] schedule failed:', e instanceof Error ? e.name : 'unknown');
    }
    try {
      const out = await payFirstCashOutBonus(env as unknown as BonusEnv);
      if (out.paid > 0) console.log(`[bonus] paid ${out.paid} first cash out bonuses`);
    } catch (e) {
      console.error('[bonus] schedule failed:', e instanceof Error ? e.message : 'unknown');
    }
    try {
      await runTelegramSchedule(env, 'https://api.goodcash.xyz', { readMoneyPeople: () => readMoneyPeople(env) });
    } catch (e) {
      console.error('[telegram] schedule failed:', e instanceof Error ? e.message : 'unknown');
    }
    // Last, so its 2 small requests never take room from the jobs above
    try {
      await watchPayoutPrice(env);
    } catch (e) {
      console.error('[payout-watch] failed:', e);
    }
    try {
      await watchOnrampPrice(env);
    } catch (e) {
      console.error('[onramp-watch] failed:', e);
    }
    try {
      const sent = await sendTestEmails(env as unknown as StepEmailEnv);
      if (sent > 0) console.log(`[step-emails] sent ${sent} test emails`);
    } catch (e) {
      console.error('[step-emails] test failed:', e instanceof Error ? e.name : 'unknown');
    }
    // After everything else: a few emails about the first cash out bonus
    try {
      const out = await runBonusEmails(env as unknown as BonusEmailEnv);
      if (out.sent > 0) console.log(`[bonus-emails] sent ${out.sent}`);
      else {
        const step = await runStepEmails(env as unknown as StepEmailEnv);
        if (step.sent > 0) console.log(`[step-emails] sent ${step.sent}`);
      }
    } catch (e) {
      console.error('[bonus-emails] failed:', e instanceof Error ? e.name : 'unknown');
    }
    try {
      await watchRelay(env);
    } catch (e) {
      console.error('[relay-watch] failed:', e);
    }
  },
};
