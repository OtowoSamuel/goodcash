// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const SRC = readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/widget.js'), 'utf8');
const WIDGET = 'https://pay.goodcash.xyz';
const KEY = 'gc_pk_test_' + 'a'.repeat(32);
const WALLET = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';

type Win = Window & { GoodCash: { open: (o: Record<string, unknown>) => { close: () => void } } };
const g = () => window as unknown as Win;

describe('widget.js: a top-up from the partner page', () => {
  let child: { closed: boolean; close: () => void; postMessage: ReturnType<typeof vi.fn> };
  let opened: string;

  beforeEach(() => {
    delete (window as unknown as { GoodCash?: unknown }).GoodCash;
    child = { closed: false, close: () => undefined, postMessage: vi.fn() };
    window.open = vi.fn((u: string) => ((opened = u), child)) as never;
    new Function(SRC)();
  });

  it('passes the app\'s wallet so no connect step is shown, and never asks for a signature', () => {
    g().GoodCash.open({ publishableKey: KEY, flow: 'topup', wallet: WALLET });
    const q = new URL(opened).searchParams;
    expect([q.get('flow'), q.get('wallet'), q.get('bridge'), q.get('typed')]).toEqual(['topup', WALLET, '1', null]);
  });

  it('an older set-up that still passes a signer or signTypedData gets the same: nothing is signed', async () => {
    const request = vi.fn();
    const signTypedData = vi.fn();
    g().GoodCash.open({ publishableKey: KEY, flow: 'topup', wallet: WALLET, signer: { request }, signTypedData });
    expect(new URL(opened).searchParams.get('typed')).toBeNull();
    // Even if something asked for the old USDC signature, the page would not answer it
    const ev = new MessageEvent('message', { data: { source: 'goodcash', type: 'sign_typed_data_request', id: 'r1', typedData: {} }, origin: WIDGET });
    Object.defineProperty(ev, 'source', { value: child });
    window.dispatchEvent(ev);
    await new Promise((r) => setTimeout(r, 20));
    expect(request).not.toHaveBeenCalled();
    expect(signTypedData).not.toHaveBeenCalled();
    expect(child.postMessage).not.toHaveBeenCalled();
  });

  it('tells the widget which wallet it passed, only to the widget window it opened (security audit 22 Dec 2026)', () => {
    g().GoodCash.open({ publishableKey: KEY, flow: 'topup', wallet: WALLET });
    const ask = (origin: string, from: unknown) => {
      const ev = new MessageEvent('message', { data: { source: 'goodcash', type: 'hello', nonce: 'n1' }, origin });
      Object.defineProperty(ev, 'source', { value: from });
      window.dispatchEvent(ev);
    };
    ask('https://evil.example', child);
    ask(WIDGET, { postMessage: vi.fn() });
    expect(child.postMessage).not.toHaveBeenCalled();
    ask(WIDGET, child);
    expect(child.postMessage).toHaveBeenCalledWith({ source: 'goodcash-host', type: 'hello', nonce: 'n1', wallet: WALLET }, WIDGET);
  });

  it('says which version this is', () => {
    expect((g().GoodCash as unknown as { version: string }).version).toBe('0.4.0');
  });
});
