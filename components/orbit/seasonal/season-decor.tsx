/**
 * Decorations for every season. Each piece renders nothing unless its season is on, so they
 * sit permanently in layouts and buttons; turning the theme off removes them all. None take
 * touches, and all motion stops under Reduce Motion.
 *
 *   Halloween     cobweb, spider, bat (halloween-decor.tsx)
 *   Thanksgiving  maple and oak leaves drifting down, a leaf on primary buttons
 *   Christmas     snow in three depths, lights under the header, Rudolph's sleigh crossing the
 *                 sky now and then, an elf peeking over the tab bar, a snow drift on the tab bar,
 *                 candy-cane progress bars, holly on buttons
 *   New Year / Lunar New Year  see celebration-decor.tsx
 */
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';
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

import { TAB_CHROME_BODY } from '@/components/orbit/global-header-chips';

import { Moji } from '@/components/orbit/moji/moji';
import {
  BlossomFall,
  Confetti,
  FireworkSky,
  HangingLanterns,
  LunarButtonDecor,
  NewYearButtonDecor,
  StarGarland,
} from '@/components/orbit/seasonal/celebration-decor';
import {
  ButtonSpookies,
  HalloweenScreenDecor,
} from '@/components/orbit/seasonal/halloween-decor';
import { SEASON_MASCOT, useSeasonal, type SeasonId } from '@/lib/theme/seasonal';
import { useOrbitOptional } from '@/store/orbit-store';

// ── Shapes ───────────────────────────────────────────────────────────────────────────────

/** Six-armed snowflake, every arm identical. */
export function Snowflake({ size = 10, color = '#FFFFFF' }: { size?: number; color?: string }) {
  const arm = 'M0 0 L0 -9 M0 -5.5 L-2.6 -8 M0 -5.5 L2.6 -8';
  return (
    <Svg width={size} height={size} viewBox="-10 -10 20 20">
      <G stroke={color} strokeWidth={1.6} strokeLinecap="round">
        {[0, 60, 120, 180, 240, 300].map((r) => (
          <Path key={r} d={arm} transform={`rotate(${r})`} />
        ))}
      </G>
    </Svg>
  );
}

const LEAF_COLORS = ['#E8703F', '#C4462A', '#F2A33A', '#B5651D', '#D9922E'];

/** Left half of a maple leaf, stem (bottom) to tip (top); the right half is its mirror. */
const MAPLE_HALF: [number, number][] = [
  [0, 9], [0, 4], [-1.2, 4.6], [-5.6, 3.4], [-4.8, 1.8], [-8.6, -1.4], [-6.8, -2], [-7.6, -5],
  [-4.8, -4.2], [-4.2, -5.6], [-2, -3], [-2.6, -7.4], [-1.2, -6.8], [0, -9.6],
];
const MAPLE_PATH = (() => {
  const right = MAPLE_HALF.slice(1, -1).reverse().map(([x, y]) => [-x, y] as const);
  const pts = [...MAPLE_HALF, ...right];
  return `M ${pts.map(([x, y]) => `${x} ${y}`).join(' L ')} Z`;
})();

/** A maple leaf, mirror-symmetric about its stem. */
export function MapleLeafShape({ size = 18, color = '#E8703F' }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="-10 -10 20 20">
      <Path d={MAPLE_PATH} fill={color} />
      <Path d="M0 9 L0 -6" stroke="rgba(0,0,0,0.22)" strokeWidth={0.8} strokeLinecap="round" />
    </Svg>
  );
}

