import { describe, expect, it } from 'vitest';
import { checkDepositQuote, depositQuoteBody, depositStateFrom, getDepositAddress } from './depositAddress';

const WALLET = '0x6669f2fadac4f46f1fc0fca98456fd067c6c5b85';
const DEP = '0x856533b33e4526ca3df3b4df4205955056d9d3f0';
const RID = '0x' + '12'.repeat(32);
const G = '0x62b8b11039fcfe5ab0c56e502b1c372a3d2a9c7a';

function quote(over: Record<string, unknown> = {}) {
  return {
    requestId: RID,
    steps: [{ id: 'deposit', kind: 'transaction', depositAddress: { address: DEP, type: 'strict' } }],
    details: {
      sender: WALLET,
      recipient: WALLET,
      currencyIn: { currency: { chainId: 8453, address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' }, amount: '3000000' },
      currencyOut: { currency: { chainId: 42220, address: G }, amount: '26000000000000000000000' },
    },
    ...over,
  };
}

describe('Add G$ deposit address', () => {
  it('asks for a one-time address that delivers and refunds only to the customer', () => {
    expect(depositQuoteBody(WALLET, 'g', 3_000_000n)).toMatchObject({
      user: WALLET,
      recipient: WALLET,
      refundTo: WALLET,
      useDepositAddress: true,
      strict: true,
      tradeType: 'EXACT_INPUT',
      originChainId: 8453,
      destinationChainId: 42220,
      destinationCurrency: G,
      amount: '3000000',
    });
  });

  it('accepts a matching answer', () => {
    expect(checkDepositQuote(quote(), { wallet: WALLET, asset: 'g' })).toEqual({ address: DEP, requestId: RID, amountOut: 26000000000000000000000n });
  });

  it('refuses anything that could send the money elsewhere', () => {
    const d = quote().details;
    const bad = [
      quote({ details: { ...d, recipient: '0x' + '9'.repeat(40) } }),
      quote({ details: { ...d, currencyOut: { currency: { chainId: 42220, address: '0x' + '0'.repeat(40) }, amount: '1' } } }),
      quote({ details: { ...d, currencyIn: { currency: { chainId: 1, address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' } } } }),
      quote({ steps: [{ depositAddress: { address: DEP, type: 'open' } }] }),
      quote({ steps: [{ depositAddress: { address: WALLET, type: 'strict' } }] }),
      quote({ steps: [{ id: 'deposit' }] }),
      quote({ steps: [{ depositAddress: { address: DEP } }, { id: 'more' }] }),
      quote({ requestId: 'nope' }),
    ];
    for (const q of bad) expect(() => checkDepositQuote(q, { wallet: WALLET, asset: 'g' })).toThrow();
  });

  it('sends the API key and throws on a refusal', async () => {
    let seen: RequestInit | undefined;
    const ok = (async (_u: string, init: RequestInit) => {
      seen = init;
      return new Response(JSON.stringify(quote()), { status: 200 });
    }) as unknown as typeof fetch;
    await expect(getDepositAddress({ RELAY_API_KEY: 'k' }, { wallet: WALLET, asset: 'g', amountUsdc: 3_000_000n }, ok)).resolves.toMatchObject({ address: DEP });
    expect((seen?.headers as Record<string, string>)['x-api-key']).toBe('k');
    const no = (async () => new Response(JSON.stringify({ errorCode: 'UNAUTHORIZED' }), { status: 401 })) as unknown as typeof fetch;
    await expect(getDepositAddress({}, { wallet: WALLET, asset: 'g', amountUsdc: 3_000_000n }, no)).rejects.toThrow(/401/);
  });

  it('follows the order by its deposit address', () => {
    const celoTx = '0x' + 'ab'.repeat(32);
    const baseTx = '0x' + 'cd'.repeat(32);
    expect(depositStateFrom({ requests: [] }, DEP)).toEqual({ state: 'waiting' });
    expect(depositStateFrom({ requests: [{ status: 'pending', depositAddress: { address: DEP } }] }, DEP)).toEqual({ state: 'working' });
    expect(
      depositStateFrom({ requests: [{ status: 'success', depositAddress: { address: DEP }, data: { outTxs: [{ hash: celoTx, chainId: 42220 }] } }] }, DEP)
    ).toEqual({ state: 'done', txHash: celoTx });
    expect(
      depositStateFrom({ requests: [{ status: 'refund', depositAddress: { address: DEP }, data: { outTxs: [{ hash: baseTx, chainId: 8453 }] } }] }, DEP)
    ).toEqual({ state: 'refund', txHash: baseTx });
    // The quote-time request was replaced by a new one that is still running: not a refund
    expect(
      depositStateFrom(
        { requests: [{ status: 'refund', supersededByRequestId: RID, depositAddress: { address: DEP } }, { status: 'pending', depositAddress: { address: DEP } }] },
        DEP
      )
    ).toEqual({ state: 'working' });
    // Another address's request is ignored
    expect(depositStateFrom({ requests: [{ status: 'success', depositAddress: { address: '0x' + '1'.repeat(40) } }] }, DEP)).toEqual({ state: 'waiting' });
  });
});
