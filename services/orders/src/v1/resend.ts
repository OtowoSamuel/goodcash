/**
 * "Send to your bank again" for partner cash outs (board https://claude.ai/artifact/2ZQTiB3LcSKPQvLvTUPdHK).
 * When the bank cannot be paid, the payout partner sends the dollars (USDT) back to the customer's wallet. These routes
 * let the partner's screen offer to send them again, with the same check the GoodCash app uses (index.ts checkResend):
 *   GET  /v1/cashouts/came-back?wallet=0x...  refunded cash outs whose money is still in that wallet (last 30 days)
 *   POST /v1/cashouts/:id/resend              a new cash out for those dollars, to the same bank unless a new one is given
 * The new cash out is a normal one for status, webhooks and the transaction report; it carries resendOf and amountG "0",
 * and its transaction sends dollars straight to the payout address (checked by @goodcash/core checkResendTransaction).
 */
import { z } from 'zod';
import { buildResendTransaction, checkResendTransaction, isAddress, type Hex } from '@goodcash/core';
import { claimLock } from '../lock';
import { V1Error } from './http';
import { markWork } from './work';
import { assertVerified, loadCashOut, publicCashOut, refreshCashOut, saveCashOut, TEST_PAY_TO } from './cashouts';
import type { AuthContext, CashOutRecord, Env, V1Deps } from './types';

const DAY = 86400;
export const CAME_BACK_DAYS = 30;

const ResendSchema = z.object({
  wallet: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
  /** Leave out to pay the same bank as before */
  recipient: z
    .object({
      bankCode: z.string().min(2).max(20),
      accountNumber: z.string().regex(/^\d{10,20}$/),
      accountName: z.string().min(2).max(80),
    })
    .optional(),
});

const TEST_BANK = { institution: 'TESTNGPC', institutionName: 'Test Bank', last4: '0002', accountName: 'TEST C.' };

function inv(ts: number): string {
  return String(9_999_999_999_999 - ts).padStart(13, '0');
}

async function loadRaw(env: Env, id: string): Promise<CashOutRecord | null> {
  const raw = await env.ORDER_STORE.get(`pc:${id}`);
  return raw ? (JSON.parse(raw) as CashOutRecord) : null;
}

/** Test mode: has this test cash out already been sent again (and not sent back once more)? */
async function testResent(env: Env, id: string): Promise<string | null> {
  const again = await env.ORDER_STORE.get(`pcresend:${id}`);
  if (!again) return null;
  const rec = await loadRaw(env, again);
  return rec && !['refunded', 'expired', 'failed'].includes(rec.status) ? again : null;
}

export async function listCameBack(env: Env, ctx: AuthContext, deps: V1Deps, url: URL) {
  const wallet = (url.searchParams.get('wallet') ?? '').toLowerCase();
  if (!isAddress(wallet)) throw new V1Error('invalid_request', 'Pass ?wallet=0x... (the customer wallet).');
  const page = await env.ORDER_STORE.list({ prefix: `pcl:${ctx.partner.id}:${ctx.mode}:${wallet}:`, limit: 25 });
  const since = Date.now() - CAME_BACK_DAYS * DAY * 1000;
  const items = [];
  for (const k of page.keys) {
    const id = k.name.slice(k.name.lastIndexOf(':') + 1);
    let rec = await loadRaw(env, id);
    if (!rec || rec.resendOf || rec.createdAt < since) continue;
    if (!['refunded', 'failed', 'expired', 'paid'].includes(rec.status)) rec = (await refreshCashOut(env, rec, deps)).rec;
    if (rec.status !== 'refunded') continue;
    const base = { id: rec.id, object: 'came_back', naira: rec.naira, amountG: rec.amountG, createdAt: new Date(rec.createdAt).toISOString() };
    if (ctx.mode === 'test') {
      const resentId = await testResent(env, rec.id);
      items.push({ ...base, canResend: !resentId, ...(resentId ? { reason: 'already_sent', resentId } : {}), bank: TEST_BANK });
      continue;
    }
    const info = await deps.resendInfo(rec.id, wallet, env);
    if ('error' in info) throw new V1Error('unavailable', info.error);
    items.push({
      ...base,
      canResend: info.canResend,
      ...(info.reason ? { reason: info.reason } : {}),
      ...(info.resentOrderId ? { resentId: info.resentOrderId } : {}),
      ...(info.bank ? { bank: info.bank } : {}),
    });
  }
  return { object: 'list', data: items };
}

