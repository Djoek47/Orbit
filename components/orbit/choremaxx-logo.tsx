import { StyleSheet, Text, View, type ViewStyle } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { christmasNight, useSeasonal } from '@/lib/theme/seasonal';

import { resolveBrandLockup, type BrandLockupColors } from '@/constants/brand-lockup';
import { useOrbitOptional } from '@/store/orbit-store';

type LogoSize = 'sm' | 'md' | 'lg' | 'xl';
type LogoVariant = 'full' | 'icon' | 'wordmark';

const SIZES: Record<LogoSize, { iconH: number; textSize: number; gap: number }> = {
  sm: { iconH: 22, textSize: 17, gap: 7 },
  md: { iconH: 30, textSize: 24, gap: 9 },
  lg: { iconH: 42, textSize: 34, gap: 11 },
  xl: { iconH: 58, textSize: 46, gap: 14 },
};

type ChoremaxxLogoProps = {
  size?: LogoSize;
  variant?: LogoVariant;
  style?: ViewStyle;
  /** @deprecated House SVG is always used. Kept for API compat. */
  useBrandMark?: boolean;
};

function useBrandLockup(): BrandLockupColors {
  const orbit = useOrbitOptional();
  const { christmas, newyear, lunar } = useSeasonal();
  const base = resolveBrandLockup(orbit?.accentTheme.id, orbit?.orbitPalette.isDark ?? false);
  // New Year: a champagne house on the midnight header.
  if (newyear) {
    return { ...base, sparkle: '#F2D27A', roof: '#FFFFFF', body: '#F2D27A', chore: '#F7F4FF', maxx: '#F2D27A' };
  }
  // Lunar New Year: a gold roof and a warm cream house that reads on lacquer red.
  if (lunar) {
    return { ...base, sparkle: '#F0C45C', roof: '#F0C45C', body: '#FFE7D2', chore: '#FFF5EC', maxx: '#F0C45C' };
  }
  if (!christmas) return base;
  // Christmas: snow on the roof, a gold star, and the house in the other Christmas color
  // (red on the pine night, green on the cranberry night).
  const cranberry = christmasNight(orbit?.accentTheme.id ?? 'sky') === 'cranberry';
  return {
    ...base,
    sparkle: '#F5C451',
    roof: '#FFFFFF',
    body: cranberry ? '#5CC983' : '#F0555A',
    chore: '#FFF6EC',
    maxx: cranberry ? '#F5C451' : '#FF7A7E',
  };
}

/**
 * Official Choremaxx lockup: themed house mark + “chore” (secondary) + “maxx” (primary).
 *
 * OPEN DECISION (Bricolage migration): the live wordmark Text is intentionally
 * left on the system / StyleSheet weight path for now — do not silently convert
 * to Bricolage. Product will decide whether the wordmark stays a locked asset
 * and Bricolage handles only UI chrome.
 */
export function ChoremaxxLogo({
  size = 'md',
  variant = 'full',
  style,
}: ChoremaxxLogoProps) {
  const lockup = useBrandLockup();
  const { iconH, textSize, gap } = SIZES[size];
  const iconW = iconH * 1.15;

  return (
    <View style={[styles.row, { gap }, style]} accessibilityRole="image" accessibilityLabel="Choremaxx">
      {variant === 'full' || variant === 'icon' ? (
        <ChoremaxxIcon width={iconW} height={iconH} colors={lockup} />
      ) : null}
      {variant === 'full' || variant === 'wordmark' ? (
        <Wordmark fontSize={textSize} chore={lockup.chore} maxx={lockup.maxx} />
      ) : null}
    </View>
  );
}

function Wordmark({
  fontSize,
  chore,
  maxx,
}: {
  fontSize: number;
  chore: string;
  maxx: string;
}) {
  return (
    <View style={styles.wordRow}>
      <Text style={[styles.wordPart, { fontSize, lineHeight: fontSize * 1.1, color: chore }]}>
        chore
      </Text>
      <Text style={[styles.wordPart, { fontSize, lineHeight: fontSize * 1.1, color: maxx }]}>
        maxx
      </Text>
    </View>
  );
}

type IconProps = {
  width?: number;
  height?: number;
  colors?: BrandLockupColors;
};

/**
 * Classic Choremaxx house mark — sparkle + roof + body, recolored per palette.
 */