/** Holly: two leaves and three berries, balanced about the centre line. */
export function Holly({ size = 22 }: { size?: number }) {
  const leaf = 'M0 0 C2 -2 3 -1.2 4.4 -2.6 C4.6 -1.4 6 -1.2 7 -2.4 C7 -1 8.4 -0.4 9.6 -1.2 C8.6 1.4 5 3 0 0 Z';
  return (
    <Svg width={size} height={size * 0.62} viewBox="-11 -5 22 13.6">
      <Path d={leaf} fill="#1F7A4D" transform="translate(1 1)" />
      <Path d={leaf} fill="#2A9460" transform="translate(-1 1) scale(-1 1)" />
      <Circle cx={0} cy={0.4} r={1.9} fill="#E5484D" />
      <Circle cx={-2.2} cy={2.2} r={1.7} fill="#C9363B" />
      <Circle cx={2.2} cy={2.2} r={1.7} fill="#C9363B" />
    </Svg>
  );
}

// ── Falling things ───────────────────────────────────────────────────────────────────────

type Drop = { x: number; size: number; delay: number; duration: number; sway: number; spin: number; color: string };

/** Deterministic spread so the sky looks the same each launch and never clumps. */
function useDrops(count: number, width: number, kind: 'snow' | 'leaf'): Drop[] {
  return useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const r = (k: number) => ((Math.sin((i + 1) * 12.9898 * k) * 43758.5453) % 1 + 1) % 1;
        return {
          x: ((i + 0.5) / count) * width + (r(1) - 0.5) * (width / count),
          size: kind === 'snow' ? 6 + r(2) * 7 : 14 + r(2) * 8,
          delay: r(3) * (kind === 'snow' ? 9000 : 14000),
          duration: kind === 'snow' ? 9000 + r(4) * 6000 : 11000 + r(4) * 6000,
          sway: (kind === 'snow' ? 10 : 26) + r(5) * 14,
          spin: kind === 'snow' ? 90 : 220 + r(6) * 160,
          color: LEAF_COLORS[i % LEAF_COLORS.length]!,
        };
      }),
    [count, width, kind]
  );
}

function Faller({ drop, height, kind }: { drop: Drop; height: number; kind: 'snow' | 'leaf' }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(drop.delay, withRepeat(withTiming(1, { duration: drop.duration, easing: Easing.linear }), -1));
    return () => cancelAnimation(t);
  }, [drop, t]);
  const style = useAnimatedStyle(() => ({
    opacity: t.value < 0.04 ? t.value * 25 : t.value > 0.9 ? (1 - t.value) * 10 : 1,
    transform: [
      { translateX: drop.x + Math.sin(t.value * Math.PI * 4) * drop.sway },
      { translateY: -30 + t.value * (height + 60) },
      { rotate: `${t.value * drop.spin}deg` },
    ],
  }));
  return (
    <Animated.View style={[styles.faller, style]}>
      {kind === 'snow' ? (
        <Snowflake size={drop.size} color="rgba(255,255,255,0.85)" />
      ) : (
        <MapleLeafShape size={drop.size} color={drop.color} />
      )}
    </Animated.View>
  );
}

export function Snowfall({ count = 14 }: { count?: number }) {
  const { width, height } = useWindowDimensions();
  const drops = useDrops(count, width, 'snow');
  if (useReducedMotion()) return null;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: 0.7 }]}>
      {drops.map((d, i) => (
        <Faller key={i} drop={d} height={height} kind="snow" />
      ))}
    </View>
  );
}

type Flake = { x: number; size: number; delay: number; duration: number; sway: number; opacity: number };

/** One soft dot of far-away snow: no spin, slow, faint. Cheaper than a snowflake drawing. */
function Dot({ flake, height }: { flake: Flake; height: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(flake.delay, withRepeat(withTiming(1, { duration: flake.duration, easing: Easing.linear }), -1));
    return () => cancelAnimation(t);
  }, [flake, t]);
  const style = useAnimatedStyle(() => ({
    opacity: (t.value < 0.05 ? t.value * 20 : t.value > 0.9 ? (1 - t.value) * 10 : 1) * flake.opacity,
    transform: [
      { translateX: flake.x + Math.sin(t.value * Math.PI * 3) * flake.sway },
      { translateY: -10 + t.value * (height + 20) },
    ],
  }));
  return (
    <Animated.View
      style={[styles.faller, styles.dot, { width: flake.size, height: flake.size, borderRadius: flake.size / 2 }, style]}
    />
  );
}

