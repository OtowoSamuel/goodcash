/**
 * The public block explorer (Blockscout) for Celo. Without a key it limits callers by address, and Cloudflare's
 * servers share addresses with many other sites, so from 3 Dec 2026 it answered our server "Too many requests" (429)
 * while the same call from a home connection worked. With BLOCKSCOUT_API_KEY (a free key from dev.blockscout.com, set
 * as a secret) the limit is our own. The key is added to every explorer call here and never logged.
 */
export interface ExplorerEnv {
  BLOCKSCOUT_URL?: string;
  BLOCKSCOUT_API_KEY?: string;
}

/** Full explorer URL for a path such as `/api?module=logs&...` or `/api/v2/...`, with the key when one is set. */
export function explorerUrl(env: ExplorerEnv, path: string): string {
  const base = (env.BLOCKSCOUT_URL || 'https://celo.blockscout.com').replace(/\/+$/, '');
  const key = env.BLOCKSCOUT_API_KEY?.trim();
  if (!key) return `${base}${path}`;
  return `${base}${path}${path.includes('?') ? '&' : '?'}apikey=${encodeURIComponent(key)}`;
}