export function ChoremaxxIcon({ width = 34, height = 30, colors }: IconProps) {
  const live = useBrandLockup();
  const c = colors ?? live;
  // Seasons: same mark, plus a hat on the roof — witch hat (Halloween), Santa hat (Christmas),
  // a maple leaf (Thanksgiving), a party hat (New Year) or a red lantern (Lunar New Year).
  // Off = untouched.
  const { active } = useSeasonal();
  const halloween = active === 'halloween';
  const christmas = active === 'christmas';
  const thanksgiving = active === 'thanksgiving';
  const newyear = active === 'newyear';
  const lunar = active === 'lunar';

  return (
    <Svg width={width} height={height} viewBox={active ? '0 -5 56 53' : '0 0 56 48'} fill="none">
      {/* Sparkle */}
      <Path d="M14 3.5 L15.1 7.2 L14 10.9 L12.9 7.2 Z" fill={c.sparkle} />
      <Path d="M10.2 7.2 L14 8.3 L17.8 7.2 L14 6.1 Z" fill={c.sparkle} />
      {/* Roof */}
      <Path
        d="M10 22 L28 6 L46 22"
        stroke={c.roof}
        strokeWidth={5}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      {/* Body */}
      <Path
        d="M12 26 C18 22 24 22 28 26 C32 30 38 30 44 26 C42 34 38 40 28 42 C18 40 14 34 12 26 Z"
        fill={c.body}
      />
      <Path
        d="M16 28 C22 25 26 26 28 29 C30 32 34 33 40 30"
        stroke="rgba(7,13,28,0.18)"
        strokeWidth={2}
        strokeLinecap="round"
        fill="none"
      />
      {halloween ? (
        <>
          <Path d="M23.5 6 L32.5 6 L31 -1 L34 -4.5 L29.5 -3.5 L26.5 0 Z" fill="#6842AA" />
          <Path d="M18.5 6.4 C22 4.6 34 4.6 37.5 6.4 C34 8 22 8 18.5 6.4 Z" fill="#6842AA" />
          <Path d="M23.7 4.3 L32.3 4.3 L32.5 6 L23.5 6 Z" fill="#FF9A2E" />
          <Path d="M24.6 33.2 a1.1 1.3 0 1 0 0.01 0 Z M31.4 33.2 a1.1 1.3 0 1 0 0.01 0 Z" fill="#2A1747" />
          <Path d="M26.4 36.6 Q28 37.8 29.6 36.6" stroke="#2A1747" strokeWidth={0.9} strokeLinecap="round" fill="none" />
        </>
      ) : null}
      {christmas ? (
        <>
          {/* Santa hat sitting on the roof's peak: the brim arches over the apex, the tip flops
              right and the pompom hangs off its end. */}
          <Path d="M20.8 5.6 C21.2 -0.8 25.6 -4.4 30.6 -4.2 C35 -4 38.6 -1.2 40 3.2 C40.3 4.2 39.4 4.8 38.6 4.2 C37.4 1.8 35.6 0.6 33.8 1 L35.2 5.6 Z" fill="#E5484D" />
          <Path d="M33.8 1 C35.6 0.6 37.4 1.8 38.6 4.2 C37.6 2.4 36 1.6 34.4 2 Z" fill="#B8323A" />
          <Path d="M25 0.2 C26 -2.2 28.4 -3.4 30.6 -3.4" stroke="#FF8A8E" strokeWidth={0.9} strokeLinecap="round" fill="none" />
          <Path d="M18.6 7 Q28 1.6 37.4 7 Q38 9.4 36 9.6 Q28 5.4 20 9.6 Q18 9.4 18.6 7 Z" fill="#FFFFFF" />
          <Path d="M20.4 9 Q28 5.2 35.6 9" stroke="#DCE6EE" strokeWidth={0.8} fill="none" />
          <Circle cx={39.6} cy={5} r={2.4} fill="#FFFFFF" />
          <Circle cx={40.3} cy={5.8} r={1.1} fill="#DCE6EE" opacity={0.7} />
        </>
      ) : null}
      {thanksgiving ? (
        <Path
          d="M28 7 L28 4 L27.3 4.4 L24.7 3.7 L25.2 2.7 L22.9 0.8 L24 0.4 L23.5 -1.4 L25.2 -0.9 L25.5 -1.8 L26.8 -0.2 L26.4 -2.8 L27.3 -2.4 L28 -4.2 L28.7 -2.4 L29.6 -2.8 L29.2 -0.2 L30.5 -1.8 L30.8 -0.9 L32.5 -1.4 L32 0.4 L33.1 0.8 L30.8 2.7 L31.3 3.7 L28.7 4.4 L28 4 Z"
          fill="#E8703F"
        />
      ) : null}
      {newyear ? (
        <>
          {/* Party hat perched on the peak, tipped a little to the right, with a pompom. */}
          <Path d="M22.6 7 L30.6 -3.4 L34 6.4 Z" fill="#7B6CF6" />
          <Path d="M27.9 0.1 L26.6 1.8 L32.3 1.5 L31.8 -0.1 Z" fill="#F2D27A" />
          <Path d="M25.2 3.7 L23.9 5.3 L33.5 4.8 L32.9 3.3 Z" fill="#F2D27A" />
          <Path d="M30.6 -3.4 L34 6.4 L31.8 6.7 Z" fill="#5B4CD6" opacity={0.6} />
          <Path d="M21.8 7.4 Q28.2 5 34.8 6.6 Q35.2 8.4 33.8 8.6 Q28.2 7.2 22.6 9.2 Q21.2 8.8 21.8 7.4 Z" fill="#9DB8FF" />
          <Circle cx={30.8} cy={-3.6} r={2.2} fill="#F2D27A" />
          <Circle cx={31.4} cy={-4.2} r={0.8} fill="#FFFFFF" opacity={0.8} />
        </>
      ) : null}
      {lunar ? (
        <>
          {/* A small red lantern sitting on the peak, its tassel hanging down the right side. */}
          <Path d="M27.4 -4.6 L28.6 -4.6 L28.6 -2.8 L27.4 -2.8 Z" fill="#F0C45C" />
          <Path d="M24.4 -2.9 L31.6 -2.9 L31.6 -1.5 L24.4 -1.5 Z" fill="#F0C45C" />
          <Path d="M28 -1.6 C33.4 -1.6 34.6 0.6 34.6 2.2 C34.6 3.8 33.4 6 28 6 C22.6 6 21.4 3.8 21.4 2.2 C21.4 0.6 22.6 -1.6 28 -1.6 Z" fill="#D7262E" />
          <Path d="M28 -1.6 C30.2 -1.6 30.8 0.6 30.8 2.2 C30.8 3.8 30.2 6 28 6 C25.8 6 25.2 3.8 25.2 2.2 C25.2 0.6 25.8 -1.6 28 -1.6 Z" fill="#A8141C" />
          <Path d="M28 -1.6 C28.9 -1.6 29.1 0.6 29.1 2.2 C29.1 3.8 28.9 6 28 6 C27.1 6 26.9 3.8 26.9 2.2 C26.9 0.6 27.1 -1.6 28 -1.6 Z" fill="#D7262E" />
          <Path d="M23.8 0.4 C24.2 -0.4 24.8 -0.8 25.4 -0.9" stroke="#FFFFFF" strokeOpacity={0.35} strokeWidth={0.8} strokeLinecap="round" fill="none" />
          <Path d="M24.6 5.4 L31.4 5.4 L31.4 6.8 L24.6 6.8 Z" fill="#F0C45C" />
          <Path d="M34.4 2.6 Q36.6 3.4 36.8 6.4 L38 10.6 L35.6 10.6 L36.2 6.6 Q36 4.2 34.4 3.4 Z" fill="#F0C45C" />
        </>
      ) : null}
    </Svg>
  );
}

