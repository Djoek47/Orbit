/**
 * Verify Apple's signed App Store data (StoreKit 2 transactions, renewal info, and App Store
 * Server Notifications V2). All of them are compact JWS (ES256) carrying their certificate
 * chain in the header (x5c: leaf, intermediate, root).
 *
 * A payload is trusted only if:
 *   - the chain's root is byte-for-byte Apple Root CA - G3 (fetched from apple.com over TLS,
 *     or passed in by tests),
 *   - the intermediate is signed by that root and the leaf by the intermediate,
 *   - the leaf and intermediate carry Apple's App Store marker extensions,
 *   - every certificate was valid when Apple signed the payload,
 *   - the JWS signature verifies with the leaf key.
 *
 * Web Crypto only (plus @peculiar/x509 for certificate parsing), so the same file runs in the
 * Supabase Edge runtime and under Node in tests.
 */
import * as x509 from 'npm:@peculiar/x509@1.14.3';

const APPLE_ROOT_G3_URL = 'https://www.apple.com/certificateauthority/AppleRootCA-G3.cer';
/** Marks a certificate as issued for App Store receipts and notifications. */
const LEAF_OID = '1.2.840.113635.100.6.11.1';
/** Apple Worldwide Developer Relations intermediate. */
const INTERMEDIATE_OID = '1.2.840.113635.100.6.2.1';

let cachedRoot: Uint8Array | null = null;

async function appleRoot(): Promise<Uint8Array> {
  if (cachedRoot) return cachedRoot;
  const res = await fetch(APPLE_ROOT_G3_URL);
  if (!res.ok) throw new Error(`apple_root_unavailable_${res.status}`);
  cachedRoot = new Uint8Array(await res.arrayBuffer());
  return cachedRoot;
}

function b64urlToBytes(part: string): Uint8Array {
  const b64 = part.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((part.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export class AppleJwsError extends Error {}

/**
 * Verify a compact JWS from Apple and return its payload.
 * `options.rootDer` replaces the downloaded Apple root (tests only).
 */
export async function verifyAppleJws<T = Record<string, unknown>>(
  jws: string,
  options: { rootDer?: Uint8Array; now?: Date } = {}
): Promise<T> {
  const parts = typeof jws === 'string' ? jws.split('.') : [];
  if (parts.length !== 3) throw new AppleJwsError('malformed_jws');
  const [h, p, s] = parts;

  let header: { alg?: string; x5c?: string[] };
  let payload: T & { signedDate?: number };
  try {
    header = JSON.parse(new TextDecoder().decode(b64urlToBytes(h)));
    payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(p)));
  } catch {
    throw new AppleJwsError('malformed_jws');
  }
  if (header.alg !== 'ES256') throw new AppleJwsError('unexpected_alg');
  if (!Array.isArray(header.x5c) || header.x5c.length !== 3) throw new AppleJwsError('missing_chain');

  const [leafDer, interDer, rootDer] = header.x5c.map(b64ToBytes);
  const trustedRoot = options.rootDer ?? (await appleRoot());
  if (!sameBytes(rootDer, trustedRoot)) throw new AppleJwsError('untrusted_root');

  const leaf = new x509.X509Certificate(leafDer);
  const inter = new x509.X509Certificate(interDer);
  const root = new x509.X509Certificate(rootDer);

  if (!leaf.getExtension(LEAF_OID)) throw new AppleJwsError('leaf_not_app_store');
  if (!inter.getExtension(INTERMEDIATE_OID)) throw new AppleJwsError('intermediate_not_apple');

  // Validity is judged at signing time (Apple's own rule), falling back to now.
  const at =
    typeof payload.signedDate === 'number' ? new Date(payload.signedDate) : options.now ?? new Date();
  for (const cert of [leaf, inter, root]) {
    if (at < cert.notBefore || at > cert.notAfter) throw new AppleJwsError('certificate_expired');
  }

  const interOk = await inter.verify({ publicKey: root, signatureOnly: true });
  const leafOk = await leaf.verify({ publicKey: inter, signatureOnly: true });
  if (!interOk || !leafOk) throw new AppleJwsError('broken_chain');

  const key = await crypto.subtle.importKey(
    'spki',
    leaf.publicKey.rawData,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify']
  );
  const ok = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    b64urlToBytes(s),
    new TextEncoder().encode(`${h}.${p}`)
  );
  if (!ok) throw new AppleJwsError('bad_signature');
  return payload;
}

/** The fields of a StoreKit 2 transaction (JWSTransactionDecodedPayload) this app uses. */
export type AppleTransaction = {
  bundleId: string;
  productId: string;
  transactionId: string;
  originalTransactionId: string;
  expiresDate?: number;
  purchaseDate?: number;
  revocationDate?: number;
  /** 1 introductory, 2 promotional, 3 offer code, 4 win-back. */
  offerType?: number;
  /** "FREE_TRIAL" | "PAY_AS_YOU_GO" | "PAY_UP_FRONT" (newer payloads). */
  offerDiscountType?: string;
  /** For offer codes (offerType 3): the offer code's reference name. */
  offerIdentifier?: string;
  /** Price paid, in milliunits of `currency` (6990 = 6.99). */
  price?: number;
  currency?: string;
  environment?: string;
  signedDate?: number;
};

export type AppleRenewalInfo = {
  originalTransactionId: string;
  autoRenewProductId?: string;
  /** 1 on, 0 off. */
  autoRenewStatus?: number;
  gracePeriodExpiresDate?: number;
  environment?: string;
};

/**
 * Introductory offers on this app are only ever the free trial, so an intro offer without
 * a discount type (older payloads) still counts as the trial.
 */
export function isTrialTransaction(t: AppleTransaction): boolean {
  if (t.offerType !== 1) return false;
  return !t.offerDiscountType || t.offerDiscountType === 'FREE_TRIAL';
}
