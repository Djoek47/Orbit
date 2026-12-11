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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type PendingPromo = { code: string; click: string | null };

/** A promoter link (https://www.choremaxx.app/r/<code>?k=<click>) or a bare code, else null. */
export function parsePromoLink(text: string): PendingPromo | null {
  const raw = String(text ?? '').trim();
  const m = raw.match(/choremaxx\.app\/r\/([A-Za-z0-9-]{2,31})(?:[/?#]([^\s]*))?/i) ?? raw.match(/^choremaxx:\/\/r\/([A-Za-z0-9-]{2,31})(?:[/?#]([^\s]*))?/i);
  if (!m) return null;
  const code = normalizePromoCode(m[1]);
  if (!code) return null;
  const k = (m[2] ?? '').match(/(?:^|[?&])k=([0-9a-f-]{36})/i)?.[1] ?? null;
  return { code, click: k && UUID.test(k) ? k : null };
}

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

export type PromoSource = 'code' | 'link' | 'paste' | 'picker';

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

export type PromoOptions = {
  eligible: boolean;
  linked?: string | null;
  promoters?: { code: string; name: string }[];
};

/** Whether to ask "who sent you?" for this household, and the promoters to offer. */
export async function fetchPromoOptions(householdId: string): Promise<PromoOptions> {
  if (isMockMode() || !isPersistedHouseholdId(householdId)) return { eligible: false };
  const sb = getConfiguredSupabase('promo');
  const { data, error } = await (sb.rpc as unknown as (
    fn: string,
    args: Record<string, unknown>
  ) => Promise<{ data: unknown; error: { message: string } | null }>)('promo_options', { p_household: householdId });
  if (error || !data) return { eligible: false };
  return data as PromoOptions;
}

const DISMISS_KEY = 'orbit.promoPromptDone.';

export async function isPromoPromptDone(householdId: string) {
  return (await AsyncStorage.getItem(DISMISS_KEY + householdId).catch(() => null)) === '1';
}

export async function markPromoPromptDone(householdId: string) {
  await AsyncStorage.setItem(DISMISS_KEY + householdId, '1').catch(() => undefined);
}
