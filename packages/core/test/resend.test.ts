import { describe, expect, it } from 'vitest';
import { buildResendTransaction, checkResendTransaction, decodeTransfer, encodeTransfer, USDT, G_DOLLAR, type Hex } from '../src/index';

const PAY_TO = '0x33AaDC7b3B17309953253c2B834A43ecA83a7336' as Hex;
const now = Date.UTC(2026, 11, 24, 12);
const expected = { payTo: PAY_TO, payAmount: 5_500_000n, maxAmount: 5_606_171n, validUntilMs: now + 30 * 60_000 };

describe('send again transaction', () => {
  it('encodes and decodes an ERC-20 transfer', () => {
    const data = encodeTransfer(PAY_TO, 5_500_000n);
    expect(data.startsWith('0xa9059cbb')).toBe(true);
    expect(decodeTransfer(data)).toEqual({ to: PAY_TO.toLowerCase(), amount: 5_500_000n });
  });

  it('passes only the exact transfer of dollars to the payout address', () => {
    const tx = buildResendTransaction({ payTo: PAY_TO, payAmount: 5_500_000n });
    expect(tx.to).toBe(USDT);
    expect(checkResendTransaction(tx, expected, now)).toBeNull();
    expect(checkResendTransaction({ ...tx, to: G_DOLLAR }, expected, now)).toBe('wrong_token');
    expect(checkResendTransaction({ ...tx, chainId: 1 }, expected, now)).toBe('wrong_chain');
    expect(checkResendTransaction(buildResendTransaction({ payTo: '0x000000000000000000000000000000000000dEaD', payAmount: 5_500_000n }), expected, now)).toBe('wrong_pay_to');
    expect(checkResendTransaction(buildResendTransaction({ payTo: PAY_TO, payAmount: 5_500_001n }), expected, now)).toBe('wrong_pay_amount');
    expect(checkResendTransaction(tx, { ...expected, maxAmount: 5_000_000n }, now)).toBe('more_than_came_back');
    expect(checkResendTransaction(tx, { ...expected, validUntilMs: now + 30_000 }, now)).toBe('order_expiring');
    expect(checkResendTransaction({ ...tx, data: '0x1234' as Hex }, expected, now)).toBe('malformed');
  });
});
