/**
 * Zero-dependency Web Push (RFC 8291 aes128gcm + RFC 8292 VAPID ES256)
 * built purely on the standard Web Crypto API (works in Cloudflare Workers & Node 20+).
 */

const textEncoder = new TextEncoder();

export function base64UrlEncode(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  for (let i = 0; i < arr.length; i++) {
    binary += String.fromCharCode(arr[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlDecode(str) {
  const clean = str.trim().replace(/-/g, '+').replace(/_/g, '/');
  const pad = clean.length % 4 === 0 ? '' : '='.repeat(4 - (clean.length % 4));
  const binary = atob(clean + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function concatBytes(...arrays) {
  const total = arrays.reduce((sum, a) => sum + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

async function hmacSha256(keyBytes, dataBytes) {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, dataBytes);
  return new Uint8Array(sig);
}

/**
 * Parses a VAPID private JWK JSON string (or object) and derives the 65-byte
 * uncompressed P-256 applicationServerKey (0x04 || x || y) as base64url.
 */
export function parseVapidJwk(rawJwk) {
  const jwk = typeof rawJwk === 'string' ? JSON.parse(rawJwk.trim()) : rawJwk;
  if (!jwk || jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.x || !jwk.y || !jwk.d) {
    throw new Error('Invalid VAPID_JWK: expected EC P-256 private JWK with x, y, d');
  }
  return jwk;
}

export function vapidPublicKeyFromJwk(rawJwk) {
  const jwk = parseVapidJwk(rawJwk);
  const x = base64UrlDecode(jwk.x);
  const y = base64UrlDecode(jwk.y);
  if (x.length !== 32 || y.length !== 32) {
    throw new Error('Invalid VAPID_JWK coordinate lengths');
  }
  const uncompressed = new Uint8Array(65);
  uncompressed[0] = 0x04;
  uncompressed.set(x, 1);
  uncompressed.set(y, 33);
  return base64UrlEncode(uncompressed);
}

/**
 * Builds an RFC 8292 VAPID Authorization header (`vapid t=<jwt>, k=<publicKey>`).
 */
export async function createVapidAuthHeader(
  endpoint,
  rawJwk,
  subject = 'mailto:meguri-notify@example.com',
  nowSeconds = Math.floor(Date.now() / 1000),
) {
  const jwk = parseVapidJwk(rawJwk);
  const publicKeyB64 = vapidPublicKeyFromJwk(jwk);
  const audience = new URL(endpoint).origin;

  const headerB64 = base64UrlEncode(
    textEncoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })),
  );
  const payloadB64 = base64UrlEncode(
    textEncoder.encode(
      JSON.stringify({
        aud: audience,
        exp: nowSeconds + 12 * 60 * 60,
        sub: subject,
      }),
    ),
  );

  const signingInput = textEncoder.encode(`${headerB64}.${payloadB64}`);
  const privateKey = await crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      x: jwk.x,
      y: jwk.y,
      d: jwk.d,
    },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );

  const sigBuf = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    signingInput,
  );
  const jwt = `${headerB64}.${payloadB64}.${base64UrlEncode(new Uint8Array(sigBuf))}`;
  return `vapid t=${jwt}, k=${publicKeyB64}`;
}

/**
 * Encrypts a Web Push payload according to RFC 8291 & RFC 8188 (aes128gcm).
 * Optional `salt` and `asKeyPair` allow deterministic unit testing.
 */
export async function encryptWebPushPayload(
  plaintextBytes,
  subscriptionKeys,
  options = {},
) {
  const uaPublic = base64UrlDecode(subscriptionKeys.p256dh);
  const authSecret = base64UrlDecode(subscriptionKeys.auth);
  if (uaPublic.length !== 65 || uaPublic[0] !== 0x04) {
    throw new Error('Invalid subscription p256dh public key');
  }
  if (authSecret.length !== 16) {
    throw new Error('Invalid subscription auth secret');
  }

  const asKeyPair =
    options.asKeyPair ??
    (await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveBits'],
    ));

  const asPublic = new Uint8Array(
    await crypto.subtle.exportKey('raw', asKeyPair.publicKey),
  );
  const uaPublicCryptoKey = await crypto.subtle.importKey(
    'raw',
    uaPublic,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );

  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'ECDH', public: uaPublicCryptoKey },
      asKeyPair.privateKey,
      256,
    ),
  );

  const salt = options.salt ?? crypto.getRandomValues(new Uint8Array(16));

  // RFC 8291 §3.3: IKM = HKDF(salt=authSecret, ikm=ecdhSecret, info="WebPush: info\0" || uaPublic || asPublic, L=32)
  const prkKey = await hmacSha256(authSecret, ecdhSecret);
  const keyInfo = concatBytes(
    textEncoder.encode('WebPush: info\0'),
    uaPublic,
    asPublic,
    new Uint8Array([0x01]),
  );
  const ikm = await hmacSha256(prkKey, keyInfo);

  // RFC 8188 §2.2 & §2.3: PRK = HKDF-Extract(salt, IKM)
  const prk = await hmacSha256(salt, ikm);
  const cekInfo = concatBytes(
    textEncoder.encode('Content-Encoding: aes128gcm\0'),
    new Uint8Array([0x01]),
  );
  const cek = (await hmacSha256(prk, cekInfo)).slice(0, 16);

  const nonceInfo = concatBytes(
    textEncoder.encode('Content-Encoding: nonce\0'),
    new Uint8Array([0x01]),
  );
  const nonce = (await hmacSha256(prk, nonceInfo)).slice(0, 12);

  // RFC 8188 §2: record plaintext || 0x02 (final delimiter)
  const paddedPlaintext = concatBytes(plaintextBytes, new Uint8Array([0x02]));
  const aesKey = await crypto.subtle.importKey(
    'raw',
    cek,
    { name: 'AES-GCM' },
    false,
    ['encrypt'],
  );
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce },
      aesKey,
      paddedPlaintext,
    ),
  );

  // RFC 8188 §2.1 header: salt (16) || rs (4, BE uint32=4096) || idlen (1=65) || keyid (65)
  const rs = new Uint8Array([0x00, 0x00, 0x10, 0x00]);
  const idlen = new Uint8Array([asPublic.length]);
  const body = concatBytes(salt, rs, idlen, asPublic, ciphertext);

  return { body, ikm, cek, nonce, ciphertext, asPublic };
}

/**
 * Encrypts and sends a Web Push notification to a PushSubscription endpoint.
 */
export async function sendWebPushNotification(
  subscription,
  payloadObj,
  rawVapidJwk,
  fetchImpl = fetch,
) {
  const plaintext = textEncoder.encode(JSON.stringify(payloadObj));
  const { body } = await encryptWebPushPayload(plaintext, subscription.keys);
  const authHeader = await createVapidAuthHeader(subscription.endpoint, rawVapidJwk);

  const res = await fetchImpl(subscription.endpoint, {
    method: 'POST',
    headers: {
      TTL: '86400',
      Urgency: 'normal',
      'Content-Type': 'application/octet-stream',
      'Content-Encoding': 'aes128gcm',
      Authorization: authHeader,
    },
    body,
  });

  if (res.ok || res.status === 201) {
    return { ok: true, status: res.status };
  }

  const text = await res.text().catch(() => '');
  return {
    ok: false,
    status: res.status,
    gone: res.status === 404 || res.status === 410,
    error: `Push service error (${res.status}): ${text}`,
  };
}
