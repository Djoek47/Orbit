/**
 * App Store Server Notifications V2.
 *
 * Apple calls this whenever a subscription renews, changes plan, turns auto-renew off or on,
 * expires, enters or leaves billing retry, or is refunded or revoked. Without it the household
 * only learned about any of that when an admin opened the app on the phone that pays.
 *
 * Set in App Store Connect → App → App Information → App Store Server Notifications, Version 2,
 * for both Production and Sandbox:
 *   https://<project>.supabase.co/functions/v1/appstore-notifications
 *
 * Deployed with verify_jwt off: Apple sends no Supabase token. Trust comes from Apple's
 * signature on the payload instead (_shared/apple-jws.ts); anything unsigned is refused.
 * Matching is by the subscription's original transaction id, which sync-entitlement records.
 * Our own no-payment trials (app-trial:…) never match, so they are never touched.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import {
  AppleJwsError,
  isTrialTransaction,
  verifyAppleJws,
  type AppleRenewalInfo,
  type AppleTransaction,
} from '../_shared/apple-jws.ts';

const BUNDLE_ID = 'app.choremaxx.household';
const SUBSCRIPTION_PRODUCTS = new Set([
  'app.choremaxx.household.premium.monthlyv',
  'app.choremaxx.household.premium.yearlyv',
]);
const ENVIRONMENTS = new Set(['Sandbox', 'Production', 'Xcode']);

type Notification = {
  notificationType: string;
  subtype?: string;
  notificationUUID?: string;
  signedDate?: number;
  data?: {
    bundleId?: string;
    environment?: string;
    signedTransactionInfo?: string;
    signedRenewalInfo?: string;
  };
};

/** Types after which the transaction's own expiry is the household's new end. */
const PERIOD_TYPES = new Set([
  'SUBSCRIBED',
  'DID_RENEW',
  'OFFER_REDEEMED',
  'DID_CHANGE_RENEWAL_PREF',
  'DID_CHANGE_RENEWAL_STATUS',
  'DID_FAIL_TO_RENEW',
  'EXPIRED',
  'GRACE_PERIOD_EXPIRED',
  'RENEWAL_EXTENDED',
  'PRICE_INCREASE',
]);
/** Money returned or access withdrawn: Premium ends now. */
const REVOKE_TYPES = new Set(['REFUND', 'REVOKE']);

function reply(status: number, body: Record<string, unknown> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply(405);

  const body = await req.json().catch(() => null);
  const signedPayload = body && typeof body.signedPayload === 'string' ? body.signedPayload : '';
  if (!signedPayload) return reply(400, { error: 'missing_signed_payload' });

  let note: Notification;
  let tx: AppleTransaction | null = null;
  let renewal: AppleRenewalInfo | null = null;
  try {
    note = await verifyAppleJws<Notification>(signedPayload);
    if (note.data?.signedTransactionInfo) {
      tx = await verifyAppleJws<AppleTransaction>(note.data.signedTransactionInfo);
    }
    if (note.data?.signedRenewalInfo) {
      renewal = await verifyAppleJws<AppleRenewalInfo>(note.data.signedRenewalInfo);
    }
  } catch (error) {
    const reason = error instanceof AppleJwsError ? error.message : 'verify_failed';
    console.warn('appstore-notifications: rejected', reason, error instanceof Error ? error.message : String(error));
    // 401 tells Apple not to keep retrying a forged or broken payload.
    return reply(401, { error: 'invalid_signature', reason });
  }

  const type = note.notificationType;
  console.log('appstore-notifications', type, note.subtype ?? '', note.notificationUUID ?? '');

  // TEST notifications (from App Store Connect's "Request a Test Notification") and anything
  // without a transaction need nothing done; 200 so Apple marks them delivered.
  if (!tx) return reply(200, { ok: true, ignored: 'no_transaction', type });
  if (note.data?.bundleId && note.data.bundleId !== BUNDLE_ID) return reply(200, { ignored: 'other_app' });
  if (tx.bundleId !== BUNDLE_ID) return reply(200, { ignored: 'other_app' });
  if (!SUBSCRIPTION_PRODUCTS.has(tx.productId)) return reply(200, { ignored: 'not_a_subscription', type });

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const original = String(tx.originalTransactionId ?? '').trim();
  const { data: house, error: findError } = await admin
    .from('households')
    .select('id, premium_expires_at, premium_updated_at')
    .eq('premium_original_transaction_id', original)
    .maybeSingle();
  if (findError) {
    console.error('appstore-notifications: lookup failed', findError.message);
    return reply(500, { error: 'lookup_failed' }); // Apple retries.
  }
  // Not claimed by any household yet (bought, app not opened since): the admin's phone records
  // it on next launch through sync-entitlement.
  if (!house) return reply(200, { ok: true, ignored: 'no_household', type });

  const now = new Date();
  const environment = tx.environment && ENVIRONMENTS.has(tx.environment) ? tx.environment : null;
  const willRenew =
    typeof renewal?.autoRenewStatus === 'number' ? renewal.autoRenewStatus === 1 : null;

  let update: Record<string, unknown> | null = null;
  if (REVOKE_TYPES.has(type) || tx.revocationDate) {
    const ended = new Date(tx.revocationDate ?? now.getTime()).toISOString();
    update = {
      premium_expires_at: ended,
      premium_in_trial: false,
      premium_will_renew: false,
      premium_updated_at: now.toISOString(),
    };
  } else if (PERIOD_TYPES.has(type) && typeof tx.expiresDate === 'number') {
    const current = house.premium_expires_at ? new Date(house.premium_expires_at).getTime() : 0;
    // Notifications can arrive out of order: never pull a later end date back, except when
    // Apple says the period is over (expired types carry the final expiry).
    const finished = type === 'EXPIRED' || type === 'GRACE_PERIOD_EXPIRED';
    const expires = finished ? tx.expiresDate : Math.max(current, tx.expiresDate);
    update = {
      premium_product_id: tx.productId,
      premium_in_trial: isTrialTransaction(tx),
      premium_expires_at: new Date(expires).toISOString(),
      premium_environment: environment,
      premium_updated_at: now.toISOString(),
      ...(willRenew === null ? {} : { premium_will_renew: willRenew }),
    };
  }

  if (!update) return reply(200, { ok: true, ignored: 'no_change', type });

  const { error } = await admin.from('households').update(update).eq('id', house.id);
  if (error) {
    console.error('appstore-notifications: update failed', error.message);
    return reply(500, { error: 'update_failed' });
  }
  return reply(200, { ok: true, type, household: house.id });
});