/**
 * Christmas snow in three depths: far dots drifting slowly, a few mid flakes, and a handful
 * of big near flakes that fall faster. Depth comes from size, speed and opacity together.
 */
export function ChristmasSnow() {
  const { width, height } = useWindowDimensions();
  const far = useMemo(
    () =>
      Array.from({ length: 22 }, (_, i) => {
        const r = (k: number) => ((Math.sin((i + 3) * 78.233 * k) * 43758.5453) % 1 + 1) % 1;
        return {
          x: r(1) * width,
          size: 2 + r(2) * 2.5,
          delay: r(3) * 14000,
          duration: 16000 + r(4) * 9000,
          sway: 6 + r(5) * 10,
          opacity: 0.35 + r(6) * 0.35,
        };
      }),
    [width]
  );
  if (useReducedMotion()) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {far.map((f, i) => (
        <Dot key={`d${i}`} flake={f} height={height} />
      ))}
      <Snowfall count={10} />
    </View>
  );
}

export function LeafFall({ count = 6 }: { count?: number }) {
  const { width, height } = useWindowDimensions();
  const drops = useDrops(count, width, 'leaf');
  if (useReducedMotion()) return null;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: 0.55 }]}>
      {drops.map((d, i) => (
        <Faller key={i} drop={d} height={height} kind="leaf" />
      ))}
    </View>
  );
}

// ── Christmas lights ─────────────────────────────────────────────────────────────────────

const BULBS = ['#F0555A', '#F5C451', '#4FC48A', '#8FD3FF', '#D27BE0'];

function Bulb({ index, color }: { index: number; color: string }) {
  const glow = useSharedValue(1);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (reduce) return;
    glow.value = withDelay(
      (index % 5) * 380,
      withRepeat(withSequence(withTiming(0.45, { duration: 900 }), withTiming(1, { duration: 900 })), -1)
    );
    return () => cancelAnimation(glow);
  }, [glow, index, reduce]);
  const style = useAnimatedStyle(() => ({ opacity: glow.value }));
  return (
    <Animated.View style={[styles.bulbWrap, style]}>
      <View style={[styles.bulbCap]} />
      <View style={[styles.bulb, { backgroundColor: color, shadowColor: color }]} />
    </Animated.View>
  );
}

/** A gently sagging string of lights across the top of the screen. */
export function StringLights({ top = 0, compact = false }: { top?: number; compact?: boolean }) {
  const { width } = useWindowDimensions();
  const count = Math.max(6, Math.round(width / (compact ? 34 : 44)));
  // Compact lights hang just under the header, clear of the page title below.
  const sag = compact ? 4 : 14;
  const wire = `M0 2 ${Array.from({ length: count }, (_, i) => {
    const x0 = (i / count) * width;
    const x1 = ((i + 1) / count) * width;
    return `Q ${(x0 + x1) / 2} ${2 + sag} ${x1} 2`;
  }).join(' ')}`;
  return (
    <View pointerEvents="none" style={[styles.lights, { top }]}>
      <Svg width={width} height={sag + 8} style={StyleSheet.absoluteFill}>
        <Path d={wire} stroke="rgba(20,40,30,0.9)" strokeWidth={1.4} fill="none" />
      </Svg>
      {Array.from({ length: count }, (_, i) => {
        const x = ((i + 0.5) / count) * width;
        return (
          <View key={i} style={{ left: x - 4, position: 'absolute', top: compact ? 1 + sag * 0.5 : 2 + sag * 0.5, transform: compact ? [{ scale: 0.78 }] : undefined }}>
            <Bulb index={i} color={BULBS[i % BULBS.length]!} />
          </View>
        );
      })}
    </View>
  );
}

