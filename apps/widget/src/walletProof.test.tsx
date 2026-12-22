import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { confirmHostWallet } from './bridge';
import { WalletCard } from './topup/WalletCard';

// Security audit 22 Dec 2026: a fake page could open the widget with its own wallet in the link.
const W = '0x1111111111111111111111111111111111111111';
const HOST = 'https://gooddrops.xyz';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function fakeOpener(answer: (msg: { nonce: string }) => { origin: string; data: unknown; sameWindow?: boolean } | null) {
  const opener = {
    postMessage: (msg: { nonce: string }, target: string) => {
      expect(target).toBe(HOST); // never "*"
      const a = answer(msg);
      if (!a) return;
      setTimeout(() => window.dispatchEvent(new MessageEvent('message', { origin: a.origin, data: a.data, source: (a.sameWindow === false ? {} : opener) as never })), 0);
    },
  };
  Object.defineProperty(window, 'opener', { value: opener, configurable: true });
  return opener;
}

describe('the partner page confirms the wallet it passed', () => {
  it('true only for an answer from the opener, from the partner origin, with our code and the same wallet', async () => {
    fakeOpener((m) => ({ origin: HOST, data: { source: 'goodcash-host', type: 'hello', nonce: m.nonce, wallet: W.toUpperCase().replace('0X', '0x') } }));
    expect(await confirmHostWallet(HOST, W, 500)).toBe(true);
  });
  it('false for another wallet, another origin, another window, a wrong code, or no answer', async () => {
    fakeOpener((m) => ({ origin: HOST, data: { source: 'goodcash-host', type: 'hello', nonce: m.nonce, wallet: '0x2222222222222222222222222222222222222222' } }));
    expect(await confirmHostWallet(HOST, W, 200)).toBe(false);
    fakeOpener((m) => ({ origin: 'https://evil.example', data: { source: 'goodcash-host', type: 'hello', nonce: m.nonce, wallet: W } }));
    expect(await confirmHostWallet(HOST, W, 200)).toBe(false);
    fakeOpener((m) => ({ origin: HOST, data: { source: 'goodcash-host', type: 'hello', nonce: m.nonce, wallet: W }, sameWindow: false }));
    expect(await confirmHostWallet(HOST, W, 200)).toBe(false);
    fakeOpener(() => ({ origin: HOST, data: { source: 'goodcash-host', type: 'hello', nonce: 'guess', wallet: W } }));
    expect(await confirmHostWallet(HOST, W, 200)).toBe(false);
    fakeOpener(() => null);
    expect(await confirmHostWallet(HOST, W, 200)).toBe(false);
  });
});

describe('the card that shows where the G$ goes', () => {
  const lookup = (body: unknown, status = 200) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));

  it('a partner-confirmed wallet with no GoodCash profile: "Your GoodDrops wallet", no warning, no tap', async () => {
    lookup({ error: 'not_found' }, 404);
    render(<WalletCard wallet={W} apiBase="https://api" what="G$" source="proven" partnerName="GoodDrops" confirmed={false} onConfirm={() => {}} />);
    expect(await screen.findByText('Your GoodDrops wallet')).toBeTruthy();
    expect(screen.getByText('0x1111…1111')).toBeTruthy();
    expect(screen.queryByText(/new to GoodCash/)).toBeNull();
    expect(screen.queryByLabelText('This is my wallet')).toBeNull();
  });

  it('a wallet with a profile shows its @name', async () => {
    lookup({ name: 'proudsun27', avatar: 3, wallet: W });
    render(<WalletCard wallet={W} apiBase="https://api" what="G$" source="proven" partnerName="GoodDrops" confirmed={false} onConfirm={() => {}} />);
    expect(await screen.findByText('@proudsun27')).toBeTruthy();
  });

  it('a wallet only written in the link: warning and the tap', async () => {
    lookup({ error: 'not_found' }, 404);
    render(<WalletCard wallet={W} apiBase="https://api" what="G$" source="link" partnerName="GoodDrops" confirmed={false} onConfirm={() => {}} />);
    expect(await screen.findByText(/new to GoodCash/)).toBeTruthy();
    expect(screen.getByText('Wallet')).toBeTruthy();
    expect(screen.getByLabelText('This is my wallet')).toBeTruthy();
  });
});
