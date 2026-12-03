/**
 * Record a household's subscription, as reported by an admin's device.
 *
 * The subscription is bought on one phone, under one Apple ID, but it pays for the whole house.
 * Sidekick phones and shared tablets can never see that purchase through StoreKit, so the admin
 * device reports it here and the household row carries it to everyone else.
 *
 * Trust model (same as grant-token-pack): authenticated, active owner/admin of the household,
 * product id on the allow-list, expiry within sane bounds, and one Apple subscription per
 * household via a unique original_transaction_id. From 1.3.1 the phone also sends Apple's signed
 * transaction, and the purchase facts are read from it after verifying Apple's signature.
 *
 * Only ever moves a household forward: it records an active trial or paid period. It never
 * clears one, because "this phone has no subscription" does not mean "this house has none" —
 * another admin may be the one paying. Lapsing happens on its own when premium_expires_at passes.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import {
  AppleJwsError,
  isTrialTransaction,
  verifyAppleJws,
  type AppleTransaction,
} from '../_shared/apple-jws.ts';
import { GooglePlayError, readPlaySubscription } from '../_shared/google-play.ts';

const BUNDLE_ID = 'app.choremaxx.household';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

/** Must match IAP_SUBSCRIPTIONS in constants/billing.ts. */
const SUBSCRIPTION_PRODUCTS = new Set([
  'app.choremaxx.household.premium.monthlyv',
  'app.choremaxx.household.premium.yearlyv',
]);

const ENVIRONMENTS = new Set(['Sandbox', 'Production', 'Xcode']);

