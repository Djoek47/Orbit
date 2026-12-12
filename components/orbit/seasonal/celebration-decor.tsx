/**
 * Decorations for the two winter celebrations. Like season-decor.tsx, nothing here takes
 * touches and all motion stops under Reduce Motion.
 *
 *   New Year        confetti drifting down, fireworks blooming high in the sky now and then,
 *                   a champagne-gold garland of stars under the header, a party popper on buttons
 *   Lunar New Year  plum blossom petals drifting, red lanterns swaying under the header,
 *                   a gold-tasselled lantern on buttons
 */
import { useEffect, useMemo } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';

import { Moji } from '@/components/orbit/moji/moji';

/** Same deterministic spread as the snow: the sky looks the same each launch, never clumps. */
const rand = (i: number, k: number, seed = 12.9898) => ((Math.sin((i + 1) * seed * k) * 43758.5453) % 1 + 1) % 1;

// ── Shapes ───────────────────────────────────────────────────────────────────────────────

/** Five round petals around a gold heart: a plum blossom, the flower of the new year. */
export function PlumBlossom({ size = 16, color = '#F7A8C8' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="-10 -10 20 20">
      {[0, 72, 144, 216, 288].map((r) => (
        <Ellipse key={r} cx={0} cy={-5} rx={3.6} ry={4.4} fill={color} transform={`rotate(${r})`} />
      ))}
      <Circle r={2.6} fill="#F0C45C" />
      <Circle r={1.1} fill="#C0262D" />
    </Svg>
  );
}

/** A red paper lantern with gold caps and a tassel. */
export function LanternShape({ size = 22 }: { size?: number }) {
  return (
    <Svg width={size} height={size * 1.45} viewBox="0 0 20 29">
      <Rect x={9.4} y={0} width={1.2} height={3} fill="#F0C45C" />
      <Rect x={5.5} y={2.6} width={9} height={2.2} rx={0.8} fill="#F0C45C" />
      <Ellipse cx={10} cy={12} rx={9} ry={8} fill="#D7262E" />
      <Ellipse cx={10} cy={12} rx={4.4} ry={8} fill="#A8141C" />
      <Ellipse cx={10} cy={12} rx={1.8} ry={8} fill="#D7262E" />
      <Ellipse cx={6} cy={9} rx={1.6} ry={2.6} fill="#FFFFFF" opacity={0.18} />
      <Rect x={5.5} y={19.2} width={9} height={2.2} rx={0.8} fill="#F0C45C" />
      <Path d="M8.6 21.4 L11.4 21.4 L12 28.4 L8 28.4 Z" fill="#F0C45C" />
    </Svg>
  );
}

/** A four-point sparkle star for the New Year garland. */
function SparkleStar({ size = 10, color = '#E8C878' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="-10 -10 20 20">
      <Path d="M0 -10 C1 -2 2 -1 10 0 C2 1 1 2 0 10 C-1 2 -2 1 -10 0 C-2 -1 -1 -2 0 -10 Z" fill={color} />
    </Svg>
  );
}

// ── Falling things ───────────────────────────────────────────────────────────────────────

const CONFETTI = ['#E8C878', '#F2D27A', '#9DB8FF', '#D7A6FF', '#F7B98A', '#FFFFFF', '#7FE0C8'];

type Piece = { x: number; size: number; delay: number; duration: number; sway: number; spin: number; color: string; round: boolean };

function Drifter({ piece, height, children }: { piece: Piece; height: number; children: React.ReactNode }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(piece.delay, withRepeat(withTiming(1, { duration: piece.duration, easing: Easing.linear }), -1));
    return () => cancelAnimation(t);
  }, [piece, t]);
  const style = useAnimatedStyle(() => ({
    opacity: t.value < 0.04 ? t.value * 25 : t.value > 0.9 ? (1 - t.value) * 10 : 1,
    transform: [
      { translateX: piece.x + Math.sin(t.value * Math.PI * 4) * piece.sway },
      { translateY: -24 + t.value * (height + 48) },
      { rotate: `${t.value * piece.spin}deg` },
      // A flat strip tumbling: it narrows and widens as it turns.
      { scaleX: piece.round ? 1 : 0.35 + 0.65 * Math.abs(Math.cos(t.value * Math.PI * 6)) },
    ],
  }));
  return <Animated.View style={[styles.faller, style]}>{children}</Animated.View>;
}

