/**
 * "Halloween / Thanksgiving / Christmas / New Year / Lunar New Year is here" — the seasonal card that turns the theme on.
 * Shows on Home until it's answered, and stays in Activity for the whole season as the on/off
 * button. Renders nothing out of season.
 */
import * as Haptics from 'expo-haptics';
import { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  FadeInDown,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
  ZoomIn,
} from 'react-native-reanimated';

import { AppText as Text } from '@/components/orbit/app-text';
import { Moji } from '@/components/orbit/moji/moji';
import { HalloweenKitten } from '@/components/orbit/seasonal/halloween-decor';
import { Holly, MapleLeafShape, SeasonMascot } from '@/components/orbit/seasonal/season-decor';
import { LanternShape, PlumBlossom } from '@/components/orbit/seasonal/celebration-decor';
import {
  bigDayPassed,
  daysUntil,
  lunarAnimal,
  seasonCountdown,
  dismissSeasonCard,
  SEASON_MASCOT,
  seasonSurface,
  setSeason,
  useSeasonal,
  type SeasonId,
} from '@/lib/theme/seasonal';
import { useOrbitOptional } from '@/store/orbit-store';

const COPY: Record<
  SeasonId,
  { name: string; bigDay: string; on: (m: string) => string; off: (m: string) => string }
> = {
  halloween: {
    name: 'Halloween',
    bigDay: 'Tonight’s the night',
    on: (m) => `Bats, cobwebs and a little ${m} all over the app. It leaves on its own on November 1.`,
    off: (m) => `Try the spooky theme: bats, cobwebs and a little ${m} for your color. Turn it off any time.`,
  },
  thanksgiving: {
    name: 'Thanksgiving',
    bigDay: 'Happy Thanksgiving',
    on: (m) =>
      `Harvest colors, falling leaves and a ${m} all over the app. It leaves on its own the Monday after Thanksgiving.`,
    off: (m) => `Try the harvest theme: warm colors, falling leaves and a ${m} for your color. Turn it off any time.`,
  },
  christmas: {
    name: 'Christmas',
    bigDay: 'Merry Christmas',
    on: (m) =>
      `Snow, twinkling lights, Rudolph’s sleigh and a ${m} all over the app. It packs up on its own on January 7.`,
    off: (m) =>
      `Try the Christmas theme: snow, twinkling lights, Rudolph’s sleigh, a peeking elf and a ${m} for your color. Turn it off any time.`,
  },
  newyear: {
    name: 'New Year',
    bigDay: 'Happy New Year',
    on: (m) =>
      `Midnight blue, confetti, fireworks and a ${m} all over the app. It packs up on its own on January 11.`,
    off: (m) =>
      `Try the New Year theme: midnight blue, confetti, fireworks, a party hat on the house and a ${m} for your color. Turn it off any time.`,
  },
  lunar: {
    name: 'Lunar New Year',
    bigDay: 'Happy Lunar New Year',
    on: (m) =>
      `Red and gold, swaying lanterns, plum blossoms and a ${m} all over the app. It packs up on its own after the Lantern Festival.`,
    off: (m) =>
      `Try the Lunar New Year theme: red and gold, swaying lanterns, plum blossoms and a ${m} for your color. Turn it off any time.`,
  },
};

export function SeasonCard({ placement }: { placement: 'home' | 'activity' }) {
  const state = useSeasonal();
  const orbit = useOrbitOptional();
  const season = state.season;
  if (!season) return null;
  if (placement === 'home' && state.answered) return null;

  const palette = orbit?.accentTheme.id ?? 'coral';
  const mascot = SEASON_MASCOT[season][palette];
  const copy = COPY[season];
  const surface = seasonSurface(season, palette);
  const days = daysUntil(season);
  const accent = orbit?.accentTheme.primary ?? surface.cardEdge;
  const on = state.active === season;
  // New Year stays up a week into January; the lunar theme stays up to the Lantern Festival.
  const after = bigDayPassed(season);
  const animal = lunarAnimal(new Date().getFullYear());

  const turn = (next: boolean) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    void setSeason(season, next);
  };

  return (
    <Animated.View entering={FadeInDown.springify()} style={[styles.card, { backgroundColor: surface.card }]}>
      <View style={styles.corner}>
        {season === 'halloween' ? (
          <HalloweenKitten size={72} />
        ) : season === 'christmas' ? (
          <Holly size={56} />
        ) : season === 'newyear' ? (
          <View style={{ transform: [{ rotate: '-14deg' }], opacity: 0.9 }}>
            <Moji name="fireworks" size={58} />
          </View>
        ) : season === 'lunar' ? (
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2, paddingRight: 6, paddingBottom: 10 }}>
            <PlumBlossom size={20} />
            <LanternShape size={30} />
          </View>
        ) : (
          <View style={{ transform: [{ rotate: '-18deg' }] }}>
            <MapleLeafShape size={52} color="#E8703F" />
          </View>
        )}
      </View>
      <View style={styles.head}>
        <Animated.View entering={ZoomIn.delay(150).springify()}>
          <Moji name={mascot.moji} size={34} />
        </Animated.View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: surface.text }]}>
            {on ? `${copy.name} is on` : `${copy.name} is here`}
          </Text>
          <Text style={[styles.sub, { color: surface.cardSub }]}>
            {after
              ? season === 'lunar'
                ? animal
                  ? `Year of the ${animal}`
                  : copy.bigDay
                : copy.bigDay
              : days === 0
                ? copy.bigDay
                : days === 1
                  ? '1 day to go'
                  : `${days} days to go`}
          </Text>
        </View>
      </View>
      <Text style={[styles.body, { color: surface.cardBody }]}>
        {on ? copy.on(mascot.name) : copy.off(mascot.name)}
      </Text>
      <View style={styles.row}>
        <Pressable
          onPress={() => turn(!on)}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.pill,
            { backgroundColor: on ? 'rgba(255,255,255,0.14)' : accent, transform: [{ scale: pressed ? 0.95 : 1 }] },
          ]}>
          <Text style={styles.pillText}>{on ? 'Turn it off' : 'Turn it on'}</Text>
        </Pressable>
        {!on && placement === 'home' ? (
          <Pressable
            onPress={() => void dismissSeasonCard(season)}
            accessibilityRole="button"
            style={({ pressed }) => [styles.pill, styles.alt, { transform: [{ scale: pressed ? 0.95 : 1 }] }]}>
            <Text style={styles.pillText}>Not now</Text>
          </Pressable>
        ) : null}
      </View>
    </Animated.View>
  );
}

