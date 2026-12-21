import { type Address, createPublicClient, createWalletClient, custom, encodeFunctionData, http, isAddress, parseAbi } from 'viem';
import { celo } from 'viem/chains';
import { CELO_RPC_URL, ensureCeloChain, getWalletProvider, G_DOLLAR_ADDRESS } from './router';
import { safeStorage } from './safeStorage';
import { ORDERS_API_BASE } from './rate';

/**
 * Send G$ to another wallet (board "Send G$ to another wallet", 14 Dec 2026). For email wallets, which have no wallet
 * app of their own. A plain G$ transfer signed by the customer's own wallet: GoodCash never holds the money.
 */

type Eip1193 = { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> };

const ERC20 = parseAbi(['function transfer(address to, uint256 amount) returns (bool)']);
const WEI = 10n ** 18n;
/** Wallets set their max fee above today's price, so ask for 50% headroom (as for cash outs). */
const HEADROOM_NUM = 3n;
const HEADROOM_DEN = 2n;
/** Used when the gas cannot be estimated (a G$ transfer uses well under this). */
const FALLBACK_GAS = 120_000n;

export type AddressProblem = 'empty' | 'invalid' | 'self' | 'token' | null;

/** What is wrong with a typed or pasted address, or null when it can be sent to. */
export function addressProblem(to: string, from: string): AddressProblem {
  const t = to.trim();
  if (!t) return 'empty';
  // strict: an address in mixed case must pass its built-in typo check (EIP-55); all lower case is fine
  if (!isAddress(t)) return 'invalid';
  if (t.toLowerCase() === from.toLowerCase()) return 'self';
  if (t.toLowerCase() === G_DOLLAR_ADDRESS.toLowerCase()) return 'token';
  return null;
}

export const ADDRESS_MESSAGE: Record<Exclude<AddressProblem, null | 'empty'>, string> = {
  invalid: "This address isn't right. Copy it again from the other wallet.",
  self: 'This is your own wallet.',
  token: "This is the G$ token, not a wallet. G$ sent here can't be got back.",
};

/** G$ amount as wei, from what the customer typed ("5,000.5"). Null when it is not a positive number. */
export function parseAmountG(typed: string): bigint | null {
  const clean = typed.replace(/,/g, '').trim();
  if (!/^\d+(\.\d{0,18})?$/.test(clean)) return null;
  const [whole, frac = ''] = clean.split('.');
  const wei = BigInt(whole) * WEI + BigInt((frac + '0'.repeat(18)).slice(0, 18));
  return wei > 0n ? wei : null;
}

/** "0x9F3c A20b 5d41 …": the whole address in groups of 4, easy to match by eye. */
export function groupAddress(a: string): string {
  const body = a.slice(2);
  return `0x${body.slice(0, 4)} ${(body.slice(4).match(/.{1,4}/g) ?? []).join(' ')}`;
}

export const shortAddress = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export interface SendFee {
  needCelo: number;
  haveCelo: number;
  enough: boolean;
}

type FeeClient = {
  getBalance: (a: { address: Address }) => Promise<bigint>;
  getGasPrice: () => Promise<bigint>;
  estimateGas: (a: { account: Address; to: Address; data: `0x${string}` }) => Promise<bigint>;
};

export function sendClient() {
  return createPublicClient({ chain: celo, transport: http(CELO_RPC_URL) });
}

/** The CELO this send needs for its network fee, and what the wallet has. Null when it cannot be read. */
export async function readSendFee(from: string, to: string, amountWei: bigint, client: FeeClient = sendClient() as unknown as FeeClient): Promise<SendFee | null> {
  try {
    const data = encodeFunctionData({ abi: ERC20, functionName: 'transfer', args: [to as Address, amountWei] });
    const [balance, price, gas] = await Promise.all([
      client.getBalance({ address: from as Address }),
      client.getGasPrice(),
      client.estimateGas({ account: from as Address, to: G_DOLLAR_ADDRESS, data }).catch(() => FALLBACK_GAS),
    ]);
    const need = (gas * price * HEADROOM_NUM) / HEADROOM_DEN;
    return { needCelo: Number(need) / 1e18, haveCelo: Number(balance) / 1e18, enough: balance >= need };
  } catch {
    return null;
  }
}

/** Ask the customer's wallet to send. Resolves with the transaction hash. */
export async function sendG(from: string, to: string, amountWei: bigint, provider: Eip1193 | null = getWalletProvider()): Promise<`0x${string}`> {
  if (!provider) throw new Error('NO_WALLET');
  const accounts = ((await provider.request({ method: 'eth_accounts' })) as string[] | undefined) ?? [];
  if (!accounts.some((a) => a.toLowerCase() === from.toLowerCase())) throw new Error('WRONG_ACCOUNT');
  if (addressProblem(to, from)) throw new Error('BAD_ADDRESS');
  await ensureCeloChain(provider);
  const walletClient = createWalletClient({ chain: celo, transport: custom(provider) });
  return walletClient.writeContract({ account: from as Address, chain: celo, address: G_DOLLAR_ADDRESS, abi: ERC20, functionName: 'transfer', args: [to as Address, amountWei] });
}