// ── Characters ───────────────────────────────────────────────────────────────────────────

/** This color's character for the season that's on, floating gently. */
export function SeasonMascot({ size = 56, style, season }: { size?: number; style?: ViewStyle; season?: SeasonId }) {
  const orbit = useOrbitOptional();
  const live = useSeasonal();
  const id = season ?? live.active ?? live.season ?? 'christmas';
  const mascot = SEASON_MASCOT[id][orbit?.accentTheme.id ?? 'coral'];
  const y = useSharedValue(0);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (reduce) return;
    y.value = withRepeat(
      withSequence(
        withTiming(-6, { duration: 1700, easing: Easing.inOut(Easing.sin) }),
        withTiming(0, { duration: 1700, easing: Easing.inOut(Easing.sin) })
      ),
      -1
    );
    return () => cancelAnimation(y);
  }, [reduce, y]);
  const float = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }, { rotate: `${y.value * 0.6}deg` }] }));
  return (
    <Animated.View pointerEvents="none" style={[float, style]} accessibilityLabel={mascot.name}>
      <Moji name={mascot.moji} size={size} />
    </Animated.View>
  );
}

// ── Mounted pieces ───────────────────────────────────────────────────────────────────────

/** Screen dressing for the main tabs, whichever season is on. */
export function SeasonScreenDecor({ topInset = 0 }: { topInset?: number }) {
  const { active } = useSeasonal();
  if (active === 'halloween') return <HalloweenScreenDecor topInset={topInset} />;
  if (active === 'christmas') {
    // Lights hang from the bottom edge of the sticky header, so they read as part of it.
    const headerBottom = topInset + 6 + TAB_CHROME_BODY;
    return (
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <ChristmasSnow />
        <SleighFlight top={headerBottom + 54} />
        <StringLights top={headerBottom - 1} compact />
      </View>
    );
  }
  if (active === 'thanksgiving') return <LeafFall />;
  if (active === 'newyear') {
    const headerBottom = topInset + 6 + TAB_CHROME_BODY;
    return (
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Confetti />
        <FireworkSky top={headerBottom + 10} />
        <StarGarland top={headerBottom - 1} />
      </View>
    );
  }
  if (active === 'lunar') {
    const headerBottom = topInset + 6 + TAB_CHROME_BODY;
    return (
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <BlossomFall />
        <HangingLanterns top={headerBottom - 1} />
      </View>
    );
  }
  return null;
}

/** A small seasonal touch on a primary button's corner. */
export function SeasonButtonDecor() {
  const { active } = useSeasonal();
  if (active === 'halloween') return <ButtonSpookies />;
  if (active === 'christmas') {
    return (
      <View pointerEvents="none" style={styles.buttonCorner}>
        <Holly size={22} />
      </View>
    );
  }
  if (active === 'thanksgiving') {
    return (
      <View pointerEvents="none" style={[styles.buttonCorner, { transform: [{ rotate: '-24deg' }] }]}>
        <MapleLeafShape size={18} color="#E8703F" />
      </View>
    );
  }
  if (active === 'newyear') return <NewYearButtonDecor />;
  if (active === 'lunar') return <LunarButtonDecor />;
  return null;
}

// ── Rudolph's sleigh ─────────────────────────────────────────────────────────────────────

const GOLD = '#F3D48A';