/** A year plus slack. Anything further out is not a real StoreKit expiry. */
const MAX_AHEAD_MS = 400 * 24 * 60 * 60 * 1000;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'Unauthorized' }, 401);

    const body = await req.json().catch(() => ({}));
    const householdId = typeof body.householdId === 'string' ? body.householdId : null;
    let productId = typeof body.productId === 'string' ? body.productId : null;
    let originalTransactionId =
      typeof body.originalTransactionId === 'string' ? body.originalTransactionId.trim() : '';
    let expiresAtMs = typeof body.expiresAtMs === 'number' ? body.expiresAtMs : NaN;
    let inTrial = body.inTrial === true;
    let willRenew = typeof body.willRenew === 'boolean' ? body.willRenew : null;
    let environment =
      typeof body.environment === 'string' && ENVIRONMENTS.has(body.environment)
        ? body.environment
        : null;

    // Apple's signed transaction (StoreKit 2 JWS, sent from 1.3.1 on). When present, every
    // fact about the purchase comes from Apple's signed payload, never from the request.
    // Without it (builds up to 1.3.0) the old trust-the-admin path stays open until
    // REQUIRE_SIGNED_TRANSACTION=1 is set, once old builds are gone.
    const signed = typeof body.signedTransaction === 'string' ? body.signedTransaction : '';
    let verified = false;

    // Google Play: the phone has only a token. Everything about the purchase is read from
    // Google; without Google's answer nothing is recorded.
    if (body.platform === 'android') {
      const token = typeof body.purchaseToken === 'string' ? body.purchaseToken.trim() : '';
      if (!token) return json({ error: 'invalid_body' }, 400);
      try {
        const play = await readPlaySubscription(token);
        if (!play.entitled) return json({ ok: true, ignored: `play_${play.state.toLowerCase()}` });
        productId = play.productId;
        originalTransactionId = play.originalTransactionId;
        expiresAtMs = play.expiresAtMs;
        inTrial = play.inTrial;
        willRenew = play.willRenew;
        environment = play.environment;
        verified = true;
      } catch (error) {
        const status = error instanceof GooglePlayError ? error.status : 502;
        const reason = error instanceof Error ? error.message : 'google_failed';
        console.warn('sync-entitlement: google play', reason);
        return json({ error: reason }, status);
      }
    }
    const strict = Deno.env.get('REQUIRE_SIGNED_TRANSACTION') === '1';
    let t: AppleTransaction | null = null;
    if (verified) {
      // Google Play, read above.
    } else if (signed) {
      try {
        t = await verifyAppleJws<AppleTransaction>(signed);
      } catch (error) {
        const reason = error instanceof AppleJwsError ? error.message : 'verify_failed';
        console.warn('sync-entitlement: signed transaction rejected', reason, error instanceof Error ? error.message : '');
        // Until strict mode, a failed check falls back to the old path rather than lock out a
        // paying household; the log shows whether real Apple payloads ever fail.
        if (strict) return json({ error: 'invalid_signed_transaction', reason }, 400);
      }
    } else if (strict) {
      return json({ error: 'signed_transaction_required' }, 400);
    }
    if (t) {
      if (t.bundleId !== BUNDLE_ID) return json({ error: 'wrong_app' }, 400);
      if (t.revocationDate) return json({ ok: true, ignored: 'revoked' });
      productId = t.productId;
      originalTransactionId = String(t.originalTransactionId ?? '').trim();
      expiresAtMs = typeof t.expiresDate === 'number' ? t.expiresDate : NaN;
      inTrial = isTrialTransaction(t);
      environment = t.environment && ENVIRONMENTS.has(t.environment) ? t.environment : null;
      verified = true;
      console.log('sync-entitlement: verified signed transaction', t.environment ?? '');
    }

    if (!householdId || !productId || !originalTransactionId || !Number.isFinite(expiresAtMs)) {
      return json({ error: 'invalid_body' }, 400);
    }
    if (!SUBSCRIPTION_PRODUCTS.has(productId)) {
      return json({ error: 'unknown_product' }, 400);
    }
    const now = Date.now();
    if (expiresAtMs <= now) {
      // Nothing to record: an expired period is the default state of a row with no Premium.
      return json({ ok: true, ignored: 'already_expired' });
    }
    if (expiresAtMs - now > MAX_AHEAD_MS) {
      return json({ error: 'implausible_expiry' }, 400);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const admin = createClient(supabaseUrl, serviceKey);

    const {
      data: { user },
      error: userError,
    } = await userClient.auth.getUser();
    if (userError || !user) return json({ error: 'Unauthorized' }, 401);

    const { data: membership } = await admin
      .from('household_members')
      .select('role, status')
      .eq('household_id', householdId)
      .eq('user_id', user.id)
      .eq('status', 'active')
      .maybeSingle();
    if (!membership || !['owner', 'admin'].includes(String(membership.role))) {
      return json({ error: 'forbidden' }, 403);
    }

    // Signed transactions are verified above (_shared/apple-jws.ts). Unsigned reports from
    // old builds are still trusted from an authenticated admin until REQUIRE_SIGNED_TRANSACTION.

    // One subscription, one household. If this subscription already unlocks another household,
    // it may only move if the same person bought it — e.g. an admin who started a new house.
    const { data: claimed } = await admin
      .from('households')
      .select('id, premium_purchased_by')
      .eq('premium_original_transaction_id', originalTransactionId)
      .maybeSingle();
    const movingFrom = claimed && claimed.id !== householdId ? claimed : null;

    if (movingFrom?.premium_purchased_by && movingFrom.premium_purchased_by !== user.id && body.moveFromOther !== true) {
      return json({ error: 'subscription_claimed' }, 409);
    }

    // Never shorten a different, longer period. Two admins on two Apple IDs can both be paying;
    // a stale report from one phone must not cut the other's time short. Decided before any
    // write, so a refusal here never leaves a subscription detached from both households.
    const { data: current } = await admin
      .from('households')
      .select('premium_expires_at, premium_original_transaction_id')
      .eq('id', householdId)
      .maybeSingle();
    const sameSubscription = current?.premium_original_transaction_id === originalTransactionId;
    // Our own no-payment trial (start_app_trial) never stands in the way of a real subscription.
    const appTrial = String(current?.premium_original_transaction_id ?? '').startsWith('app-trial:');
    const currentMs = current?.premium_expires_at
      ? new Date(current.premium_expires_at).getTime()
      : 0;
    if (!sameSubscription && !appTrial && currentMs > expiresAtMs) {
      return json({ ok: true, ignored: 'shorter_than_current' });
    }

    if (movingFrom) {
      await admin
        .from('households')
        .update({
          premium_product_id: null,
          premium_in_trial: false,
          premium_expires_at: null,
          premium_original_transaction_id: null,
          premium_environment: null,
          premium_purchased_by: null,
          premium_updated_at: new Date().toISOString(),
          premium_will_renew: null,
        })
        .eq('id', movingFrom.id);
    }

    const { data: updated, error } = await admin
      .from('households')
      .update({
        premium_product_id: productId,
        premium_in_trial: inTrial,
        premium_expires_at: new Date(expiresAtMs).toISOString(),
        premium_original_transaction_id: originalTransactionId,
        premium_environment: environment,
        premium_purchased_by: user.id,
        premium_updated_at: new Date().toISOString(),
        premium_will_renew: willRenew,
      })
      .eq('id', householdId)
      .select(
        'premium_product_id, premium_in_trial, premium_expires_at, premium_environment, premium_updated_at, premium_will_renew'
      )
      .maybeSingle();

    if (error || !updated) return json({ error: error?.message ?? 'update_failed' }, 500);

    // A trial is offered once, ever: stamp the permanent marks the first time one is seen
    // (household and the person). Never cleared — see 20261020100000_trial_used_forever.sql.
    if (inTrial) {
      const now = new Date().toISOString();
      await admin.from('households').update({ trial_used_at: now }).eq('id', householdId).is('trial_used_at', null);
      await admin.from('profiles').update({ trial_used_at: now }).eq('id', user.id).is('trial_used_at', null);
    }
    return json({ ok: true, verified, premium: updated });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : String(error) }, 500);
  }
});
