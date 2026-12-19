/**
 * Partners manage their own account with their SECRET key (server to server only):
 *   PATCH /v1/partner                 { allowedOrigins: [...] }  replace the sites the publishable key works on
 *   POST  /v1/partner/keys/rotate     { kind: "pk" }             a new publishable key for the key's own mode, shown once
 *
 * Whoever holds the secret key can already move money for this partner, so neither adds risk. Asked for by GoodDrops
 * (19 Dec 2026) so partners never have to ask GoodCash to add a site or reissue a publishable key.
 * Secret keys are not rotated here: a leaked secret key should not be able to lock its owner out. That stays with GoodCash.
 */
import { requireSecret, sha256Hex } from './auth';
import { V1Error, v1Json } from './http';
import { checkOrigins, randomString } from './signup';
import type { AuthContext, Env, KeyRecord, Mode } from './types';

async function body(request: Request): Promise<Record<string, unknown>> {
  try {
    const b = (await request.json()) as unknown;
    if (b && typeof b === 'object' && !Array.isArray(b)) return b as Record<string, unknown>;
  } catch {
    /* fall through */
  }
  throw new V1Error('invalid_request', 'The body must be a JSON object.');
}

async function keyIndex(env: Env, partnerId: string): Promise<Record<string, string>> {
  const raw = await env.ORDER_STORE.get(`partnerkeys:${partnerId}`);
  try {
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** PATCH /v1/partner: replace the allowed sites. The list is shared by test and live keys. */
export async function updateAllowedOrigins(request: Request, env: Env, ctx: AuthContext): Promise<Response> {
  requireSecret(ctx);
  const b = await body(request);
  const extra = Object.keys(b).filter((k) => k !== 'allowedOrigins');
  if (extra.length) throw new V1Error('invalid_request', `Only allowedOrigins can be changed here (not ${extra.join(', ')}). Ask GoodCash for anything else.`);
  const origins = checkOrigins(b.allowedOrigins);

  // Once a partner has live keys, the same list guards the live publishable key: no local development addresses
  const index = await keyIndex(env, ctx.partner.id);
  const live = ctx.mode === 'live' || !!index.pk_live || !!index.sk_live || !!ctx.partner.liveApprovedAt;
  const local = origins.find((o) => new URL(o).hostname === 'localhost');
  if (live && local) throw new V1Error('invalid_request', `${local} cannot be on the list once you have live keys. Use your test keys on a separate test account for local development.`);

  const partner = { ...ctx.partner, allowedOrigins: origins, originsChangedAt: Date.now() };
  await env.ORDER_STORE.put(`partner:${partner.id}`, JSON.stringify(partner));
  console.log(`[v1] partner ${partner.id} changed its allowed sites (${ctx.mode} secret key): ${origins.join(', ')}`);
  return v1Json({ id: partner.id, allowedOrigins: partner.allowedOrigins });
}

/** POST /v1/partner/keys/rotate: a new publishable key for the secret key's own mode. The old one stops working. */
export async function rotatePublishableKey(request: Request, env: Env, ctx: AuthContext): Promise<Response> {
  requireSecret(ctx);
  const b = await body(request);
  if (b.kind !== 'pk') throw new V1Error('invalid_request', 'Only the publishable key can be replaced here: send { "kind": "pk" }. To replace a secret key, contact GoodCash.');
  const mode: Mode = ctx.mode;
  if (b.mode !== undefined && b.mode !== mode) throw new V1Error('invalid_request', `A ${mode} secret key can only replace the ${mode} publishable key.`);

  const index = await keyIndex(env, ctx.partner.id);
  const old = index[`pk_${mode}`];
  const publishableKey = `gc_pk_${mode}_${randomString(40)}`;
  const hash = await sha256Hex(publishableKey);
  const rec: KeyRecord = { partnerId: ctx.partner.id, kind: 'pk', mode, createdAt: Date.now() };
  await env.ORDER_STORE.put(`key:${hash}`, JSON.stringify(rec));
  await env.ORDER_STORE.put(`partnerkeys:${ctx.partner.id}`, JSON.stringify({ ...index, [`pk_${mode}`]: hash }));
  if (old && old !== hash) await env.ORDER_STORE.delete(`key:${old}`);
  console.log(`[v1] partner ${ctx.partner.id} replaced its ${mode} publishable key`);
  return v1Json({ kind: 'pk', mode, publishableKey, replacedOld: !!old }, 201);
}