/** One reindeer mid-leap, facing left, drawn in a 34 × 22 box. Rudolph gets the red nose. */
function ReindeerShape({ x, rudolph = false }: { x: number; rudolph?: boolean }) {
  return (
    <G transform={`translate(${x} 0)`}>
      <G stroke={GOLD} strokeWidth={1.5} strokeLinecap="round" fill="none">
        <Path d="M8.6 6 L9.8 1.6 M9.6 3.2 L11.8 1.8 M9 4.4 L6.8 2.4" />
        <Path d="M13.4 13.4 L9.6 17.4 M15 14 L12.4 19" />
        <Path d="M25.4 12.6 L30.6 15.2 M24.6 13.8 L28.4 18.6" />
      </G>
      <Ellipse cx={19.6} cy={11.4} rx={7.6} ry={3.9} fill={GOLD} />
      <Path d="M13.4 10.4 L9.2 6 L5.2 5.4 L4.4 7 L8 8.4 L12 12.8 Z" fill={GOLD} />
      <Ellipse cx={27.6} cy={9.6} rx={1.6} ry={1} fill={GOLD} />
      {rudolph ? (
        <>
          <Circle cx={4.6} cy={6.2} r={3.2} fill="#FF5A5F" opacity={0.35} />
          <Circle cx={4.6} cy={6.2} r={1.5} fill="#FF4D52" />
        </>
      ) : null}
    </G>
  );
}

/** Santa's sleigh, facing left, in a 30 × 22 box: sack of presents, Santa, gold runner. */
function SleighShape({ x }: { x: number }) {
  return (
    <G transform={`translate(${x} 0)`}>
      <Circle cx={22} cy={6.4} r={4.6} fill="#8A5A3C" />
      <Rect x={17.4} y={2.2} width={4} height={3.6} rx={0.6} fill="#4CAF6E" />
      <Circle cx={11.6} cy={6.6} r={3.6} fill="#E5484D" />
      <Circle cx={10.4} cy={3.4} r={2} fill="#F4C98E" />
      <Path d="M8.6 3.6 Q10.4 7.4 12.2 3.6 Z" fill="#FFFFFF" />
      <Path d="M8.6 2.6 Q10.4 -0.6 12.4 2.4 L13.8 3.4 Z" fill="#E5484D" />
      <Path d="M2 9 L28 9 C28 14 25 16.6 19.6 16.6 L7 16.6 C3.6 16.6 2 13.6 2 9 Z" fill="#C9363B" />
      <Path d="M2 9 L28 9 L27.8 10.4 L2.2 10.4 Z" fill={GOLD} />
      <Path d="M0 19.6 L22 19.6 C25 19.6 26.4 18.4 26.4 16.6" stroke={GOLD} strokeWidth={1.4} fill="none" strokeLinecap="round" />
      <Path d="M8 16.6 L7 19.6 M20 16.6 L21 19.6" stroke={GOLD} strokeWidth={1.2} strokeLinecap="round" />
    </G>
  );
}

const SLEIGH_W = 138;
const SLEIGH_H = 22;

/** The whole team: Rudolph leading, two reindeer, reins, then the sleigh. */
export function SleighTeam({ scale = 1 }: { scale?: number }) {
  return (
    <Svg width={SLEIGH_W * scale} height={SLEIGH_H * scale} viewBox={`0 0 ${SLEIGH_W} ${SLEIGH_H}`}>
      <Path d="M6 7 L112 11 M40 9 L112 11 M74 10 L112 11" stroke={GOLD} strokeWidth={0.6} opacity={0.7} />
      <ReindeerShape x={0} rudolph />
      <ReindeerShape x={36} />
      <ReindeerShape x={70} />
      <SleighShape x={106} />
    </Svg>
  );
}

/**
 * Rudolph's sleigh crosses the sky now and then: first a few seconds after the tabs open, then
 * about once a minute. A gentle arc, a sparkle trail, then gone. Nothing under Reduce Motion.
 */