function reasonError(reason: string | undefined, detail: string): V1Error {
  switch (reason) {
    case 'moved':
      return new V1Error('nothing_to_send', detail);
    case 'too_small':
      return new V1Error('amount_too_small', detail, 'This is too small to send to a bank. It stays in your wallet.');
    case 'already_sent':
      return new V1Error('already_sent', detail);
    case 'not_refunded':
      return new V1Error('not_refunded', detail);
    case 'wrong_wallet':
    case 'not_found':
      return new V1Error('not_found', detail);
    case 'no_bank':
      return new V1Error('invalid_request', 'Pass recipient: the bank to send to.');
    default:
      return new V1Error('unavailable', detail);
  }
}

export async function resendCashOut(request: Request, env: Env, ctx: AuthContext, deps: V1Deps, id: string): Promise<{ status: number; body: unknown }> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new V1Error('invalid_request', 'The body must be JSON: { "wallet": "0x..." }.');
  }
  const parsed = ResendSchema.safeParse(raw);
  if (!parsed.success) throw new V1Error('invalid_request', `Check these fields: ${[...new Set(parsed.error.issues.map((i) => i.path.join('.') || '(body)'))].join(', ')}.`);
  const wallet = parsed.data.wallet.toLowerCase();

  let root = await loadCashOut(env, ctx, id);
  if (root.resendOf) throw new V1Error('invalid_request', `Send again from the first cash out (${root.resendOf}), not from this one.`);
  if (root.wallet !== wallet) throw new V1Error('not_found', 'That cash out belongs to a different wallet.');
  if (root.status !== 'refunded') root = (await refreshCashOut(env, root, deps)).rec;
  if (root.status !== 'refunded') throw new V1Error('not_refunded');
  await assertVerified(env, ctx, wallet);

  let lock: Awaited<ReturnType<typeof claimLock>>;
  try {
    lock = await claimLock(env, `resend:${id}`, 30_000);
  } catch {
    throw new V1Error('unavailable', 'Could not start this right now. Please try again.');
  }
  if (!lock.ok) throw new V1Error('idempotency_in_progress', 'This is already being set up.', 'This is already being set up. Please wait a moment.');
  try {
    const now = Date.now();
    // No GoodCash fee on a send again: the customer already paid it once and their bank never got the money (founder, 24 Dec 2026)
    const goodcashFee = 0;
    let rec: CashOutRecord;
    let feeNaira = 0;
    if (ctx.mode === 'test') {
      if (await testResent(env, id)) throw new V1Error('already_sent');
      const payAmount = BigInt(root.payAmount);
      rec = {
        id: crypto.randomUUID(),
        partnerId: ctx.partner.id,
        mode: 'test',
        wallet,
        amountG: '0',
        amountWei: '0',
        router: '',
        payTo: TEST_PAY_TO,
        payAmount: payAmount.toString(),
        minOut: payAmount.toString(),
        maxAmount: payAmount.toString(),
        validUntil: new Date(now + 30 * 60_000).toISOString(),
        naira: root.naira,
        minimumNaira: root.naira,
        feePercent: goodcashFee,
        goodcashFeePercent: goodcashFee,
        partnerFeePercent: 0,
        partnerRef: root.partnerRef,
        status: 'awaiting_signature',
        testOutcome: 'paid',
        resendOf: id,
        bank: TEST_BANK,
        createdAt: now,
        updatedAt: now,
      };
      await env.ORDER_STORE.put(`pcresend:${id}`, rec.id, { expirationTtl: 7 * DAY });
      feeNaira = Math.round(root.naira * (goodcashFee / 100));
    } else {
      const r = parsed.data.recipient;
      const made = await deps.createResend(env, {
        orderId: id,
        wallet,
        recipient: r ? { institution: r.bankCode, accountIdentifier: r.accountNumber, accountName: r.accountName } : undefined,
        feePercentOverride: goodcashFee,
      });
      if ('error' in made) throw reasonError(made.reason, made.error);
      const o = made.order;
      const exact = Number(o.amount) * Number(o.rate);
      const naira = Number.isFinite(exact) && exact > 0 ? Math.floor(exact * 100) / 100 : 0;
      const fee = Number(o.senderFee ?? 0) * Number(o.rate);
      feeNaira = Number.isFinite(fee) && fee > 0 ? Math.round(fee) : 0;
      rec = {
        id: o.id,
        partnerId: ctx.partner.id,
        mode: 'live',
        wallet,
        amountG: '0',
        amountWei: '0',
        router: '',
        payTo: o.providerAccount.receiveAddress,
        payAmount: made.payAmountAtomic.toString(),
        minOut: made.payAmountAtomic.toString(),
        maxAmount: made.capAtomic.toString(),
        validUntil: new Date(o.providerAccount.validUntil).toISOString(),
        naira,
        minimumNaira: naira,
        feePercent: goodcashFee,
        goodcashFeePercent: goodcashFee,
        partnerFeePercent: 0,
        partnerRef: root.partnerRef,
        orderAmountUsdt: o.amount,
        feeCharged: goodcashFee === 0 || Number(o.senderFee ?? 0) > 0,
        status: 'awaiting_signature',
        resendOf: id,
        bank: made.bank,
        createdAt: now,
        updatedAt: now,
      };
    }

    const transaction = buildResendTransaction({ payTo: rec.payTo as Hex, payAmount: BigInt(rec.payAmount) });
    if (ctx.mode === 'live') {
      const problem = checkResendTransaction(transaction, { payTo: rec.payTo as Hex, payAmount: BigInt(rec.payAmount), maxAmount: BigInt(rec.maxAmount!), validUntilMs: new Date(rec.validUntil).getTime() }, now);
      if (problem) {
        console.error(`[v1] built resend transaction failed its own check: ${problem}`);
        throw new V1Error('unavailable');
      }
    }

    await saveCashOut(env, rec);
    const ttl = ctx.mode === 'test' ? 7 * DAY : 400 * DAY;
    await env.ORDER_STORE.put(`pcl:${ctx.partner.id}:${ctx.mode}:${wallet}:${inv(now)}:${rec.id}`, '1', { expirationTtl: ttl });
    await env.ORDER_STORE.put(`pca:${ctx.partner.id}:${ctx.mode}:${inv(now)}:${rec.id}`, '1', { expirationTtl: ttl });
    await env.ORDER_STORE.put(`pcopen:${rec.id}`, '1', { expirationTtl: 3 * DAY });
    await markWork(env, 'pcopen');

    return {
      status: 201,
      body: {
        ...publicCashOut(rec),
        bank: rec.bank,
        fees: goodcashFee > 0 ? [{ type: 'goodcash', label: `GoodCash fee (${goodcashFee}%)`, naira: feeNaira }] : [],
        transaction,
        // What the SDK checks before signing
        order: { token: transaction.to, payTo: rec.payTo, payAmount: rec.payAmount, maxAmount: rec.maxAmount, validUntil: rec.validUntil },
        ...(ctx.mode === 'test' ? { test: { note: 'Test mode: do not send this transaction. Call POST /v1/test/cashouts/{id}/simulate to move it along.' } } : {}),
      },
    };
  } finally {
    await lock.release();
  }
}
