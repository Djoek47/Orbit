/**
 * Promoter links (choremaxx.app/r/<code>). Nobody types or pastes anything: a link opened with
 * the app installed is kept on the phone until a household exists to credit, then claimed once
 * (rpc promo_claim, first promoter wins). Subscriptions through a promoter's Apple offer code are
 * credited on the server. Nothing here decides money.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { isPersistedHouseholdId } from '@/lib/household/persisted-household-id';
import { getConfiguredSupabase, isMockMode } from '@/repositories/repository-utils';

const PENDING_KEY = 'orbit.pendingPromoCode';

export function normalizePromoCode(raw: string): string {
  const code = String(raw ?? '').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9-]{1,30}$/.test(code) ? code : '';
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type PendingPromo = { code: string; click: string | null };

export async function stashPromoCode(raw: string, click?: string | null) {
  const code = normalizePromoCode(raw);
  if (!code) return;
  // First link wins on the phone too, matching the server rule.
  const existing = await AsyncStorage.getItem(PENDING_KEY).catch(() => null);
  if (existing) return;
  const pending: PendingPromo = { code, click: click && UUID.test(click) ? click : null };
  await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(pending)).catch(() => undefined);
}

export async function peekPendingPromo(): Promise<PendingPromo | null> {
  const raw = await AsyncStorage.getItem(PENDING_KEY).catch(() => null);
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as PendingPromo;
    return v?.code ? v : null;
  } catch {
    // Older builds stored the bare code.
    const code = normalizePromoCode(raw);
    return code ? { code, click: null } : null;
  }
}

export type PromoClaimResult =
  | { ok: true; name: string | null }
  | { ok: false; reason: 'unknown_code' | 'already_set' | 'invalid' | 'error'; name?: string | null };

export type PromoSource = 'code' | 'link' | 'paste' | 'picker' | 'install_referrer';

export async function claimPromoCode(
  householdId: string,
  raw: string,
  source: PromoSource = 'code',
  click: string | null = null
): Promise<PromoClaimResult> {
  const code = normalizePromoCode(raw);
  if (!code) return { ok: false, reason: 'invalid' };
  if (isMockMode() || !isPersistedHouseholdId(householdId)) return { ok: true, name: code };
  const sb = getConfiguredSupabase('promo');
  const { data, error } = await (sb.rpc as unknown as (
    fn: string,
    args: Record<string, unknown>
  ) => Promise<{ data: unknown; error: { message: string } | null }>)('promo_claim', {
    p_household: householdId,
    p_code: code,
    p_source: source,
    p_click: click,
  });
  if (error) return { ok: false, reason: 'error' };
  const d = (data ?? {}) as { ok?: boolean; reason?: string; name?: string };
  if (d.ok) return { ok: true, name: d.name ?? null };
  return { ok: false, reason: d.reason === 'already_set' ? 'already_set' : 'unknown_code', name: d.name ?? null };
}

/** Claims a code saved from a link, once a real household is there. Safe to call often. */
export async function claimPendingPromoCode(householdId: string | null | undefined) {
  if (!householdId || !isPersistedHouseholdId(householdId)) return;
  const pending = await peekPendingPromo();
  if (!pending) return;
  const result = await claimPromoCode(householdId, pending.code, 'link', pending.click).catch(() => null);
  // Network or server trouble: keep it for next launch. Any answer from the server: done.
  if (result && (result.ok || result.reason !== 'error')) {
    await AsyncStorage.removeItem(PENDING_KEY).catch(() => undefined);
  }
}

const INSTALL_MATCH_KEY = 'orbit.promoInstallMatched.';

/**
 * First launch after installing from a promoter link, with nothing for the user to do:
 *  - Android: the Play Store hands over the link's referrer (promo=<code>&k=<click>), exact.
 *  - iPhone: the server matches this launch to a promoter link opened from the same network in
 *    the last 72 hours (rpc promo_match_install).
 * Runs once per household; later calls do nothing.
 */
export async function matchPromoInstall(householdId: string | null | undefined) {
  if (!householdId || !isPersistedHouseholdId(householdId) || isMockMode()) return;
  const key = INSTALL_MATCH_KEY + householdId;
  if ((await AsyncStorage.getItem(key).catch(() => null)) === '1') return;
  if (await peekPendingPromo()) return; // a link opened in the app is claimed instead

  try {
    if (Platform.OS === 'android') {
      const Application = await import('expo-application');
      const referrer = await Application.getInstallReferrerAsync().catch(() => '');
      const params = new URLSearchParams(referrer || '');
      const code = normalizePromoCode(params.get('promo') ?? '');
      if (code) {
        const k = params.get('k');
        await claimPromoCode(householdId, code, 'install_referrer', k && UUID.test(k) ? k : null);
      }
    } else if (Platform.OS === 'ios') {
      const sb = getConfiguredSupabase('promo');
      const { error } = await (sb.rpc as unknown as (
        fn: string,
        args: Record<string, unknown>
      ) => Promise<{ data: unknown; error: { message: string } | null }>)('promo_match_install', {
        p_household: householdId,
      });
      if (error) return; // try again next launch
    }
    await AsyncStorage.setItem(key, '1').catch(() => undefined);
  } catch {
    // Network trouble: try again next launch.
  }
}