export function SleighFlight({ top }: { top: number }) {
  const { width } = useWindowDimensions();
  const reduce = useReducedMotion();
  const t = useSharedValue(0);
  const [run, setRun] = useState(0);
  useEffect(() => {
    if (reduce) return;
    const first = setTimeout(() => setRun(1), 7000);
    const every = setInterval(() => setRun((n) => n + 1), 62000);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }, [reduce]);
  useEffect(() => {
    if (!run) return;
    t.value = 0;
    t.value = withTiming(1, { duration: 7400, easing: Easing.inOut(Easing.quad) });
    return () => cancelAnimation(t);
  }, [run, t]);
  const flyer = useAnimatedStyle(() => {
    const x = width + 20 - t.value * (width + SLEIGH_W + 60);
    // A shallow climb, so it reads as flying away over the house.
    const y = 38 - Math.sin(t.value * Math.PI) * 26 - t.value * 18;
    return {
      opacity: t.value <= 0 || t.value >= 1 ? 0 : t.value < 0.06 ? t.value / 0.06 : t.value > 0.92 ? (1 - t.value) / 0.08 : 1,
      transform: [{ translateX: x }, { translateY: y }, { rotate: `${-4 + t.value * 4}deg` }],
    };
  });
  // Rudolph's nose glows on its own beat.
  const nose = useSharedValue(1);
  useEffect(() => {
    if (reduce) return;
    nose.value = withRepeat(withSequence(withTiming(1.7, { duration: 420 }), withTiming(1, { duration: 420 })), -1);
    return () => cancelAnimation(nose);
  }, [nose, reduce]);
  const glow = useAnimatedStyle(() => ({ transform: [{ scale: nose.value }], opacity: 1.4 - nose.value * 0.5 }));
  if (reduce || !run) return null;
  return (
    <View pointerEvents="none" style={[styles.sky, { top }]}>
      <Animated.View style={[styles.flyer, flyer]}>
        <SleighTeam />
        <Animated.View style={[styles.noseGlow, glow]} />
        <View style={styles.trail}>
          {[0, 1, 2, 3, 4].map((i) => (
            <View key={i} style={[styles.spark, { left: i * 11, top: 2 + (i % 2) * 6, opacity: 0.85 - i * 0.15 }]}>
              <Snowflake size={7 - i * 0.6} color={GOLD} />
            </View>
          ))}
        </View>
      </Animated.View>
    </View>
  );
}

// ── The elf (lutin) ──────────────────────────────────────────────────────────────────────

/**
 * An elf peeks over the top edge of the tab bar now and then, has a look around, and ducks
 * back down. Place inside the tab bar's wrapper, which must not clip; the elf clips itself to
 * the bar's top edge so it really comes up from behind it.
 */
export function PeekingElf({ barWidth }: { barWidth: number }) {
  const { active } = useSeasonal();
  const reduce = useReducedMotion();
  const y = useSharedValue(1);
  const tilt = useSharedValue(0);
  const [spot, setSpot] = useState(0);
  useEffect(() => {
    if (active !== 'christmas' || reduce) return;
    const peek = () => {
      setSpot((n) => n + 1);
      y.value = withSequence(
        withTiming(0, { duration: 520, easing: Easing.out(Easing.back(1.6)) }),
        withDelay(2600, withTiming(1, { duration: 380, easing: Easing.in(Easing.quad) }))
      );
      tilt.value = withDelay(
        560,
        withSequence(withTiming(-12, { duration: 300 }), withTiming(10, { duration: 520 }), withTiming(0, { duration: 300 }))
      );
    };
    const first = setTimeout(peek, 11000);
    const every = setInterval(peek, 34000);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }, [active, reduce, tilt, y]);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: 6 + y.value * 34 }, { rotate: `${tilt.value}deg` }],
  }));
  if (active !== 'christmas' || reduce || barWidth <= 0) return null;
  // Three spots along the bar, between the tabs' icons.
  const spots = [0.2, 0.62, 0.41];
  const left = Math.round(barWidth * spots[spot % spots.length]!) - 17;
  return (
    <View pointerEvents="none" style={[styles.elfClip, { left }]}>
      <Animated.View style={style}>
        <Moji name="elf" size={34} />
      </Animated.View>
    </View>
  );
}

// ── Snow on the tab bar ──────────────────────────────────────────────────────────────────