/** Confetti strips and dots drifting down the screen. */
export function Confetti({ count = 18 }: { count?: number }) {
  const { width, height } = useWindowDimensions();
  const pieces = useMemo<Piece[]>(
    () =>
      Array.from({ length: count }, (_, i) => ({
        x: ((i + 0.5) / count) * width + (rand(i, 1) - 0.5) * (width / count),
        size: 5 + rand(i, 2) * 5,
        delay: rand(i, 3) * 11000,
        duration: 10000 + rand(i, 4) * 6000,
        sway: 12 + rand(i, 5) * 16,
        spin: 180 + rand(i, 6) * 360,
        color: CONFETTI[i % CONFETTI.length]!,
        round: i % 4 === 0,
      })),
    [count, width]
  );
  if (useReducedMotion()) return null;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: 0.75 }]}>
      {pieces.map((p, i) => (
        <Drifter key={i} piece={p} height={height}>
          <View
            style={
              p.round
                ? { backgroundColor: p.color, borderRadius: p.size / 2, height: p.size * 0.8, width: p.size * 0.8 }
                : { backgroundColor: p.color, borderRadius: 1, height: p.size * 1.6, width: p.size * 0.55 }
            }
          />
        </Drifter>
      ))}
    </View>
  );
}

const BLOSSOM = ['#F7A8C8', '#FBC7DA', '#FFFFFF', '#F48FB1'];

/** Plum blossoms and loose petals drifting slowly. */
export function BlossomFall({ count = 9 }: { count?: number }) {
  const { width, height } = useWindowDimensions();
  const pieces = useMemo<Piece[]>(
    () =>
      Array.from({ length: count }, (_, i) => ({
        x: ((i + 0.5) / count) * width + (rand(i, 1, 78.233) - 0.5) * (width / count),
        size: i % 3 === 0 ? 14 + rand(i, 2, 78.233) * 6 : 6 + rand(i, 2, 78.233) * 4,
        delay: rand(i, 3, 78.233) * 14000,
        duration: 13000 + rand(i, 4, 78.233) * 7000,
        sway: 18 + rand(i, 5, 78.233) * 16,
        spin: 120 + rand(i, 6, 78.233) * 200,
        color: BLOSSOM[i % BLOSSOM.length]!,
        round: true,
      })),
    [count, width]
  );
  if (useReducedMotion()) return null;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: 0.7 }]}>
      {pieces.map((p, i) => (
        <Drifter key={i} piece={p} height={height}>
          {i % 3 === 0 ? (
            <PlumBlossom size={p.size} color={p.color} />
          ) : (
            <View style={{ backgroundColor: p.color, borderRadius: p.size, borderTopRightRadius: 1, height: p.size, width: p.size * 0.7 }} />
          )}
        </Drifter>
      ))}
    </View>
  );
}

// ── Fireworks ────────────────────────────────────────────────────────────────────────────

const FIREWORK_COLORS = ['#E8C878', '#9DB8FF', '#D7A6FF', '#F7B98A', '#7FE0C8'];
const RAYS = 12;

/** One firework: a quiet pause, then rays bloom out, sag a little and fade. Loops forever. */
function Firework({ x, y, size, color, delay, every }: { x: number; y: number; size: number; color: string; delay: number; every: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(
      delay,
      withRepeat(
        withSequence(
          withTiming(1, { duration: 1500, easing: Easing.out(Easing.cubic) }),
          withTiming(1, { duration: every }),
          withTiming(0, { duration: 0 })
        ),
        -1
      )
    );
    return () => cancelAnimation(t);
  }, [delay, every, t]);
  const bloom = useAnimatedStyle(() => ({
    opacity: t.value <= 0 || t.value >= 1 ? 0 : t.value < 0.15 ? t.value / 0.15 : 1 - (t.value - 0.15) / 0.85,
    transform: [{ translateY: t.value * 8 }, { scale: 0.2 + t.value * 0.8 }],
  }));
  return (
    <Animated.View style={[styles.firework, { left: x - size / 2, top: y - size / 2, width: size, height: size }, bloom]}>
      <Svg width={size} height={size} viewBox="-20 -20 40 40">
        <G>
          {Array.from({ length: RAYS }, (_, i) => {
            const a = (i / RAYS) * 360;
            return (
              <G key={i} transform={`rotate(${a})`}>
                <Rect x={-0.7} y={-17} width={1.4} height={7} rx={0.7} fill={color} />
                <Circle cx={0} cy={-18.4} r={1.4} fill={color} />
              </G>
            );
          })}
          <Circle r={2.2} fill="#FFFFFF" opacity={0.9} />
        </G>
      </Svg>
    </Animated.View>
  );
}

/** Three fireworks taking turns high on the screen, well away from the content in the middle. */
export function FireworkSky({ top = 80 }: { top?: number }) {
  const { width } = useWindowDimensions();
  if (useReducedMotion()) return null;
  const spots = [
    { x: width * 0.18, y: top + 40, size: 74, delay: 1200 },
    { x: width * 0.8, y: top + 18, size: 92, delay: 4600 },
    { x: width * 0.55, y: top + 70, size: 60, delay: 8100 },
  ];
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {spots.map((s, i) => (
        <Firework key={i} {...s} color={FIREWORK_COLORS[i % FIREWORK_COLORS.length]!} every={9000} />
      ))}
    </View>
  );
}

