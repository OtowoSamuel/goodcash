// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { walletConnectInitOptions } from './walletConnect';

describe('wallet app connection', () => {
  it('asks for Celo as optional, so wallets that do not list it can still connect', () => {
    const o = walletConnectInitOptions('pid', 'https://goodcash.xyz', 'https://forno.celo.org');
    // Base too: adding G$ or CELO signs once on Base, and a wallet app refuses any chain not in the connection
    expect(o.optionalChains).toEqual([42220, 8453]);
    expect((o as Record<string, unknown>).chains).toBeUndefined();
    expect(o.rpcMap[42220]).toBe('https://forno.celo.org');
  });
});

import { goodWalletLink } from './walletConnect';

describe('GoodWallet link', () => {
  it('carries the WalletConnect code so GoodWallet opens its connect screen with it', () => {
    const wc = 'wc:7f6e@2?relay-protocol=irn&symKey=abc123';
    const link = goodWalletLink(wc);
    expect(link.startsWith('https://wallet.gooddollar.org/?uri=')).toBe(true);
    // GoodWallet decodes the link and looks for wc:<topic>@<version> (GoodDAPP AppSwitch)
    expect(decodeURIComponent(link).match(/wc:[\w\d]+@?\d+.*/)?.[0]).toBe(wc);
  });
});

import { friendlyConnectError } from './router';

describe('GoodWallet when the network cannot reach WalletConnect', () => {
  it('shows the plain message instead of a generic error', () => {
    const msg = "We couldn't reach WalletConnect from this internet connection, so GoodWallet could not open. Try mobile data or another Wi-Fi, then try again.";
    expect(friendlyConnectError(new Error(msg))).toBe(msg);
  });
});