/** A soft drift of snow along the top edge of a bar, with a few icicles. Static. */
export function SnowDrift({ width, height = 10 }: { width: number; height?: number }) {
  const { active } = useSeasonal();
  if (active !== 'christmas' || width <= 0) return null;
  const bumps = Math.max(6, Math.round(width / 46));
  const step = width / bumps;
  let d = `M0 0 L${width} 0 L${width} 3.4`;
  for (let i = bumps; i > 0; i--) {
    const x1 = i * step;
    const x0 = (i - 1) * step;
    const dip = 2 + ((i * 7) % 4);
    d += ` Q ${x1 - step / 2} ${dip + 2} ${x0} 3.4`;
  }
  d += ' Z';
  const icicles = Array.from({ length: Math.max(3, Math.round(bumps / 2)) }, (_, i) => {
    const x = ((i + 0.6) / Math.max(3, Math.round(bumps / 2))) * width;
    const len = 3 + ((i * 5) % 3);
    return `M${x - 1.4} 4 L${x} ${4 + len} L${x + 1.4} 4 Z`;
  }).join(' ');
  return (
    <View pointerEvents="none" style={[styles.drift, { height }]}>
      <Svg width={width} height={height}>
        <Path d={d} fill="rgba(255,255,255,0.92)" />
        <Path d={icicles} fill="rgba(220,238,255,0.85)" />
      </Svg>
    </View>
  );
}

// ── Candy cane progress ──────────────────────────────────────────────────────────────────

/**
 * Candy-cane stripes for a progress fill, drifting slowly sideways. Lay it over the fill
 * (absoluteFill, inside a parent that clips). Renders nothing unless Christmas is on.
 */
export function CandyCaneStripes({ height = 8 }: { height?: number }) {
  const { active } = useSeasonal();
  const reduce = useReducedMotion();
  const x = useSharedValue(0);
  useEffect(() => {
    if (active !== 'christmas' || reduce) return;
    x.value = withRepeat(withTiming(1, { duration: 1600, easing: Easing.linear }), -1);
    return () => cancelAnimation(x);
  }, [active, reduce, x]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: -x.value * 16 }] }));
  if (active !== 'christmas') return null;
  const w = 640;
  const stripes = Array.from({ length: w / 16 + 2 }, (_, i) => {
    const x0 = i * 16;
    return `M${x0} ${height} L${x0 + 8} 0 L${x0 + 14} 0 L${x0 + 6} ${height} Z`;
  }).join(' ');
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: '#FFF6F2' }]} />
      <Animated.View style={[styles.stripes, style]}>
        <Svg width={w + 32} height={height}>
          <Path d={stripes} fill="#E5484D" />
        </Svg>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  faller: { left: 0, position: 'absolute', top: 0 },
  lights: { height: 34, left: 0, position: 'absolute', right: 0 },
  bulbWrap: { alignItems: 'center' },
  bulbCap: { backgroundColor: '#3A4A40', borderRadius: 1, height: 3, width: 4 },
  bulb: {
    borderRadius: 5,
    height: 10,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 5,
    width: 7,
  },
  buttonCorner: { left: 6, position: 'absolute', top: -8 },
  dot: { backgroundColor: 'rgba(255,255,255,0.95)' },
  sky: { height: 80, left: 0, position: 'absolute', right: 0 },
  flyer: { left: 0, position: 'absolute', top: 0 },
  noseGlow: {
    backgroundColor: 'rgba(255,90,95,0.55)',
    borderRadius: 6,
    height: 12,
    left: -1.4,
    position: 'absolute',
    top: 0.2,
    width: 12,
  },
  trail: { left: SLEIGH_W + 2, position: 'absolute', top: 6 },
  spark: { position: 'absolute' },
  elfClip: { height: 34, overflow: 'hidden', position: 'absolute', top: -34, width: 34 },
  drift: { left: 0, position: 'absolute', right: 0, top: 0 },
  stripes: { left: 0, position: 'absolute', top: 0 },
});
