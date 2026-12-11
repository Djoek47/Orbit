/**
 * Promoter codes (choremaxx.app/r/<code>, or typed in Settings › Promoter code).
 *
 * A code from a link is kept on the phone until a household exists to credit, then claimed once
 * (rpc promo_claim, first promoter wins). Claiming is server-side; nothing here decides money.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { isPersistedHouseholdId } from '@/lib/household/persisted-household-id';
import { getConfiguredSupabase, isMockMode } from '@/repositories/repository-utils';

const PENDING_KEY = 'orbit.pendingPromoCode';

export function normalizePromoCode(raw: string): string {
  const code = String(raw ?? '').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9-]{1,30}$/.test(code) ? code : '';
}

export async function stashPromoCode(raw: string) {
  const code = normalizePromoCode(raw);
  if (!code) return;
  // First link wins on the phone too, matching the server rule.
  const existing = await AsyncStorage.getItem(PENDING_KEY).catch(() => null);
  if (!existing) await AsyncStorage.setItem(PENDING_KEY, code).catch(() => undefined);
}

export type PromoClaimResult =
  | { ok: true; name: string | null }
  | { ok: false; reason: 'unknown_code' | 'already_set' | 'invalid' | 'error'; name?: string | null };

export async function claimPromoCode(
  householdId: string,
  raw: string,
  source: 'code' | 'link' = 'code'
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
  });
  if (error) return { ok: false, reason: 'error' };
  const d = (data ?? {}) as { ok?: boolean; reason?: string; name?: string };
  if (d.ok) return { ok: true, name: d.name ?? null };
  return { ok: false, reason: d.reason === 'already_set' ? 'already_set' : 'unknown_code', name: d.name ?? null };
}

/** Claims a code saved from a link, once a real household is there. Safe to call often. */
export async function claimPendingPromoCode(householdId: string | null | undefined) {
  if (!householdId || !isPersistedHouseholdId(householdId)) return;
  const code = await AsyncStorage.getItem(PENDING_KEY).catch(() => null);
  if (!code) return;
  const result = await claimPromoCode(householdId, code, 'link').catch(() => null);
  // Network or server trouble: keep it for next launch. Any answer from the server: done.
  if (result && (result.ok || result.reason !== 'error')) {
    await AsyncStorage.removeItem(PENDING_KEY).catch(() => undefined);
  }
}