// ── Garlands under the header ────────────────────────────────────────────────────────────

function Twinkle({ index, children }: { index: number; children: React.ReactNode }) {
  const s = useSharedValue(1);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (reduce) return;
    s.value = withDelay(
      (index % 4) * 450,
      withRepeat(withSequence(withTiming(0.55, { duration: 1100 }), withTiming(1, { duration: 1100 })), -1)
    );
    return () => cancelAnimation(s);
  }, [index, reduce, s]);
  const style = useAnimatedStyle(() => ({ opacity: s.value, transform: [{ scale: 0.8 + 0.2 * s.value }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

/** A thin champagne-gold string with twinkling stars, hung just under the header. */
export function StarGarland({ top = 0 }: { top?: number }) {
  const { width } = useWindowDimensions();
  const count = Math.max(6, Math.round(width / 40));
  const sag = 5;
  const wire = `M0 2 ${Array.from({ length: count }, (_, i) => {
    const x0 = (i / count) * width;
    const x1 = ((i + 1) / count) * width;
    return `Q ${(x0 + x1) / 2} ${2 + sag} ${x1} 2`;
  }).join(' ')}`;
  return (
    <View pointerEvents="none" style={[styles.garland, { top }]}>
      <Svg width={width} height={sag + 8} style={StyleSheet.absoluteFill}>
        <Path d={wire} stroke="rgba(232,200,120,0.7)" strokeWidth={1.1} fill="none" />
      </Svg>
      {Array.from({ length: count }, (_, i) => {
        const x = ((i + 0.5) / count) * width;
        const big = i % 2 === 0;
        return (
          <View key={i} style={{ left: x - (big ? 6 : 4), position: 'absolute', top: sag * 0.5 }}>
            <Twinkle index={i}>
              <SparkleStar size={big ? 12 : 8} color={big ? '#E8C878' : '#FFFFFF'} />
            </Twinkle>
          </View>
        );
      })}
    </View>
  );
}

/** One lantern on a cord, swaying from its top. */
function SwayingLantern({ x, drop, size, index }: { x: number; drop: number; size: number; index: number }) {
  const t = useSharedValue(0);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (reduce) return;
    t.value = withDelay(
      index * 520,
      withRepeat(
        withSequence(
          withTiming(1, { duration: 2400, easing: Easing.inOut(Easing.sin) }),
          withTiming(-1, { duration: 2400, easing: Easing.inOut(Easing.sin) })
        ),
        -1,
        true
      )
    );
    return () => cancelAnimation(t);
  }, [index, reduce, t]);
  const total = drop + size * 1.45;
  // Swings from where the cord meets the header.
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${t.value * 5}deg` }] }));
  return (
    <Animated.View style={[styles.lantern, { left: x - size / 2, width: size, height: total }, style]}>
      <View style={[styles.cord, { height: drop, left: size / 2 - 0.5 }]} />
      <View style={{ position: 'absolute', top: drop }}>
        <LanternShape size={size} />
      </View>
    </Animated.View>
  );
}

/**
 * Red lanterns hanging under the header at the edges, where they frame the page without
 * covering the title or the content.
 */
export function HangingLanterns({ top = 0 }: { top?: number }) {
  const { width } = useWindowDimensions();
  const hangs = [
    { x: 22, drop: 6, size: 18 },
    { x: 48, drop: 16, size: 14 },
    { x: width - 48, drop: 16, size: 14 },
    { x: width - 22, drop: 6, size: 18 },
  ];
  return (
    <View pointerEvents="none" style={[styles.lanterns, { top }]}>
      {hangs.map((h, i) => (
        <SwayingLantern key={i} index={i} {...h} />
      ))}
    </View>
  );
}

// ── Buttons ──────────────────────────────────────────────────────────────────────────────

export function NewYearButtonDecor() {
  return (
    <View pointerEvents="none" style={[styles.buttonCorner, { transform: [{ rotate: '-12deg' }] }]}>
      <Moji name="partyPopper" size={22} />
    </View>
  );
}

export function LunarButtonDecor() {
  return (
    <View pointerEvents="none" style={[styles.buttonCorner, { top: -12 }]}>
      <LanternShape size={15} />
    </View>
  );
}

const styles = StyleSheet.create({
  faller: { left: 0, position: 'absolute', top: 0 },
  firework: { position: 'absolute' },
  garland: { height: 22, left: 0, position: 'absolute', right: 0 },
  lanterns: { height: 60, left: 0, position: 'absolute', right: 0 },
  lantern: { position: 'absolute', top: 0, transformOrigin: 'top' },
  cord: { backgroundColor: 'rgba(240,196,92,0.85)', position: 'absolute', top: 0, width: 1 },
  buttonCorner: { left: 6, position: 'absolute', top: -8 },
});
