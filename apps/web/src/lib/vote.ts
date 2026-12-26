import { type Address, createPublicClient, createWalletClient, custom, encodeFunctionData, http, keccak256 } from 'viem';
import { celo } from 'viem/chains';
import { ORDERS_API_BASE } from './rate';
import { CELO_RPC_URL, ensureCeloChain, getWalletProvider } from './router';

/**
 * Voting for GoodCash in the GoodBuilders council (Flow State), from inside the app.
 *
 * Voting costs no G$. It spends the voting points a GoodDollar-verified wallet is given (10), and the vote is one
 * transaction the customer approves in their own wallet, sent straight to the council contract on Celo. The only fee
 * is the small network fee, paid in CELO. Everything here is fixed: one council, one project, one network.
 */

export const VOTE_CHAIN_ID = 42220;
/** GoodBuilders Season 5 council (Flow State) */
export const VOTE_COUNCIL: Address = '0x889e0aadaa3f8b28a794ef70da147827c620a590';
/** GoodCash's funding address in that council: recipient 13 since the old one (recipient 11) was removed after its key was stolen */
export const GOODCASH_RECIPIENT: Address = '0xfb5ded21c08c8cda342f212419c4904b59550599';
/**
 * GoodBuildIt, a fellow GoodBuilders project (recipient number 10). Each vote from GoodCash is shared 50/50 with it,
 * the odd point going to GoodCash; GoodBuild's own app shares its voters' points with GoodCash the same way.
 */
export const GOODBUILDIT_RECIPIENT: Address = '0xf0449277e30cc9063147bfb9ecdf036bf9d41531';
/** keccak256 of the council's code, read on chain on 23 November 2026. A changed contract stops voting before anything is signed. */
export const COUNCIL_CODE_HASH = '0x4f4b3bed84f524cc5162457e1ed5233b5527807945185a94a40a640bebf2c591';

