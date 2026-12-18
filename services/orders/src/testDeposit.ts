/** Test helper: a valid Relay one-time deposit address answer for whatever wallet and asset the Worker asks about. */
export const TEST_DEPOSIT = '0x856533b33e4526ca3df3b4df4205955056d9d3f0';

export function fakeDeposit(url: string, init?: RequestInit, opts: { requests?: unknown[] } = {}): Response | null {
  if (url === 'https://api.relay.link/quote/v2') {
    const b = JSON.parse(String(init?.body)) as { useDepositAddress?: boolean; recipient: string; destinationCurrency: string; amount: string };
    if (!b.useDepositAddress) return null;
    return Response.json({
      requestId: '0x' + '12'.repeat(32),
      steps: [{ id: 'deposit', depositAddress: { address: TEST_DEPOSIT, type: 'strict' } }],
      details: {
        recipient: b.recipient,
        currencyIn: { currency: { chainId: 8453, address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' }, amount: b.amount },
        currencyOut: { currency: { chainId: 42220, address: b.destinationCurrency }, amount: '30000000000000000000000' },
      },
    });
  }
  if (url.startsWith('https://api.relay.link/requests/v3?')) return Response.json({ requests: opts.requests ?? [] });
  return null;
}
