import { createPublicClient, http } from 'viem';
import { celo } from 'viem/chains';
import { fetchLiveChainState as coreFetchLiveChainState, type EthCall } from '@goodcash/core/chain';
import { LIVE_QUOTES, MIN_G_FOR_PRICE, setLivePrice } from './livePrice';
import { getNetQuote, type QuoteChainState, type QuoteResult } from './quote';
import { CELO_RPC_URL } from './router';

export { LIVE_QUOTES };

const client = createPublicClient({ chain: celo, transport: http(CELO_RPC_URL) });

/** One plain eth_call. The price reads and maths are shared with the server and the partner SDK (@goodcash/core). */
const ethCall: EthCall = async (to, data) => {
  const { data: out } = await client.call({ to, data });
  if (!out) throw new Error('Empty result');
  return out;
};

/** Read the real reserve and Uniswap prices for this exact amount. Throws if either read fails. */
export function fetchLiveChainState(amountG: bigint): Promise<QuoteChainState> {
  return coreFetchLiveChainState(amountG, ethCall);
}

/** A quote built from live on-chain prices. Its price is shared with every other screen. */
export async function getLiveNetQuote(amountG: bigint, ngnPerUsdt?: number): Promise<QuoteResult> {
  const chainState = await fetchLiveChainState(amountG);
  if (amountG >= MIN_G_FOR_PRICE) setLivePrice(chainState);
  return getNetQuote({ amountIn: amountG, route: 'reserve', chainState, ngnPerUsdt });
}

/** Read today's price for a balance, for the screens that only show what it is worth. Keeps the last price on failure. */
export async function refreshLivePrice(balanceG: number): Promise<void> {
  if (!LIVE_QUOTES) return;
  const g = BigInt(Math.max(5000, Math.floor(balanceG) || 0)) * 10n ** 18n;
  await getLiveNetQuote(g).catch(() => undefined);
}
