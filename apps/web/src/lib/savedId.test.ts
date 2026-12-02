import { describe, expect, it } from 'vitest';
import { forgetId, loadRememberedId, rememberId, SAVED_ID_MAX_AGE_MS, type SecretStore } from './savedId';

const A = '0x1111111111111111111111111111111111111111';
const B = '0x2222222222222222222222222222222222222222';
const DETAILS = { idType: 'NIN' as const, idNumber: '12345678901', birthDate: '1990-05-01' };

function mapStore(): SecretStore & { map: Map<string, unknown> } {
  const map = new Map<string, unknown>();
  return {
    map,
    get: async (k) => map.get(k),
    set: async (k, v) => void map.set(k, v),
    del: async (k) => void map.delete(k),
  };
}

describe('remember my details on this device', () => {
  it('gives back exactly what was saved, for the same wallet (any letter case)', async () => {
    const s = mapStore();
    expect(await rememberId(A, DETAILS, s)).toBe(true);
    expect(await loadRememberedId(A.toUpperCase().replace('0X', '0x'), s)).toEqual(DETAILS);
  });

  it('keeps the ID locked: the number never appears in what is stored, and the key cannot be read out', async () => {
    const s = mapStore();
    await rememberId(A, DETAILS, s);
    const locked = s.map.get(`id:${A}`) as { data: ArrayBuffer };
    const bytes = new TextDecoder().decode(new Uint8Array(locked.data));
    expect(bytes).not.toContain(DETAILS.idNumber);
    expect(bytes).not.toContain(DETAILS.birthDate);
    const key = s.map.get('idkey') as CryptoKey;
    expect(key.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', key)).rejects.toBeTruthy();
  });

  it('another wallet on the same device sees nothing', async () => {
    const s = mapStore();
    await rememberId(A, DETAILS, s);
    expect(await loadRememberedId(B, s)).toBeNull();
  });

  it('Forget my details deletes them for real', async () => {
    const s = mapStore();
    await rememberId(A, DETAILS, s);
    await forgetId(A, s);
    expect(s.map.has(`id:${A}`)).toBe(false);
    expect(await loadRememberedId(A, s)).toBeNull();
  });

  it('forgets on its own 12 months after the last use', async () => {
    const s = mapStore();
    const t = Date.UTC(2026, 0, 1);
    await rememberId(A, DETAILS, s, t);
    expect(await loadRememberedId(A, s, t + SAVED_ID_MAX_AGE_MS - 1000)).toEqual(DETAILS);
    expect(await loadRememberedId(A, s, t + SAVED_ID_MAX_AGE_MS)).toBeNull();
    expect(s.map.has(`id:${A}`)).toBe(false);
  });

  it('deletes a record it can no longer open (key gone) instead of failing', async () => {
    const s = mapStore();
    await rememberId(A, DETAILS, s);
    s.map.delete('idkey');
    expect(await loadRememberedId(A, s)).toBeNull();
    expect(s.map.has(`id:${A}`)).toBe(false);
  });

  it('refuses to save details that are not a real 11 digit ID and a date', async () => {
    const s = mapStore();
    expect(await rememberId(A, { ...DETAILS, idNumber: '123' }, s)).toBe(false);
    expect(s.map.size).toBe(0);
  });

  it('does nothing, without errors, when the browser cannot lock details', async () => {
    expect(await rememberId(A, DETAILS, null)).toBe(false);
    expect(await loadRememberedId(A, null)).toBeNull();
    await expect(forgetId(A, null)).resolves.toBeUndefined();
  });
});

describe('remember the bank account too', () => {
  const BANK = { institution: 'GTBINGLA', accountIdentifier: '0123454821' };
  it('keeps the bank account with the ID, locked, and gives it back', async () => {
    const s = mapStore();
    expect(await rememberId(A, { ...DETAILS, bank: BANK }, s)).toBe(true);
    expect(await loadRememberedId(A, s)).toEqual({ ...DETAILS, bank: BANK });
    // the account number never appears in what is stored
    expect(JSON.stringify([...s.map.values()].map((v) => String(v)))).not.toContain('0123454821');
  });
  it('a record saved before the bank account was kept still loads, without a bank', async () => {
    const s = mapStore();
    await rememberId(A, DETAILS, s);
    expect(await loadRememberedId(A, s)).toEqual(DETAILS);
  });
  it('a malformed bank account is left out, never saved', async () => {
    const s = mapStore();
    await rememberId(A, { ...DETAILS, bank: { institution: 'X', accountIdentifier: '12' } }, s);
    expect(await loadRememberedId(A, s)).toEqual(DETAILS);
  });
});
