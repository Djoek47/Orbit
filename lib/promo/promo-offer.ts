/**
 * A promoter's offer code for the paywall (e.g. HSQ: $39.99 for the first year on Yearly).
 *
 * Where it comes from, first match wins:
 *  - a code the person typed in "Have a code?" (kept on the phone),
 *  - the household's promoter,
 *  - a promoter link opened on this phone.
 *
 * Typing a code keeps any free trial running: the code is saved and the household is credited
 * to the promoter; the offer price is used when they subscribe (now or when the trial ends).
 * Paying it opens the App Store with the code filled in; Apple charges the offer price.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking, Platform } from 'react-native';

import { isPersistedHouseholdId } from '@/lib/household/persisted-household-id';
import { claimPromoCode, peekPendingPromo } from '@/lib/promo/promo-code';
import { getConfiguredSupabase, isMockMode } from '@/repositories/repository-utils';

const APP_STORE_ID = '6796850110';
const SAVED_CODE_KEY = 'orbit.savedOfferCode';

export type PromoOffer = { code: string; from: string; price: string };

type OfferRow = { ok?: boolean; code?: string; from?: string; price?: number; promoter?: string };

async function callOffer(householdId: string | null | undefined, code: string | null): Promise<OfferRow | null> {
  const sb = getConfiguredSupabase('promo');
  const { data, error } = await (sb.rpc as unknown as (
    fn: string,
    args: Record<string, unknown>
  ) => Promise<{ data: unknown; error: { message: string } | null }>)('promo_offer', {
    p_household: householdId && isPersistedHouseholdId(householdId) ? householdId : null,
    p_code: code,
  });
  if (error || !data) return null;
  const d = data as OfferRow;
  return d.ok && d.code && d.price != null ? d : null;
}

function toOffer(d: OfferRow): PromoOffer {
  return { code: d.code!, from: d.from ?? '', price: `$${Number(d.price).toFixed(2)}` };
}

export async function fetchPromoOffer(householdId: string | null | undefined): Promise<PromoOffer | null> {
  // Offer codes are App Store offers; Android gets its own once Play promo codes exist.
  if (Platform.OS !== 'ios' || isMockMode()) return null;
  const saved = await AsyncStorage.getItem(SAVED_CODE_KEY).catch(() => null);
  const pending = saved ? null : await peekPendingPromo().catch(() => null);
  const d = await callOffer(householdId, saved ?? pending?.code ?? null).catch(() => null);
  return d ? toOffer(d) : null;
}

export type ApplyCodeResult =
  | { kind: 'offer'; offer: PromoOffer }
  | { kind: 'unknown' }
  | { kind: 'error' };

/**
 * "Have a code?" → typed code. A promoter's code (e.g. HSQ) is saved and the household credited;
 * the paywall then shows the offer price. Anything else may be an App Store code: the caller
 * offers Apple's own code sheet.
 */
export async function applyTypedCode(householdId: string | null | undefined, raw: string): Promise<ApplyCodeResult> {
  const code = String(raw ?? '').trim();
  if (!code) return { kind: 'unknown' };
  if (isMockMode()) return { kind: 'unknown' };
  let d: OfferRow | null;
  try {
    d = await callOffer(null, code);
  } catch {
    return { kind: 'error' };
  }
  if (!d) return { kind: 'unknown' };
  await AsyncStorage.setItem(SAVED_CODE_KEY, code).catch(() => undefined);
  if (householdId && d.promoter) {
    await claimPromoCode(householdId, d.promoter, 'code').catch(() => null);
  }
  return { kind: 'offer', offer: toOffer(d) };
}

/** Opens Apple's redeem page with the code already filled in. */
export async function openOfferRedeem(code: string) {
  const url = `https://apps.apple.com/redeem?ctx=offercodes&id=${APP_STORE_ID}&code=${encodeURIComponent(code)}`;
  await Linking.openURL(url);
}