/** Wait until the send is on chain. Throws when it failed. */
export async function confirmSend(hash: `0x${string}`, client: { waitForTransactionReceipt: (a: { hash: `0x${string}`; timeout: number }) => Promise<{ status: string }> } = sendClient()): Promise<void> {
  const receipt = await client.waitForTransactionReceipt({ hash, timeout: 90_000 });
  if (receipt.status !== 'success') throw new Error('SEND_FAILED');
}

/** One line a customer can act on, for anything that went wrong while sending. */
export function friendlySendError(e: unknown): string {
  const err = e as { code?: number; message?: string; shortMessage?: string; cause?: { code?: number } } | null;
  const raw = `${err?.shortMessage ?? ''} ${err?.message ?? ''}`;
  if (err?.code === 4001 || err?.cause?.code === 4001 || /user rejected|user denied|rejected the request|cancel/i.test(raw)) return 'You cancelled. Nothing was sent.';
  if (err?.message === 'NO_WALLET') return "Your wallet isn't connected. Sign out and sign in again.";
  if (err?.message === 'WRONG_ACCOUNT') return 'Your wallet has a different account open. Switch to the one GoodCash shows.';
  if (/insufficient funds|gas required exceeds/i.test(raw)) return 'Not enough CELO for the network fee. Add a little and try again.';
  if (/exceeds balance|transfer amount exceeds/i.test(raw)) return "That's more G$ than you have.";
  if (err?.message === 'SEND_FAILED') return "The send didn't go through. Your G$ was not taken. Try again.";
  if (/timeout|timed out|wait/i.test(raw)) return "Sent, but we couldn't confirm it yet. Check the receipt before you send again.";
  return "That didn't work. Nothing was sent. Try again.";
}

/* ── Recent wallets (this device only) ── */

export interface RecentSend {
  to: string;
  amountG: number;
  at: number;
  /** Their @name and avatar when the send went to a name */
  name?: string;
  avatar?: number;
}

const recentKey = (wallet: string) => `gc:sent:${wallet.toLowerCase()}`;

export function readRecent(wallet: string): RecentSend[] {
  try {
    const list = JSON.parse(safeStorage.getItem(recentKey(wallet)) ?? '[]') as RecentSend[];
    return Array.isArray(list) ? list.filter((r) => r && typeof r.to === 'string' && isAddress(r.to, { strict: false })) : [];
  } catch {
    return [];
  }
}

/** Keeps the last 3 different wallets, newest first. */
export function saveRecent(wallet: string, send: RecentSend): void {
  const rest = readRecent(wallet).filter((r) => r.to.toLowerCase() !== send.to.toLowerCase());
  safeStorage.setItem(recentKey(wallet), JSON.stringify([send, ...rest].slice(0, 3)));
}

export function sentBefore(wallet: string, to: string): boolean {
  return readRecent(wallet).some((r) => r.to.toLowerCase() === to.trim().toLowerCase());
}


/** The text the person signs to ask for a free send fee. It must match services/orders/src/sendFee.ts exactly. */
export function buildSendFeeMessage(address: string, issuedAt: number): string {
  const issuedAtSecond = Math.floor(issuedAt / 1000) * 1000;
  const timestamp = new Date(issuedAtSecond).toISOString().replace(/\.\d{3}Z$/, 'Z');
  return ['Ask GoodCash for the small network fee needed to send G$.', '', 'Chain: 42220', `Wallet: ${address.toLowerCase()}`, `Issued at: ${timestamp}`].join('\n');
}

export type SendFeeOutcome = 'sent' | 'enough' | 'off' | 'not_verified' | 'no_g' | 'limit' | 'empty' | 'busy' | 'error';

/**
 * Free network fee for a send (board docs/design/send-free-fee.html): one free signature, then GoodCash sends just
 * enough CELO for the send to the person's own wallet. The server decides who qualifies (services/orders/src/sendFee.ts).
 */
export async function askSendFee(wallet: string, provider: Eip1193 | null = getWalletProvider(), fetchImpl: typeof fetch = fetch): Promise<SendFeeOutcome> {
  if (!provider) throw new Error('NO_WALLET');
  await ensureCeloChain(provider).catch(() => undefined);
  const issuedAt = Date.now();
  const walletClient = createWalletClient({ chain: celo, transport: custom(provider) });
  const signature = await walletClient.signMessage({ account: wallet as Address, message: buildSendFeeMessage(wallet, issuedAt) });
  let res: Response;
  try {
    res = await fetchImpl(`${ORDERS_API_BASE}/send/fee`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ address: wallet, issuedAt, signature }) });
  } catch {
    return 'error';
  }
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; status?: string; reason?: string };
  if (data.ok === true && (data.status === 'sent' || data.status === 'enough')) return data.status;
  const known: SendFeeOutcome[] = ['off', 'not_verified', 'no_g', 'limit', 'empty', 'busy'];
  return known.includes(data.reason as SendFeeOutcome) ? (data.reason as SendFeeOutcome) : 'error';
}
