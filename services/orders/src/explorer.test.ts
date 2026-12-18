import { describe, expect, it } from 'vitest';
import { explorerUrl } from './explorer';

describe('explorerUrl', () => {
  it('uses the public explorer with no key when none is set', () => {
    expect(explorerUrl({}, '/api?module=logs')).toBe('https://celo.blockscout.com/api?module=logs');
  });
  it('adds the key to calls with and without a query', () => {
    expect(explorerUrl({ BLOCKSCOUT_API_KEY: 'k 1' }, '/api?module=logs')).toBe('https://api.blockscout.com/42220/api?module=logs&apikey=k%201');
    expect(explorerUrl({ BLOCKSCOUT_API_KEY: 'abc', BLOCKSCOUT_URL: 'https://x.test/' }, '/api/v2/stats')).toBe('https://x.test/api/v2/stats?apikey=abc');
  });
});
