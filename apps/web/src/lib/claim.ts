import { type Address, createPublicClient, createWalletClient, custom, decodeEventLog, http, parseAbi } from 'viem';
import { celo } from 'viem/chains';
import { ORDERS_API_BASE } from './rate';
import { CELO_RPC_URL, ensureCeloChain, getWalletProvider } from './router';

/**
 * The daily free G$ from GoodDollar, claimed inside GoodCash.
 *
 * Same contract and calls as GoodDollar's own claim SDK (@goodsdks/citizen-sdk ClaimSDK, "production-celo"): the
 * person's own wallet calls UBIScheme.claim(), and the G$ lands in that wallet. GoodCash never touches it.
 * When the wallet has almost no CELO for the network fee, GoodCash asks GoodDollar's faucet for it (POST /claim/gas
 * on our server, which forwards to GoodDollar), then waits for the CELO to arrive before asking the wallet to sign.
 */
export const UBI_SCHEME = '0x43d72Ff17701B2DA814620735C39C620Ce0ea4A1' as const;
const DAY_MS = 24 * 3600 * 1000;
/** What a claim really uses: 321,934 gas for a real customer on 30 Dec 2026 */
const CLAIM_GAS = 325_000n;

const UBI_ABI = parseAbi([
  'function claim() returns (bool)',
  'function checkEntitlement(address _member) view returns (uint256)',
  'function periodStart() view returns (uint256)',
  'function currentDay() view returns (uint256)',
  'event UBIClaimed(address indexed account, uint256 amount)',
]);

type Eip1193 = { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> };
type Client = {
  readContract: (a: never) => Promise<unknown>;
  getBalance: (a: { address: Address }) => Promise<bigint>;
  getGasPrice: () => Promise<bigint>;
  waitForTransactionReceipt: (a: { hash: `0x${string}`; timeout?: number }) => Promise<{ status: string; logs: Array<{ address: string; data: `0x${string}`; topics: `0x${string}`[] }> }>;
};

export function claimClient(): Client {
  return createPublicClient({ chain: celo, transport: http(CELO_RPC_URL), pollingInterval: 1000 }) as unknown as Client;
}

const read = <T>(client: Client, functionName: string, args: unknown[] = []) =>
  (client.readContract as (a: unknown) => Promise<T>)({ address: UBI_SCHEME, abi: UBI_ABI, functionName, args });

export interface ClaimInfo {
  /** G$ ready to claim now (0 when today's is already claimed) */
  readyG: number;
  /** When the next claim opens, in ms (0 when one is ready now) */
  nextAt: number;
}

/** What is ready for this wallet. Throws when the chain cannot be read. */
export async function readClaim(wallet: string, client: Client = claimClient(), now = Date.now()): Promise<ClaimInfo> {
  const wei = await read<bigint>(client, 'checkEntitlement', [wallet]);
  if (wei > 0n) return { readyG: Number(wei / 10n ** 14n) / 1e4, nextAt: 0 };
  const [periodStart, currentDay] = await Promise.all([read<bigint>(client, 'periodStart'), read<bigint>(client, 'currentDay')]);
  const dayStart = Number(periodStart) * 1000 + Number(currentDay) * DAY_MS;
  return { readyG: 0, nextAt: dayStart <= now ? dayStart + DAY_MS : dayStart };
}

/**
 * True when the wallet may refuse the claim for lack of CELO. Wallets hold back far more than the claim costs (extra gas
 * and a higher price), so ask for the fee below twice the cost: with 0.099 CELO and a 0.065 cost, a wallet still refused.
 */
export async function needsClaimGas(wallet: string, client: Client = claimClient()): Promise<boolean> {
  const [balance, price] = await Promise.all([client.getBalance({ address: wallet as Address }), client.getGasPrice()]);
  return balance < CLAIM_GAS * price * 2n;
}

/** No fee came: true when the wallet still holds the plain cost of a claim, so it is worth letting the person try. */
export async function canTryClaim(wallet: string, client: Client = claimClient()): Promise<boolean> {
  const [balance, price] = await Promise.all([client.getBalance({ address: wallet as Address }), client.getGasPrice()]);
  return balance >= CLAIM_GAS * price;
}

export type GasAnswer = 'sent' | 'enough' | 'refused';

/** Ask GoodDollar's faucet (through our server) for the claim fee. */
export async function askClaimGas(wallet: string, fetchFn: typeof fetch = fetch): Promise<GasAnswer> {
  const res = await fetchFn(`${ORDERS_API_BASE}/claim/gas`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ wallet: wallet.toLowerCase() }),
  });
  const body = (await res.json().catch(() => ({}))) as { ok?: boolean; status?: string };
  if (body.ok && (body.status === 'sent' || body.status === 'enough')) return body.status;
  return 'refused';
}

/**
 * Tell GoodCash about a claim just made with the Claim button here, so it counts as a GoodCash claim (referrals and
 * the stats page). The server checks it on the chain. Tries again while the claim is still reaching the server's
 * node. Never throws: the claim itself already worked. Without a transaction (some wallets never give it back) the server
 * looks for the wallet's claim itself.
 */