/** Today's advent dot: a gold star that twinkles. */
function TodayStar() {
  const reduce = useReducedMotion();
  const s = useSharedValue(1);
  useEffect(() => {
    if (reduce) return;
    s.value = withRepeat(withSequence(withTiming(1.35, { duration: 700 }), withTiming(1, { duration: 700 })), -1);
    return () => cancelAnimation(s);
  }, [reduce, s]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  return (
    <Animated.View style={style}>
      <Moji name="star" size={14} />
    </Animated.View>
  );
}

/**
 * Home's countdown, shown while Christmas, New Year or Lunar New Year is on. Christmas sleeps
 * until the day with an advent row (December 1 to 24); New Year counts to midnight; Lunar
 * New Year counts to the day with the year's animal, then to the Lantern Festival.
 */
export function SeasonCountdownCard() {
  const state = useSeasonal();
  const orbit = useOrbitOptional();
  const season = state.active;
  const info = season ? seasonCountdown(season) : null;
  if (!season || !info) return null;
  const palette = orbit?.accentTheme.id ?? 'coral';
  const surface = seasonSurface(season, palette);
  return (
    <Animated.View
      entering={FadeInDown.springify()}
      accessibilityRole="summary"
      accessibilityLabel={`${info.title}. ${info.sub}`}
      style={[styles.card, styles.countdown, { backgroundColor: surface.card, borderColor: `${surface.cardEdge}99` }]}>
      <View style={styles.mascot}>
        <SeasonMascot size={46} season={season} />
      </View>
      <View style={styles.head}>
        <Moji name={info.moji} size={30} />
        <View style={{ flex: 1, paddingRight: 58 }}>
          <Text style={[styles.title, { color: surface.text }]}>{info.title}</Text>
          <Text style={[styles.sub, { color: surface.cardSub }]}>{info.sub}</Text>
        </View>
      </View>
      {info.advent ? (
        <View style={styles.advent} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {Array.from({ length: 24 }, (_, i) => {
            const n = i + 1;
            if (n === info.advent) return <TodayStar key={n} />;
            return (
              <View
                key={n}
                style={[
                  styles.adventDot,
                  n < info.advent!
                    ? { backgroundColor: surface.cardEdge }
                    : { backgroundColor: 'transparent', borderColor: `${surface.cardSub}55`, borderWidth: 1 },
                ]}
              />
            );
          })}
        </View>
      ) : null}
    </Animated.View>
  );
}

/** @deprecated The countdown now covers Christmas, New Year and Lunar New Year. */
export const ChristmasCountdownCard = SeasonCountdownCard;

/** @deprecated The card now covers every season. */
export const HalloweenCard = SeasonCard;

const styles = StyleSheet.create({
  card: {
    borderCurve: 'continuous',
    borderRadius: 22,
    gap: 10,
    overflow: 'hidden',
    padding: 16,
  },
  corner: { bottom: -6, position: 'absolute', right: -2 },
  head: { alignItems: 'center', flexDirection: 'row', gap: 10 },
  title: { fontSize: 20, fontWeight: '700' },
  sub: { fontSize: 13 },
  body: { fontSize: 15, lineHeight: 20, paddingRight: 56 },
  row: { flexDirection: 'row', gap: 8 },
  pill: { borderRadius: 999, minHeight: 40, justifyContent: 'center', paddingHorizontal: 16 },
  alt: { backgroundColor: 'rgba(255,255,255,0.14)' },
  pillText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  countdown: { borderWidth: 1 },
  mascot: { position: 'absolute', right: 12, top: 10 },
  advent: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', paddingRight: 2 },
  adventDot: { borderRadius: 3.5, height: 7, width: 7 },
});
