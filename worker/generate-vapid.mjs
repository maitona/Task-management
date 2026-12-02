/**
 * Generates a P-256 VAPID JWK JSON string for `npx wrangler secret put VAPID_JWK`.
 * Usage:
 *   node generate-vapid.mjs | npx wrangler secret put VAPID_JWK
 */

const keyPair = await crypto.subtle.generateKey(
  { name: 'ECDSA', namedCurve: 'P-256' },
  true,
  ['sign', 'verify'],
);

const jwk = await crypto.subtle.exportKey('jwk', keyPair.privateKey);
const minimal = {
  kty: jwk.kty,
  crv: jwk.crv,
  x: jwk.x,
  y: jwk.y,
  d: jwk.d,
};

process.stdout.write(JSON.stringify(minimal));
