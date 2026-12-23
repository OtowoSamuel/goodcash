/**
 * Send a refunded cash out to the bank again: the dollars (USDT) that came back to the customer's wallet are sent once,
 * straight to a new payout order's one-time address. The SDK and the server both check the transaction before a
 * wallet signs it, the same way as a cash out.
 */
import { CELO_CHAIN_ID, USDT } from './addresses';
import { addressWord, readAddressWord, readWord, strip0x, uintWord, type Hex } from './hex';
import { MIN_ORDER_TIME_LEFT_MS, type CashOutTransaction } from './oneTap';

/** ERC-20 transfer(address,uint256) */
export const TRANSFER_SELECTOR = '0xa9059cbb';
/** ERC-20 Transfer(address,address,uint256) event */
export const TRANSFER_TOPIC: Hex = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

export function encodeTransfer(to: Hex, amount: bigint): Hex {
  return `${TRANSFER_SELECTOR}${addressWord(to)}${uintWord(amount)}` as Hex;
}

export function decodeTransfer(callData: string): { to: Hex; amount: bigint } {
  const s = strip0x(callData);
  if (!s.toLowerCase().startsWith(strip0x(TRANSFER_SELECTOR)) || s.length !== 8 + 128) throw new Error('Not a transfer');
  const args = s.slice(8);
  return { to: readAddressWord(args, 0), amount: readWord(args, 1) };
}

export function buildResendTransaction(args: { payTo: Hex; payAmount: bigint }): CashOutTransaction {
  return { chainId: CELO_CHAIN_ID, to: USDT, data: encodeTransfer(args.payTo, args.payAmount), value: '0x0' };
}

export interface ExpectedResend {
  payTo: Hex;
  payAmount: bigint;
  /** The most it may send: what came back to the wallet */
  maxAmount: bigint;
  validUntilMs: number;
}

/** Null when the transaction does exactly what the resend says; otherwise a short reason. */
export function checkResendTransaction(tx: CashOutTransaction, expected: ExpectedResend, nowMs = Date.now()): string | null {
  try {
    if (tx.chainId !== CELO_CHAIN_ID) return 'wrong_chain';
    if (tx.to.toLowerCase() !== USDT.toLowerCase()) return 'wrong_token';
    if (tx.value !== '0x0') return 'sends_celo';
    const t = decodeTransfer(tx.data);
    if (t.to.toLowerCase() !== expected.payTo.toLowerCase()) return 'wrong_pay_to';
    if (t.amount !== expected.payAmount) return 'wrong_pay_amount';
    if (t.amount <= 0n || t.amount > expected.maxAmount) return 'more_than_came_back';
    if (!Number.isFinite(expected.validUntilMs) || expected.validUntilMs - nowMs < MIN_ORDER_TIME_LEFT_MS) return 'order_expiring';
    return null;
  } catch {
    return 'malformed';
  }
}