const COUNCIL_ABI = [
  {
    type: 'function',
    name: 'getVoter',
    stateMutability: 'view',
    inputs: [{ name: '_account', type: 'address' }],
    outputs: [
      {
        name: 'voter',
        type: 'tuple',
        components: [
          { name: 'account', type: 'address' },
          { name: 'votingPower', type: 'uint96' },
          {
            name: 'votes',
            type: 'tuple[]',
            components: [
              { name: 'recipientId', type: 'uint160' },
              { name: 'amount', type: 'uint96' },
            ],
          },
        ],
      },
    ],
  },
  { type: 'function', name: 'recipientIdByAddress', stateMutability: 'view', inputs: [{ name: '', type: 'address' }], outputs: [{ name: '', type: 'uint160' }] },
  { type: 'function', name: 'maxVotingSpread', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint8' }] },
  { type: 'function', name: 'recipientById', stateMutability: 'view', inputs: [{ name: '', type: 'uint160' }], outputs: [{ name: '', type: 'address' }] },
  {
    type: 'function',
    name: 'vote',
    stateMutability: 'nonpayable',
    inputs: [
      {
        name: '_votes',
        type: 'tuple[]',
        components: [
          { name: 'recipient', type: 'address' },
          { name: 'amount', type: 'uint96' },
        ],
      },
    ],
    outputs: [],
  },
] as const;

export type Eip1193 = { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> };

// --- reading the ballot ---------------------------------------------------------------------------------------

export interface Ballot {
  /** The wallet has been given voting points in this council */
  registered: boolean;
  /** Points the wallet has in all */
  power: number;
  /** Points already given to any project */
  allocated: number;
  /** Points already given to GoodCash */
  mine: number;
  /** Points already given to GoodBuildIt */
  partnerMine: number;
  /** GoodBuildIt is an active project in the council (otherwise every point goes to GoodCash) */
  partnerActive: boolean;
  /** Points still free to give */
  available: number;
  /** GoodCash is an active project in the council */
  active: boolean;
  /** The most projects one voter may support at once. 0 means no limit. */
  spread: number;
  /** How many projects this wallet supports now */
  projects: number;
}

type ReadClient = {
  readContract: (a: never) => Promise<unknown>;
};

const read = <T>(client: ReadClient, functionName: string, args: unknown[], blockNumber?: bigint): Promise<T> =>
  (client.readContract as (a: unknown) => Promise<T>)({ address: VOTE_COUNCIL, abi: COUNCIL_ABI, functionName, args, ...(blockNumber ? { blockNumber } : {}) });

export function publicClient() {
  return createPublicClient({ chain: celo, transport: http(CELO_RPC_URL), pollingInterval: 1000 });
}

/** What the wallet has, what it has given and what is left, read from the council itself. Throws when the chain cannot be read. */
export async function readBallot(wallet: string, client: ReadClient = publicClient(), blockNumber?: bigint): Promise<Ballot> {
  const [recipientId, partnerId, voter, spread] = await Promise.all([
    read<bigint>(client, 'recipientIdByAddress', [GOODCASH_RECIPIENT], blockNumber),
    read<bigint>(client, 'recipientIdByAddress', [GOODBUILDIT_RECIPIENT], blockNumber),
    read<{ votingPower: bigint; votes: ReadonlyArray<{ recipientId: bigint; amount: bigint }> }>(client, 'getVoter', [wallet], blockNumber),
    read<number>(client, 'maxVotingSpread', [], blockNumber),
  ]);
  const power = Number(voter.votingPower);
  // Points left on a project the council has since removed (GoodCash's old project 11 after its key was stolen) still
  // show in the voter's list, but the council no longer counts them: they are free to give again. A removed project
  // reads as the zero address.
  const listed = voter.votes.filter((v) => v.amount > 0n);
  const stillThere = await Promise.all(
    listed.map(async (v) => {
      const a = await read<unknown>(client, 'recipientById', [v.recipientId], blockNumber);
      return !(typeof a === 'string' && /^0x0{40}$/i.test(a));
    }),
  );
  const given = listed.filter((_, i) => stillThere[i]);
  const allocated = given.reduce((n, v) => n + Number(v.amount), 0);
  const mine = recipientId === 0n ? 0 : Number(given.find((v) => v.recipientId === recipientId)?.amount ?? 0n);
  const partnerMine = partnerId === 0n ? 0 : Number(given.find((v) => v.recipientId === partnerId)?.amount ?? 0n);
  return {
    registered: power > 0,
    power,
    allocated,
    mine,
    partnerMine,
    partnerActive: partnerId !== 0n,
    available: Math.max(0, power - allocated),
    active: recipientId !== 0n,
    spread: Number(spread),
    projects: given.length,
  };
}

/** Throws 'COUNCIL_CHANGED' unless the council's code is exactly the contract checked when this was written. */
export async function checkCouncilCode(client: { getCode: (a: { address: Address }) => Promise<`0x${string}` | undefined> } = publicClient(), expected: string = COUNCIL_CODE_HASH): Promise<void> {
  const code = await client.getCode({ address: VOTE_COUNCIL });
  if (!code || code === '0x' || keccak256(code) !== expected) throw new Error('COUNCIL_CHANGED');
}

// --- GoodDollar verification -----------------------------------------------------------------------------------

/** GoodDollar's Identity contract on Celo (GoodProtocol releases/deployment.json, "production-celo") */
export const GOODDOLLAR_IDENTITY: Address = '0xC361A6E67822a0EDc17D899227dd9FC50BD62F42';

const IDENTITY_ABI = [
  { type: 'function', name: 'getWhitelistedRoot', stateMutability: 'view', inputs: [{ name: 'account', type: 'address' }], outputs: [{ name: '', type: 'address' }] },
] as const;

const ZERO = '0x0000000000000000000000000000000000000000';

/**
 * Is this wallet verified with GoodDollar? GoodDollar answers with the person's main wallet, or zero when the wallet
 * is not verified. A wallet connected to a verified person counts too. Throws when the chain cannot be read, so a
 * failed check is never mistaken for "not verified".
 */
export async function readVerified(wallet: string, client: ReadClient = publicClient()): Promise<boolean> {
  const root = await (client.readContract as (a: unknown) => Promise<string>)({ address: GOODDOLLAR_IDENTITY, abi: IDENTITY_ABI, functionName: 'getWhitelistedRoot', args: [wallet] });
  return typeof root === 'string' && root.toLowerCase() !== ZERO;
}

// --- working out the vote --------------------------------------------------------------------------------------

/** The totals one vote sets. The contract SETS each project's total, it does not add, so these are totals, not shares. */
export interface VoteTotals {
  /** GoodCash's points after this vote */
  newTotal: number;
  /** GoodBuildIt's points after this vote, or null when the vote leaves GoodBuildIt alone */
  partnerTotal: number | null;
}

/**
 * Votes are shared 50/50 with GoodBuildIt (paused on 4 Dec 2026, turned back on the same day by the founder; turned off
 * again on 16 Dec 2026; turned back on 26 Dec 2026 by the founder, with no change to any screen).
 * Set to false to send every point to GoodCash; the split code and its tests are kept either way.
 */
export const SHARE_WITH_GOODBUILDIT = true;

export type VotePlan =
  | ({ ok: true; /** The same vote with every point to GoodCash, used if the shared vote would be refused */ alone: VoteTotals } & VoteTotals)
  | { ok: false; reason: 'not_active' | 'not_registered' | 'no_points' | 'too_many' | 'too_many_projects' | 'bad_amount' };

/**
 * Half the points (rounded down) to GoodBuildIt, the rest to GoodCash. Everything goes to GoodCash when GoodBuildIt is
 * not active, when only one point is given, or when the voter's project limit leaves room for one new project only.
 * While SHARE_WITH_GOODBUILDIT is false, every point goes to GoodCash.
 */
export function planVote(ballot: Ballot, points: number, shareWithGoodBuildIt: boolean = SHARE_WITH_GOODBUILDIT): VotePlan {
  if (!ballot.active) return { ok: false, reason: 'not_active' };
  if (!ballot.registered) return { ok: false, reason: 'not_registered' };
  if (!Number.isInteger(points) || points < 1) return { ok: false, reason: 'bad_amount' };
  if (ballot.available < 1) return { ok: false, reason: 'no_points' };
  if (points > ballot.available) return { ok: false, reason: 'too_many' };
  // A voter may be limited in how many projects they support; a first vote for a project adds one
  const room = (added: number) => ballot.spread === 0 || ballot.projects + added <= ballot.spread;
  const gcNew = ballot.mine === 0 ? 1 : 0;
  const gbNew = ballot.partnerMine === 0 ? 1 : 0;
  if (!room(gcNew)) return { ok: false, reason: 'too_many_projects' };
  const alone: VoteTotals = { newTotal: ballot.mine + points, partnerTotal: null };
  const share = shareWithGoodBuildIt && ballot.partnerActive && points >= 2 && room(gcNew + gbNew) ? Math.floor(points / 2) : 0;
  // Other projects are never touched: only GoodCash's and GoodBuildIt's own totals are sent
  if (share === 0) return { ok: true, ...alone, alone };
  return { ok: true, newTotal: ballot.mine + points - share, partnerTotal: ballot.partnerMine + share, alone };
}

/** The exact transaction: set GoodCash's total, and GoodBuildIt's when it shares the vote. Nothing else is ever sent. */
export function voteData(t: VoteTotals): `0x${string}` {
  const votes = [{ recipient: GOODCASH_RECIPIENT, amount: BigInt(t.newTotal) }];
  if (t.partnerTotal !== null) votes.push({ recipient: GOODBUILDIT_RECIPIENT, amount: BigInt(t.partnerTotal) });
  return encodeFunctionData({ abi: COUNCIL_ABI, functionName: 'vote', args: [votes] });
}

// --- the network fee -------------------------------------------------------------------------------------------

export interface VoteFee {
  gas: bigint;
  feeCelo: number;
  /** What the wallet must hold: the fee with room for the price to move */
  needCelo: number;
  haveCelo: number;
  enough: boolean;
}

type FeeClient = {
  estimateGas: (a: { account: Address; to: Address; data: `0x${string}` }) => Promise<bigint>;
  getGasPrice: () => Promise<bigint>;
  getBalance: (a: { address: Address }) => Promise<bigint>;
};

/** The fee headroom: wallets set a limit above today's price. */
const GAS_NUM = 13n; // 30% more gas than estimated
const GAS_DEN = 10n;
const PRICE_NUM = 3n; // and 50% more than today's price
const PRICE_DEN = 2n;

/** Simulates the exact vote. It throws when the contract would refuse it, so a vote that would fail is never offered. */
export async function estimateVoteFee(wallet: string, totals: VoteTotals, client: FeeClient = publicClient() as unknown as FeeClient): Promise<VoteFee> {
  const [estimate, price, balance] = await Promise.all([
    client.estimateGas({ account: wallet as Address, to: VOTE_COUNCIL, data: voteData(totals) }),
    client.getGasPrice(),
    client.getBalance({ address: wallet as Address }),
  ]);
  const gas = (estimate * GAS_NUM) / GAS_DEN;
  const need = (gas * price * PRICE_NUM) / PRICE_DEN;
  const toCelo = (w: bigint) => Number(w) / 1e18;
  return { gas, feeCelo: toCelo(estimate * price), needCelo: toCelo(need), haveCelo: toCelo(balance), enough: balance >= need };
}

/**
 * The fee for the shared vote. If the council would refuse it, the same points all to GoodCash instead, so a problem
 * with sharing never stops someone voting. Returns the vote that was checked: send exactly that one.
 */
export async function estimateBestVote(wallet: string, plan: VoteTotals & { alone: VoteTotals }, client: FeeClient = publicClient() as unknown as FeeClient): Promise<{ fee: VoteFee; totals: VoteTotals }> {
  const shared: VoteTotals = { newTotal: plan.newTotal, partnerTotal: plan.partnerTotal };
  if (shared.partnerTotal === null) return { fee: await estimateVoteFee(wallet, shared, client), totals: shared };
  try {
    return { fee: await estimateVoteFee(wallet, shared, client), totals: shared };
  } catch {
    return { fee: await estimateVoteFee(wallet, plan.alone, client), totals: plan.alone };
  }
}

// --- turning voting on -----------------------------------------------------------------------------------------

/** The text the customer signs. It must match Flow State's own format exactly (checked against their service). */
export function buildClaimMessage(address: string, issuedAt: number): string {
  const issuedAtSecond = Math.floor(issuedAt / 1000) * 1000;
  const timestamp = new Date(issuedAtSecond).toISOString().replace(/\.\d{3}Z$/, 'Z');
  return [
    'Claim voting rights in this Flow Council.',
    '',
    `Council: ${VOTE_COUNCIL.toLowerCase()}`,
    `Chain: ${VOTE_CHAIN_ID}`,
    `Wallet: ${address.toLowerCase()}`,
    `Issued at: ${timestamp}`,
  ].join('\n');
}

export type RegisterOutcome = 'registered' | 'not_verified' | 'other_wallet' | 'busy' | 'error';

/** Ask the customer to sign the readable message (no cost, no transaction), then have Flow State register the wallet. */
export interface SignedProof {
  signature: `0x${string}`;
  issuedAt: number;
}

/** `keep` receives the signed message, so the network fee request can reuse it and the customer signs only once. */
export async function registerVoter(wallet: string, provider: Eip1193 | null = getWalletProvider(), fetchImpl: typeof fetch = fetch, keep?: { current: SignedProof | null }): Promise<RegisterOutcome> {
  if (!provider) throw new Error('NO_WALLET');
  await assertSameAccount(provider, wallet);
  const issuedAt = Date.now();
  const walletClient = createWalletClient({ chain: celo, transport: custom(provider) });
  const signature = await walletClient.signMessage({ account: wallet as Address, message: buildClaimMessage(wallet, issuedAt) });
  if (keep) keep.current = { signature, issuedAt };
  let res: Response;
  try {
    res = await fetchImpl(`${ORDERS_API_BASE}/vote/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address: wallet, issuedAt, signature }),
    });
  } catch {
    return 'error';
  }
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; reason?: string };
  if (data.ok === true) return 'registered';
  if (data.reason === 'not_verified' || data.reason === 'other_wallet' || data.reason === 'busy') return data.reason;
  return 'error';
}

// --- the network fee from GoodCash (the vote gas tank) ----------------------------------------------------------

/** The text the customer signs to ask for the fee. It must match the one in services/orders/src/voteTank.ts exactly. */
export function buildFeeMessage(address: string, issuedAt: number): string {
  const issuedAtSecond = Math.floor(issuedAt / 1000) * 1000;
  const timestamp = new Date(issuedAtSecond).toISOString().replace(/\.\d{3}Z$/, 'Z');
  return ['Ask GoodCash for the small network fee needed to vote.', '', `Chain: ${VOTE_CHAIN_ID}`, `Wallet: ${address.toLowerCase()}`, `Issued at: ${timestamp}`].join('\n');
}

export type FeeGiftOutcome = 'sent' | 'enough' | 'off' | 'not_verified' | 'already' | 'empty' | 'busy' | 'error';

/**
 * Ask GoodCash to send the small network fee for the vote. One free signature proves the wallet is theirs; GoodCash
 * checks GoodDollar verification, sends a little CELO once per person, and the app then waits for it to arrive.
 */
export async function askForVoteFee(wallet: string, provider: Eip1193 | null = getWalletProvider(), fetchImpl: typeof fetch = fetch, proof?: SignedProof | null): Promise<FeeGiftOutcome> {
  if (!provider) throw new Error('NO_WALLET');
  await assertSameAccount(provider, wallet);
  // A first-time voter has just signed the voting message: reuse it while it is fresh, so they are not asked twice
  const reuse = !!proof && Date.now() - proof.issuedAt < 4 * 60 * 1000;
  let issuedAt = reuse ? proof!.issuedAt : Date.now();
  let signature = reuse ? proof!.signature : undefined;
  if (!signature) {
    const walletClient = createWalletClient({ chain: celo, transport: custom(provider) });
    signature = await walletClient.signMessage({ account: wallet as Address, message: buildFeeMessage(wallet, issuedAt) });
  }
  let res: Response;
  try {
    res = await fetchImpl(`${ORDERS_API_BASE}/vote/tank`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ address: wallet, issuedAt, signature, ...(reuse ? { kind: 'claim' } : {}) }) });
  } catch {
    return 'error';
  }
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; status?: string; reason?: string };
  if (data.ok === true && (data.status === 'sent' || data.status === 'enough')) return data.status;
  if (data.reason === 'off' || data.reason === 'not_verified' || data.reason === 'already' || data.reason === 'empty' || data.reason === 'busy') return data.reason;
  return 'error';
}

/** Wait until the wallet holds enough CELO for the vote, up to about 40 seconds. */
export async function waitForFee(wallet: string, needCelo: number, client: Pick<ReturnType<typeof publicClient>, 'getBalance'> = publicClient(), tries = 20, pauseMs = 2000): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    const have = await client.getBalance({ address: wallet as Address }).catch(() => 0n);
    if (Number(have) / 1e18 >= needCelo) return true;
    await new Promise((r) => setTimeout(r, pauseMs));
  }
  return false;
}

async function assertSameAccount(provider: Eip1193, wallet: string): Promise<void> {
  const accounts = ((await provider.request({ method: 'eth_accounts' })) as string[] | undefined) ?? [];
  if (!accounts.some((a) => a.toLowerCase() === wallet.toLowerCase())) throw new Error('WRONG_ACCOUNT');
}

// --- casting the vote ------------------------------------------------------------------------------------------

export interface PendingVote extends VoteTotals {
  hash: `0x${string}`;
  at: number;
}

const pendingKey = (wallet: string) => `goodcash_vote_pending_${wallet.toLowerCase()}`;

export function loadPendingVote(wallet: string): PendingVote | null {
  try {
    const v = JSON.parse(localStorage.getItem(pendingKey(wallet)) ?? 'null') as (Omit<PendingVote, 'partnerTotal'> & { partnerTotal?: unknown }) | null;
    if (!v || !/^0x[0-9a-fA-F]{64}$/.test(v.hash) || !Number.isInteger(v.newTotal)) return null;
    // A vote saved before sharing began has no partner total: it only set GoodCash's
    const partnerTotal = Number.isInteger(v.partnerTotal) ? (v.partnerTotal as number) : null;
    return { hash: v.hash, newTotal: v.newTotal, partnerTotal, at: v.at };
  } catch {
    return null;
  }
}

export function savePendingVote(wallet: string, v: PendingVote | null): void {
  try {
    if (v) localStorage.setItem(pendingKey(wallet), JSON.stringify(v));
    else localStorage.removeItem(pendingKey(wallet));
  } catch {
    // Storage can be blocked. The vote still works; it just cannot be picked up again after closing.
  }
}

export type VoteOutcome = { status: 'done'; ballot: Ballot } | { status: 'failed' } | { status: 'unclear' };

/** Wait for a sent vote, then confirm from the council itself that GoodCash (and GoodBuildIt, when shared) now have the points. */
export async function confirmVote(hash: `0x${string}`, totals: VoteTotals, wallet: string, client = publicClient()): Promise<VoteOutcome> {
  let receipt;
  try {
    receipt = await client.waitForTransactionReceipt({ hash, confirmations: 3, timeout: 150_000 });
  } catch {
    return { status: 'unclear' }; // not seen yet: the wallet may still be sending it. Never send it again on its own.
  }
  if (receipt.status !== 'success') return { status: 'failed' };
  const ballot = await readBallot(wallet, client as unknown as ReadClient, receipt.blockNumber);
  const partnerOk = totals.partnerTotal === null || ballot.partnerMine === totals.partnerTotal;
  return ballot.mine === totals.newTotal && partnerOk ? { status: 'done', ballot } : { status: 'unclear' };
}

/** Send the vote from the customer's own wallet. The wallet asks them to approve; nothing happens without that. */
export async function sendVote(wallet: string, totals: VoteTotals, gas: bigint, provider: Eip1193 | null = getWalletProvider()): Promise<`0x${string}`> {
  if (!provider) throw new Error('NO_WALLET');
  await assertSameAccount(provider, wallet);
  await ensureCeloChain(provider);
  const walletClient = createWalletClient({ chain: celo, transport: custom(provider) });
  const hash = await walletClient.sendTransaction({ account: wallet as Address, chain: celo, to: VOTE_COUNCIL, data: voteData(totals), gas });
  savePendingVote(wallet, { hash, newTotal: totals.newTotal, partnerTotal: totals.partnerTotal, at: Date.now() });
  return hash;
}

// --- plain words -----------------------------------------------------------------------------------------------

/** What a customer reads when something goes wrong. Details never reach them. */
export function friendlyVoteError(err: unknown): string {
  const e = err as { name?: string; message?: string; shortMessage?: string; code?: number; cause?: { code?: number; name?: string } } | null;
  const raw = `${e?.name ?? ''} ${e?.cause?.name ?? ''} ${e?.shortMessage ?? ''} ${e?.message ?? ''}`;
  if (e?.message === 'WRONG_ACCOUNT') return 'Your wallet has a different account open. Switch to the one GoodCash shows.';
  if (e?.message === 'COUNCIL_CHANGED') return 'Voting is paused while we check a change to the voting contract. Nothing was sent.';
  if (e?.message === 'NO_WALLET') return 'Your wallet is not connected. Reconnect it, then try again.';
  if (e?.code === 4001 || e?.cause?.code === 4001 || /user rejected|user denied|rejected the request|cancel/i.test(raw)) return 'You cancelled in your wallet. Nothing was sent. Tap to try again.';
  if (/insufficient funds|not enough/i.test(raw)) return 'Your wallet needs a little CELO to pay the network fee. Nothing was sent.';
  return 'Something went wrong. Nothing was taken and your G$ is safe. Please try again.';
}
