import { type Address, createWalletClient, custom } from 'viem';
import { celo } from 'viem/chains';
import { ORDERS_API_BASE } from './rate';
import { ensureCeloChain, getWalletProvider } from './router';

/**
 * Cash Out Week (10 to 15 December 2026): GoodCash pays the network fee for a cash out, and a first cash out bonus.
 * The server decides who qualifies (services/orders/src/cashOutFee.ts and bonus.ts); the app only asks.
 */

/** Last moment of the free network fee: extended from 15 Dec to 31 Jan 2027, 23:59:59 Lagos time (the server has the same date in CASHOUT_FEE_UNTIL; the bonus still ends 15 Dec) */
export const CASH_OUT_WEEK_END = Date.parse('2027-01-31T22:59:59Z');

export const cashOutWeekLive = (now = Date.now()) => now <= CASH_OUT_WEEK_END;

type Eip1193 = { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> };

/** The text the customer signs. It must match services/orders/src/cashOutFee.ts exactly. */
export function buildCashOutFeeMessage(address: string, issuedAt: number): string {
  const issuedAtSecond = Math.floor(issuedAt / 1000) * 1000;
  const timestamp = new Date(issuedAtSecond).toISOString().replace(/\.\d{3}Z$/, 'Z');
  return ['Ask GoodCash for the small network fee needed to cash out.', '', 'Chain: 42220', `Wallet: ${address.toLowerCase()}`, `Issued at: ${timestamp}`].join('\n');
}

export type CashOutFeeOutcome = 'sent' | 'enough' | 'off' | 'ended' | 'not_verified' | 'low_balance' | 'already' | 'empty' | 'busy' | 'error';

/** One free signature, then GoodCash sends a little CELO to the customer's own wallet. */
export async function askCashOutFee(wallet: string, provider: Eip1193 | null = getWalletProvider(), fetchImpl: typeof fetch = fetch): Promise<CashOutFeeOutcome> {
  if (!provider) throw new Error('NO_WALLET');
  const accounts = ((await provider.request({ method: 'eth_accounts' })) as string[] | undefined) ?? [];
  if (!accounts.some((a) => a.toLowerCase() === wallet.toLowerCase())) throw new Error('WRONG_ACCOUNT');
  await ensureCeloChain(provider).catch(() => undefined);
  const issuedAt = Date.now();
  const walletClient = createWalletClient({ chain: celo, transport: custom(provider) });
  const signature = await walletClient.signMessage({ account: wallet as Address, message: buildCashOutFeeMessage(wallet, issuedAt) });
  let res: Response;
  try {
    res = await fetchImpl(`${ORDERS_API_BASE}/cashout/fee`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ address: wallet, issuedAt, signature }) });
  } catch {
    return 'error';
  }
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; status?: string; reason?: string };
  if (data.ok === true && (data.status === 'sent' || data.status === 'enough')) return data.status;
  const known: CashOutFeeOutcome[] = ['off', 'ended', 'not_verified', 'low_balance', 'already', 'empty', 'busy'];
  return known.includes(data.reason as CashOutFeeOutcome) ? (data.reason as CashOutFeeOutcome) : 'error';
}

export type BonusState = 'offer' | 'pending' | 'paid' | 'none';

export async function fetchBonus(wallet: string, fetchImpl: typeof fetch = fetch): Promise<BonusState> {
  try {
    const res = await fetchImpl(`${ORDERS_API_BASE}/bonus/me?wallet=${encodeURIComponent(wallet)}`);
    const data = (await res.json().catch(() => ({}))) as { state?: string };
    return data.state === 'offer' || data.state === 'pending' || data.state === 'paid' ? data.state : 'none';
  } catch {
    return 'none';
  }
}
