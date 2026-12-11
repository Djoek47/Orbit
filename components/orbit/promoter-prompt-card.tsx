/**
 * "Who sent you to Choremaxx?" — asked once, on Home, to whoever manages a new household that
 * no promoter has been credited for yet. Nobody types anything:
 *  - Paste: Apple's own paste button (no permission pop-up). The promoter's web page copied its
 *    exact link when they tapped the App Store button, so one tap credits that link and tag.
 *  - Or tap the promoter's name, or "No one".
 * Hidden when a link already did the job, the household is older than 30 days, or after an answer.
 */
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeOut } from 'react-native-reanimated';

import { AppText as Text } from '@/components/orbit/app-text';
import {
  claimPromoCode,
  fetchPromoOptions,
  isPromoPromptDone,
  markPromoPromptDone,
  parsePromoLink,
  peekPendingPromo,
  type PromoOptions,
  type PromoSource,
} from '@/lib/promo/promo-code';
import { useOrbit } from '@/store/orbit-store';

export function PromoterPromptCard() {
  const { household, permissions, accentTheme, orbitPalette } = useOrbit();
  const householdId = household.id;
  const [options, setOptions] = useState<PromoOptions | null>(null);
  const [linkWaiting, setLinkWaiting] = useState(false);
  const [thanks, setThanks] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setOptions(null);
    if (!householdId || !permissions.canManageHousehold) return;
    (async () => {
      if (await isPromoPromptDone(householdId)) return;
      // A link opened with the app installed is claimed on its own (tabs layout).
      if (await peekPendingPromo()) return;
      const o = await fetchPromoOptions(householdId).catch(() => ({ eligible: false }) as PromoOptions);
      if (!alive) return;
      if (!o.eligible) {
        if (o.linked) void markPromoPromptDone(householdId);
        return;
      }
      // Asking whether there is text on the clipboard reads nothing and shows no pop-up.
      const hasLink = Platform.OS === 'ios' ? await Clipboard.hasStringAsync().catch(() => false) : false;
      if (!alive) return;
      setLinkWaiting(hasLink && Clipboard.isPasteButtonAvailable);
      setOptions(o);
    })();
    return () => {
      alive = false;
    };
  }, [householdId, permissions.canManageHousehold]);

  if (!householdId || (!options && !thanks)) return null;

  const finish = () => void markPromoPromptDone(householdId);

  const claim = async (code: string, source: PromoSource, click: string | null = null) => {
    setBusy(true);
    setNote(null);
    const result = await claimPromoCode(householdId, code, source, click).catch(() => null);
    setBusy(false);
    if (result?.ok || result?.reason === 'already_set') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      finish();
      setThanks(result.name ?? code);
      setOptions(null);
      setTimeout(() => setThanks(null), 3500);
    } else if (result?.reason === 'unknown_code') {
      setNote('That link isn’t active anymore. Pick a name below instead.');
    } else {
      setNote('Couldn’t save that. Try again in a moment.');
    }
  };

  if (thanks) {
    return (
      <Animated.View exiting={FadeOut} style={[styles.card, { backgroundColor: orbitPalette.card, borderColor: orbitPalette.border }]}>
        <Text style={[styles.title, { color: orbitPalette.text }]}>Thanks! {thanks} gets the credit.</Text>
      </Animated.View>
    );
  }

  const promoters = options?.promoters ?? [];
  return (
    <Animated.View
      entering={FadeInDown.springify()}
      exiting={FadeOut}
      style={[styles.card, { backgroundColor: orbitPalette.card, borderColor: orbitPalette.border }]}>
      <Text style={[styles.title, { color: orbitPalette.text }]}>Did someone send you to Choremaxx?</Text>
      <Text style={[styles.sub, { color: orbitPalette.textMuted }]}>
        {linkWaiting ? 'Came from a creator’s link? Tap Paste. Or tap their name.' : 'Tap their name so they get credit.'}
      </Text>

      {linkWaiting ? (
        <Clipboard.ClipboardPasteButton
          style={styles.paste}
          acceptedContentTypes={['url', 'plain-text']}
          displayMode="iconAndLabel"
          cornerStyle="capsule"
          backgroundColor={accentTheme.primary}
          foregroundColor="#FFFFFF"
          onPress={(data) => {
            const text = data.type === 'text' ? data.text : '';
            const parsed = parsePromoLink(text);
            if (parsed) void claim(parsed.code, 'paste', parsed.click);
            else {
              setLinkWaiting(false);
              setNote('That wasn’t a Choremaxx link. Pick a name below instead.');
            }
          }}
        />
      ) : null}

      <View style={styles.row}>
        {promoters.map((p) => (
          <Pressable
            key={p.code}
            disabled={busy}
            onPress={() => void claim(p.code, 'picker')}
            style={({ pressed }) => [styles.chip, { backgroundColor: `${accentTheme.primary}22`, opacity: pressed || busy ? 0.6 : 1 }]}>
            <Text style={[styles.chipText, { color: accentTheme.primary }]}>{p.name}</Text>
          </Pressable>
        ))}
        <Pressable
          disabled={busy}
          onPress={() => {
            finish();
            setOptions(null);
          }}
          style={({ pressed }) => [styles.chip, { backgroundColor: orbitPalette.backgroundSoft, opacity: pressed ? 0.6 : 1 }]}>
          <Text style={[styles.chipText, { color: orbitPalette.textMuted }]}>No one</Text>
        </Pressable>
      </View>
      {note ? <Text style={[styles.sub, { color: orbitPalette.textMuted }]}>{note}</Text> : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderCurve: 'continuous',
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 10,
    padding: 16,
  },
  title: { fontSize: 18, fontWeight: '700' },
  sub: { fontSize: 14, lineHeight: 19 },
  paste: { alignSelf: 'flex-start', height: 44, width: 140 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderRadius: 999, justifyContent: 'center', minHeight: 40, paddingHorizontal: 16 },
  chipText: { fontSize: 15, fontWeight: '700' },
});
