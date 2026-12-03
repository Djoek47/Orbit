/**
 * Read a Google Play subscription from Google itself (Play Developer API,
 * purchases.subscriptionsv2.get). The phone only knows a purchase token; dates, trial and
 * renewal come from Google, so a Play purchase is always verified — there is no
 * trust-the-phone path for Android.
 *
 * Needs the secret GOOGLE_PLAY_SERVICE_ACCOUNT: the JSON key of a Google Cloud service account
 * that has been granted access in Play Console → Users and permissions (View financial data,
 * Manage orders and subscriptions).
 *
 * Web Crypto only (RS256 signing of the service-account token).
 */
export const PLAY_PACKAGE = 'app.choremaxx.household';

type ServiceAccount = { client_email: string; private_key: string; token_uri?: string };

export class GooglePlayError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
  }
}

let cachedToken: { value: string; until: number } | null = null;

function b64url(bytes: Uint8Array | string): string {
  const raw = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  let bin = '';
  for (const b of raw) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToDer(pem: string): Uint8Array {
  const body = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const bin = atob(body);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function serviceAccount(): ServiceAccount {
  const raw = Deno.env.get('GOOGLE_PLAY_SERVICE_ACCOUNT');
  if (!raw) throw new GooglePlayError('google_play_not_configured', 503);
  try {
    const parsed = JSON.parse(raw) as ServiceAccount;
    if (!parsed.client_email || !parsed.private_key) throw new Error('incomplete');
    return parsed;
  } catch {
    throw new GooglePlayError('google_play_bad_credentials', 503);
  }
}

async function accessToken(): Promise<string> {
  if (cachedToken && cachedToken.until > Date.now() + 60_000) return cachedToken.value;
  const sa = serviceAccount();
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/androidpublisher',
      aud: sa.token_uri ?? 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    })
  );
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToDer(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${header}.${claims}`))
  );
  const res = await fetch(sa.token_uri ?? 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${header}.${claims}.${b64url(sig)}`,
    }),
  });
  const json = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
  if (!res.ok || !json.access_token) throw new GooglePlayError(`google_auth_failed_${res.status}`);
  cachedToken = { value: json.access_token, until: Date.now() + (json.expires_in ?? 3600) * 1000 };
  return json.access_token;
}

export type PlaySubscription = {
  productId: string;
  /** Stable across renewals: the first order id without its "..N" renewal suffix. */
  originalTransactionId: string;
  expiresAtMs: number;
  inTrial: boolean;
  willRenew: boolean | null;
  environment: 'Sandbox' | 'Production';
  state: string;
  /** Google keeps access during grace; on hold, paused, pending or expired it doesn't. */
  entitled: boolean;
};

/** What Google says about this purchase token. */
export async function readPlaySubscription(purchaseToken: string): Promise<PlaySubscription> {
  const token = await accessToken();
  const url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PLAY_PACKAGE}/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 404 || res.status === 410) throw new GooglePlayError('google_purchase_not_found', 400);
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new GooglePlayError(`google_lookup_failed_${res.status}`);

  const items = Array.isArray(body.lineItems) ? (body.lineItems as Record<string, unknown>[]) : [];
  // Several items only during a plan change; the one that runs longest is the one in force.
  const expiryOf = (i: Record<string, unknown>) => new Date(String(i.expiryTime ?? 0)).getTime() || 0;
  const item = items.reduce<Record<string, unknown> | null>((a, b) => (!a || expiryOf(b) > expiryOf(a) ? b : a), null);
  if (!item) throw new GooglePlayError('google_purchase_empty', 400);

  const offer = (item.offerDetails ?? {}) as { offerId?: string; offerTags?: string[] };
  const auto = item.autoRenewingPlan as { autoRenewEnabled?: boolean } | undefined;
  const state = String(body.subscriptionState ?? '');
  const order = String(body.latestOrderId ?? '').replace(/\.\.\d+$/, '');
  return {
    productId: String(item.productId ?? ''),
    // Fall back to the token itself if Google gave no order id (pending purchases).
    originalTransactionId: order ? `play:${order}` : `play-token:${purchaseToken.slice(0, 64)}`,
    expiresAtMs: expiryOf(item),
    // The free-trial offer in Play Console is named with "trial" (or tagged "trial").
    inTrial:
      /trial/i.test(offer.offerId ?? '') || (offer.offerTags ?? []).some((t) => /trial/i.test(t)),
    willRenew: typeof auto?.autoRenewEnabled === 'boolean' ? auto.autoRenewEnabled : null,
    environment: body.testPurchase ? 'Sandbox' : 'Production',
    state,
    entitled: state === 'SUBSCRIPTION_STATE_ACTIVE' || state === 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD' || state === 'SUBSCRIPTION_STATE_CANCELED',
  };
}
