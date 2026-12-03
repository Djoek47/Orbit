/**
 * iPad layout, in a few pieces every screen can use.
 *
 * The app fills the whole iPad window (no dead bands either side — see layout-metrics), so a
 * screen laid out for a phone ends up with cards 1,300pt wide and square tiles taller than the
 * phone itself. These pieces let a screen use the width instead:
 *
 *   useAdaptive()   is this window wide, and how far content sits from the edges
 *   useScreenPad()  the matching paddingHorizontal for a screen's scroll content
 *   <Split>         two columns side by side on iPad, one after the other on a phone
 *   <Grid>          as many columns as fit (each at least minItemWidth), one on a phone
 *
 * Phones are untouched: below WIDE_MIN everything renders exactly as it did. The Duo's inner
 * screen (669pt) also stays a phone layout; iPad Split View halves and Slide Over (under
 * 700pt) do too, which is what iPadOS itself does with compact width.
 */
import { Children, isValidElement, useState, type ReactNode } from 'react';
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';

import { useContentWidth } from '@/components/orbit/layout/app-column';
import { adaptiveMetrics, splitColumns, type AdaptiveMetrics } from '@/lib/ui/adaptive-metrics';

export { WIDE_MIN, XWIDE_MIN } from '@/lib/ui/adaptive-metrics';

export function useAdaptive(): AdaptiveMetrics {
  const { width } = useContentWidth();
  return adaptiveMetrics(width);
}

/** paddingHorizontal for a screen's scroll content: 16 on a phone, wider on iPad. */
export function useScreenPad(): { paddingHorizontal: number } {
  return { paddingHorizontal: useAdaptive().gutter };
}

/**
 * Two columns on iPad. On a phone the children render one after the other, in `phoneOrder`
 * if given (so a screen can keep its phone order while grouping differently on iPad).
 */
export function Split({
  main,
  side,
  phoneOrder,
  mainFlex = 3,
  sideFlex = 2,
  gap,
  style,
}: {
  main: ReactNode;
  side: ReactNode;
  phoneOrder?: ReactNode;
  mainFlex?: number;
  sideFlex?: number;
  gap?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { wide, columnGap } = useAdaptive();
  const g = gap ?? columnGap;
  if (!wide) {
    return <>{phoneOrder ?? (<>{main}{side}</>)}</>;
  }
  return (
    <View style={[styles.splitRow, { gap: g }, style]}>
      <View style={[styles.splitCol, { flex: mainFlex, gap: g }]}>{main}</View>
      <View style={[styles.splitCol, { flex: sideFlex, gap: g }]}>{side}</View>
    </View>
  );
}

/**
 * Children in columns. `masonry` fills columns top to bottom (no holes under short cards, good
 * for lists of cards of different heights); otherwise items run in rows, left to right.
 */
export function Grid({
  children,
  minItemWidth = 340,
  maxColumns = 3,
  gap,
  masonry = false,
  style,
}: {
  children: ReactNode;
  minItemWidth?: number;
  maxColumns?: number;
  gap?: number;
  masonry?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { wide, inner, columnGap } = useAdaptive();
  const g = gap ?? columnGap;
  // Measured width wins (a Grid inside a Split column is narrower than the screen).
  const [measured, setMeasured] = useState<number | null>(null);
  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    if (w > 0 && w !== measured) setMeasured(w);
  };
  // Children.toArray already drops null, undefined and booleans.
  const items = Children.toArray(children).filter((c) => isValidElement(c) || typeof c === 'string');
  const available = measured ?? inner;
  const columns = wide ? splitColumns(available, minItemWidth, maxColumns, g) : 1;

  if (columns <= 1) {
    return (
      <View style={[{ gap: g }, style]} onLayout={onLayout}>
        {items}
      </View>
    );
  }

  if (masonry) {
    const cols: ReactNode[][] = Array.from({ length: columns }, () => []);
    items.forEach((item, i) => cols[i % columns].push(item));
    return (
      <View style={[styles.splitRow, { gap: g }, style]} onLayout={onLayout}>
        {cols.map((col, i) => (
          <View key={i} style={[styles.splitCol, { flex: 1, gap: g }]}>
            {col}
          </View>
        ))}
      </View>
    );
  }

  const itemWidth = Math.floor((available - g * (columns - 1)) / columns);
  return (
    <View style={[styles.wrap, { gap: g }, style]} onLayout={onLayout}>
      {items.map((item, i) => (
        <View key={(isValidElement(item) && item.key) || i} style={{ width: itemWidth }}>
          {item}
        </View>
      ))}
    </View>
  );
}

/** Caps a block's width on iPad and centres it (forms, single cards that read badly wide). */
export function Measure({
  max = 680,
  children,
  style,
  align = 'center',
}: {
  max?: number;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  align?: 'center' | 'flex-start';
}) {
  const { wide } = useAdaptive();
  if (!wide) return <>{children}</>;
  return <View style={[{ alignSelf: align, maxWidth: max, width: '100%' }, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  splitRow: { alignItems: 'flex-start', alignSelf: 'stretch', flexDirection: 'row' },
  splitCol: { minWidth: 0 },
  wrap: { alignItems: 'flex-start', alignSelf: 'stretch', flexDirection: 'row', flexWrap: 'wrap' },
});