/** @deprecated Alias — house mark is the only brand mark. */
export function ChoremaxxMark(props: IconProps) {
  return <ChoremaxxIcon {...props} />;
}

/** Compact brand badge for headers / nav — themed house + chore/maxx. */
export function ChoremaxxBadge({
  showWordmark = true,
  size = 'md',
}: {
  showWordmark?: boolean;
  /** `sm` dense · `md` default · `lg` headers · `xl` home (~27% larger than lg). */
  size?: 'sm' | 'md' | 'lg' | 'xl';
}) {
  const lockup = useBrandLockup();
  const scale =
    size === 'xl'
      ? { iconW: 44, iconH: 38, text: 26, gap: 11 }
      : size === 'lg'
        ? { iconW: 34, iconH: 30, text: 20, gap: 9 }
        : size === 'sm'
          ? { iconW: 18, iconH: 16, text: 12.5, gap: 5 }
          : { iconW: 26, iconH: 23, text: 16, gap: 7 };

  return (
    <View
      style={[styles.badge, { gap: scale.gap }]}
      accessibilityRole="image"
      accessibilityLabel="Choremaxx">
      <ChoremaxxIcon width={scale.iconW} height={scale.iconH} colors={lockup} />
      {showWordmark ? (
        <Wordmark fontSize={scale.text} chore={lockup.chore} maxx={lockup.maxx} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  wordPart: {
    fontWeight: '700',
    letterSpacing: -0.45,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  wordRow: {
    alignItems: 'baseline',
    flexDirection: 'row',
  },
});
