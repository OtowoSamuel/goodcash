import { CELO_RPC_URL, setActiveProvider } from './router';

type WcProvider = {
  accounts: string[];
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
  on: (event: string, cb: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, cb: (...args: unknown[]) => void) => void;
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  session?: unknown;
};

const PROJECT_ID: string | undefined =
  typeof import.meta !== 'undefined'
    ? (import.meta as { env?: { VITE_WALLETCONNECT_PROJECT_ID?: string } }).env?.VITE_WALLETCONNECT_PROJECT_ID
    : undefined;

export const WALLETCONNECT_ENABLED = Boolean(PROJECT_ID && PROJECT_ID.trim());

let provider: WcProvider | null = null;

/**
 * What we ask the WalletConnect library for. Celo is OPTIONAL, not required. A required chain makes any wallet that
 * does not list Celo refuse the connection outright ("connection rejected"). With it optional, every wallet can
 * connect, and the app switches to Celo (or says clearly that the wallet does not support it) right before a payment.
 */
export function walletConnectInitOptions(projectId: string, origin: string, rpcUrl: string) {
  return {
    projectId,
    optionalChains: [42220, 8453],
    showQrModal: true,
    rpcMap: { 42220: rpcUrl, 8453: 'https://mainnet.base.org' },
    metadata: {
      name: 'GoodCash',
      description: 'Cash out your GoodDollar (G$) to naira.',
      url: origin,
      icons: [`${origin}/pwa-192x192.png`],
    },
    qrModalOptions: { themeMode: 'light' as const },
  };
}

async function init(): Promise<WcProvider> {
  if (provider) return provider;
  const { EthereumProvider } = await import('@walletconnect/ethereum-provider');
  provider = (await EthereumProvider.init(
    walletConnectInitOptions(PROJECT_ID as string, window.location.origin, CELO_RPC_URL) as never
  )) as unknown as WcProvider;
  return provider;
}

/** The New GoodWallet (goodwallet.xyz, GoodDollar's web wallet; the old wallet.gooddollar.org now sends people
 *  there) is not in WalletConnect's app list. Its /wc page takes our connection code as `uri`, pairs by itself, and
 *  keeps the link through login (GoodDollar/GoodWallet src/app/wc/page.tsx), so one tap replaces copy and paste. */
export const GOODWALLET_URL = 'https://goodwallet.xyz';
export function goodWalletLink(wcUri: string): string {
  return `${GOODWALLET_URL}/wc?uri=${encodeURIComponent(wcUri)}`;
}

/** Open the WalletConnect wallet picker (QR on desktop, wallet apps on phones).
 *  `onUri` receives the connection code as soon as it exists (used to open GoodWallet with it). */
export async function connectWithWalletConnect(onDisconnect?: () => void, onUri?: (uri: string) => void): Promise<string> {
  if (!WALLETCONNECT_ENABLED) throw new Error('WalletConnect is not set up yet.');
  const p = await init();
  p.on('disconnect', () => {
    setActiveProvider(null);
    onDisconnect?.();
  });
  const uriListener = (uri: unknown) => {
    if (typeof uri === 'string' && uri.startsWith('wc:')) onUri?.(uri);
  };
  if (onUri) p.on('display_uri', uriListener);
  try {
    if (!p.accounts?.length) await p.connect();
  } finally {
    if (onUri) p.removeListener?.('display_uri', uriListener);
  }
  const account = p.accounts?.[0];
  if (!account) throw new Error('No account returned by the wallet.');
  setActiveProvider(p);
  return account;
}

/** Reuse a previous WalletConnect session after a page reload. Returns the account or null. */
export async function restoreWalletConnect(onDisconnect?: () => void): Promise<string | null> {
  if (!WALLETCONNECT_ENABLED) return null;
  try {
    const p = await init();
    if (!p.accounts?.length) return null;
    p.on('disconnect', () => {
      setActiveProvider(null);
      onDisconnect?.();
    });
    setActiveProvider(p);
    return p.accounts[0];
  } catch {
    return null;
  }
}

/** True when this provider is the WalletConnect session (GoodWallet or another app linked by WalletConnect). */
export function isWalletConnectProvider(p: unknown): boolean {
  return !!p && p === provider;
}

export async function disconnectWalletConnect(): Promise<void> {
  try {
    await provider?.disconnect();
  } catch {
    // already disconnected
  }
  setActiveProvider(null);
}

export const GOODWALLET_NO_LINK =
  "GoodWallet couldn't open on this connection. Try mobile data or another Wi-Fi.";

/** Connect GoodWallet in one tap. MUST be called straight from the tap (it opens GoodWallet's tab before anything
 *  else, which browsers only allow inside a tap). The tab is sent to GoodWallet's WalletConnect screen with our
 *  connection code; if the code never comes (the network cannot reach WalletConnect), the tab closes after 15s. */
export function connectGoodWallet(onDisconnect?: () => void): Promise<string> {
  let tab: Window | null = null;
  try {
    tab = window.open('', '_blank');
    // Cut GoodWallet's link back to this tab. After an approval GoodWallet sets window.opener.location to ITS OWN
    // address (GoodWallet src/sections/WalletConnect/requests/RequestHandler.ts), which turned the GoodCash tab into
    // GoodWallet. With no opener it only closes its own tab, and the person is back on GoodCash, connected.
    if (tab) tab.opener = null;
  } catch {
    tab = null;
  }
  const closeTab = () => {
    try {
      tab?.close();
    } catch {
      /* already closed */
    }
  };
  let gotUri = false;
  let timer: number | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => {
      if (gotUri) return;
      closeTab();
      reject(new Error(GOODWALLET_NO_LINK));
    }, 15_000);
  });
  const connect = connectWithWalletConnect(onDisconnect, (uri) => {
    gotUri = true;
    window.clearTimeout(timer);
    const link = goodWalletLink(uri);
    if (tab && !tab.closed) tab.location.href = link;
    else window.open(link, '_blank');
  });
  return Promise.race([connect, timeout]).then(
    (account) => {
      window.clearTimeout(timer);
      return account;
    },
    (e) => {
      window.clearTimeout(timer);
      if (!gotUri) closeTab();
      throw e;
    }
  );
}

