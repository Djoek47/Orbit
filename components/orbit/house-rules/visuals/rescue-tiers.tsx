import { StyleSheet, View } from 'react-native';

import { AppText as Text } from '@/components/orbit/app-text';
import type { VisualWidgetProps } from '@/components/orbit/house-rules/visuals/types';

/** The Rescue in three tiles: the miss, one free Rescue a month, the end. */
export function RescueTiers({ palette, voice }: VisualWidgetProps) {
  // Natural streak: one free Rescue a month, open until the end of the day after the miss.
  if (voice === 'sidekick') {
    const tiles = [
      { key: '1', label: 'Missed a day' },
      { key: '2', label: '1 free Rescue a month' },
      { key: '3', label: 'Not used by tomorrow night · gone' },
    ];
    return (
      <View style={styles.pills} accessible={false} importantForAccessibility="no-hide-descendants">
        {tiles.map((tile) => (
          <View key={tile.key} style={[styles.pill, { backgroundColor: palette.cardBorder }]}>
            <Text style={[styles.pillText, { color: palette.pillText }]}>{tile.label}</Text>
          </View>
        ))}
      </View>
    );
  }

  const tiles = [
    { key: '1', value: 'Miss', cap: 'a day of\ndaily jobs', gone: false },
    { key: '2', value: '1', cap: 'free Rescue\na month', gone: false },
    { key: '3', value: 'Lost', cap: 'if not used by\nthe next night', gone: true },
  ];

  return (
    <View style={styles.row} accessible={false} importantForAccessibility="no-hide-descendants">
      {tiles.map((tile) => (
        <View key={tile.key} style={[styles.tile, { backgroundColor: palette.deep }]}>
          <Text style={[styles.value, { color: tile.gone ? '#E07A63' : palette.warn }]}>{tile.value}</Text>
          <Text style={[styles.cap, { color: palette.muted }]}>{tile.cap}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, marginTop: 14, marginBottom: 10 },
  tile: {
    alignItems: 'center',
    borderRadius: 11,
    flex: 1,
    paddingHorizontal: 8,
    paddingVertical: 10,
  },
  value: {
    fontSize: 17,
    fontVariant: ['tabular-nums'],
    fontWeight: '800',
  },
  cap: {
    fontSize: 10.5,
    lineHeight: 14,
    marginTop: 3,
    textAlign: 'center',
  },
  pills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    marginTop: 14,
    marginBottom: 10,
  },
  pill: {
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  pillText: {
    fontSize: 12.5,
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
  },
});