export async function reportClaim(wallet: string, hash: string | null, fetchFn: typeof fetch = fetch, opts: { tries?: number; everyMs?: number } = {}): Promise<boolean> {
  const tries = opts.tries ?? 4;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetchFn(`${ORDERS_API_BASE}/claim/record`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ wallet: wallet.toLowerCase(), ...(hash ? { tx: hash } : {}) }),
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; reason?: string };
      if (body.ok) return true;
      if (res.status < 500 && body.reason !== 'pending') return false; // refused for good: nothing to retry
    } catch {
      // network trouble: try again
    }
    if (i < tries - 1) await new Promise((r) => setTimeout(r, opts.everyMs ?? 3000));
  }
  return false;
}

const PENDING_KEY = 'gc_claim_pending';
/** Remembers on this phone that a claim was started, so one that landed while the page was closed still gets counted. */
export function markClaimStarted(wallet: string, now = Date.now()): void {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify({ w: wallet.toLowerCase(), at: now }));
  } catch {
    // private mode: only the normal report is left
  }
}
export function clearClaimStarted(): void {
  try {
    localStorage.removeItem(PENDING_KEY);
  } catch {
    // nothing to clear
  }
}
/** True when this wallet started a claim here in the last 14 minutes that has not been counted (the server allows 15). */
export function claimStartedRecently(wallet: string, now = Date.now()): boolean {
  try {
    const p = JSON.parse(localStorage.getItem(PENDING_KEY) ?? 'null') as { w?: string; at?: number } | null;
    return !!p && p.w === wallet.toLowerCase() && typeof p.at === 'number' && now - p.at < 14 * 60_000;
  } catch {
    return false;
  }
}

/** Wait until the fee has arrived. Resolves false when it did not come in time. */
export async function waitForClaimGas(wallet: string, client: Client = claimClient(), opts: { tries?: number; everyMs?: number } = {}): Promise<boolean> {
  const tries = opts.tries ?? 15;
  for (let i = 0; i < tries; i++) {
    if (!(await needsClaimGas(wallet, client))) return true;
    await new Promise((r) => setTimeout(r, opts.everyMs ?? 3000));
  }
  return false;
}

async function assertSameAccount(provider: Eip1193, wallet: string): Promise<void> {
  const accounts = ((await provider.request({ method: 'eth_accounts' })) as string[] | undefined) ?? [];
  if (!accounts.some((a) => a.toLowerCase() === wallet.toLowerCase())) throw new Error('WRONG_ACCOUNT');
}

/** Ask the wallet to claim. Resolves with the transaction hash. */
export async function sendClaim(wallet: string, provider: Eip1193 | null = getWalletProvider()): Promise<`0x${string}`> {
  if (!provider) throw new Error('NO_WALLET');
  await assertSameAccount(provider, wallet);
  await ensureCeloChain(provider);
  const walletClient = createWalletClient({ chain: celo, transport: custom(provider) });
  return walletClient.writeContract({ account: wallet as Address, chain: celo, address: UBI_SCHEME, abi: UBI_ABI, functionName: 'claim' });
}

/** Wait for the claim to be confirmed. Resolves with the G$ received. */
export async function confirmClaim(hash: `0x${string}`, client: Client = claimClient()): Promise<number> {
  const receipt = await client.waitForTransactionReceipt({ hash, timeout: 90_000 });
  if (receipt.status !== 'success') throw new Error('CLAIM_FAILED');
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== UBI_SCHEME.toLowerCase()) continue;
    try {
      const ev = decodeEventLog({ abi: UBI_ABI, data: log.data, topics: log.topics as [`0x${string}`, ...`0x${string}`[]] });
      if (ev.eventName === 'UBIClaimed') return Number((ev.args as { amount: bigint }).amount / 10n ** 14n) / 1e4;
    } catch {
      // another event from the same contract
    }
  }
  return 0;
}

/** "5h 12m", "12m", "less than a minute" */
export function timeUntil(at: number, now = Date.now()): string {
  const mins = Math.ceil((at - now) / 60_000);
  if (mins <= 1) return 'less than a minute';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/** When the next claim opens, on the phone's clock: "at 6:40 PM", or "tomorrow at 6:40 AM" when that is another day. */
export function nextClaimTime(at: number, now = Date.now()): string {
  const time = new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const sameDay = new Date(at).toDateString() === new Date(now).toDateString();
  return sameDay ? `at ${time}` : `tomorrow at ${time}`;
}

/** What a customer reads when something goes wrong. Details never reach them. */
export function friendlyClaimError(err: unknown): string {
  const e = err as { name?: string; message?: string; shortMessage?: string; code?: number; cause?: { code?: number; name?: string } } | null;
  const raw = `${e?.name ?? ''} ${e?.cause?.name ?? ''} ${e?.shortMessage ?? ''} ${e?.message ?? ''}`;
  if (e?.message === 'WRONG_ACCOUNT') return 'Your wallet has a different account open. Switch to the one GoodCash shows.';
  if (e?.message === 'NO_WALLET') return 'Your wallet is not connected. Reconnect it, then try again.';
  if (e?.message === 'NO_GAS') return "You need a little CELO to claim, and we couldn't send it now. Add CELO or try later.";
  if (e?.code === 4001 || e?.cause?.code === 4001 || /user rejected|user denied|rejected the request|cancel/i.test(raw)) return 'You cancelled in your wallet. Nothing was sent. Tap Claim to try again.';
  if (/insufficient funds|not enough/i.test(raw)) return 'Your wallet needs a little CELO to claim. Add a little CELO, then try again.';
  return 'The claim did not go through. Nothing was taken. Please try again.';
}
