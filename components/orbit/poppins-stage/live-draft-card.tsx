/**
 * The card while words are still coming in.
 *
 * It's drawn in the same shell as the real card (IuiCard, same accent and kicker), so when
 * the sentence ends the real card simply takes its place: what was already said is already
 * there. Fields not said yet sit as soft placeholders ("Who?", "When?"); the name pulses
 * while the person is mid-sentence. Nothing on it can be tapped or saved — it only shows
 * what Poppins has understood so far.
 */
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
// No entering/exiting/layout animations: anything that animates on mount in the stage
// crashed under a live WebRTC session (see webrtc-teardown.test). Only the in-place pulse.
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { AppText as Text } from '@/components/orbit/app-text';
import { IuiCard } from '@/components/orbit/poppins-stage/iui-card';
import { stageAccent, stageFill } from '@/constants/iui-stage';
import { readLiveDraft, type LiveDraft } from '@/lib/poppins/live-draft';
import type { HouseholdIntentOpts } from '@/lib/poppins/ui-intent';
import { useOrbitColors } from '@/lib/theme/use-orbit-colors';

const SCENE_FOR: Record<LiveDraft['kind'], { scene: string; write: string; kicker: string }> = {
  task: { scene: 'task_compose', write: 'create_task', kicker: 'New task' },
  grocery: { scene: 'grocery_add', write: 'add_grocery', kicker: 'Groceries' },
  event: { scene: 'calendar_zoom', write: 'create_event', kicker: 'Calendar' },
  other: { scene: 'thinking', write: '', kicker: 'Poppins' },
};

/** Re-read at most every ~120 ms: partial transcripts arrive faster than anyone can read. */
function useSettledText(text: string, ms = 120): string {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    if (!text) {
      setSettled('');
      return;
    }
    const t = setTimeout(() => setSettled(text), ms);
    return () => clearTimeout(t);
  }, [text, ms]);
  return settled;
}

export function LiveDraftCard({ text, opts }: { text: string; opts: HouseholdIntentOpts }) {
  const { c, isDark } = useOrbitColors();
  const settled = useSettledText(text);
  const draft = useMemo(() => (settled ? readLiveDraft(settled, opts) : null), [settled, opts]);
  // Keep the last reading on screen through a brief gap (a dropped partial), so the card
  // doesn't blink out mid-sentence.
  const [last, setLast] = useState<LiveDraft | null>(null);
  useEffect(() => {
    if (draft) setLast(draft);
    else if (!settled) setLast(null);
  }, [draft, settled]);
  const shown = draft ?? (settled ? last : null);

  const pulse = useSharedValue(1);
  useEffect(() => {
    pulse.value = shown?.listening ? withRepeat(withTiming(0.45, { duration: 650 }), -1, true) : withTiming(1);
  }, [shown?.listening, pulse]);
  const pulseStyle = useAnimatedStyle(() => ({ opacity: pulse.value }));

  if (!shown) return null;
  const look = SCENE_FOR[shown.kind];
  const accent = stageAccent(look.scene, look.write, isDark);
  const fill = stageFill(look.scene, look.write);

  return (
    <View>
      <IuiCard
        accent={accent}
        fillAccent={fill}
        kicker={look.kicker}
        countLabel={shown.more ? `+${shown.more} more` : undefined}
        accessibilityLabel={`Poppins is reading: ${shown.title || 'listening'}`}>
        <View style={styles.body} pointerEvents="none">
          {shown.title ? (
            <Animated.Text
              key="title"
              style={[styles.title, { color: c.text }, shown.listening ? pulseStyle : null]}
              numberOfLines={2}>
              {shown.title}
            </Animated.Text>
          ) : (
            <Animated.View style={[styles.titleGhost, { backgroundColor: `${fill}26` }, pulseStyle]} />
          )}
          {shown.kind === 'task' || shown.kind === 'event' ? (
            <View style={styles.row}>
              <Slot label={shown.who ?? 'Who?'} filled={Boolean(shown.who)} accent={fill} />
              <Slot label={shown.when ?? 'When?'} filled={Boolean(shown.when)} accent={fill} />
            </View>
          ) : null}
          <Text style={[styles.status, { color: c.textSubtle }]}>
            {shown.listening ? 'Listening…' : 'Got it'}
          </Text>
        </View>
      </IuiCard>
    </View>
  );
}

function Slot({ label, filled, accent }: { label: string; filled: boolean; accent: string }) {
  const { c } = useOrbitColors();
  return (
    <View
      style={[
        styles.slot,
        filled
          ? { backgroundColor: `${accent}2E`, borderColor: `${accent}66` }
          : { backgroundColor: 'transparent', borderColor: `${accent}40`, borderStyle: 'dashed' },
      ]}>
      <Text style={[styles.slotText, { color: filled ? c.text : c.textSubtle }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: 10, paddingVertical: 4 },
  title: { fontSize: 22, fontWeight: '700', letterSpacing: -0.3 },
  titleGhost: { borderRadius: 8, height: 26, width: '58%' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  slot: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 6 },
  slotText: { fontSize: 14, fontWeight: '600' },
  status: { fontSize: 12 },
});
