import { BlurView } from 'expo-blur';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChoremaxxBadge } from '@/components/orbit/choremaxx-logo';
import { useAdaptive } from '@/components/orbit/layout/adaptive';
import { TourTarget } from '@/components/orbit/tour/tour-target';
import { poppinsUiOrchestrator, usePoppinsUiDrive } from '@/lib/poppins/ui-orchestrator';
import { seasonChrome, useSeasonal } from '@/lib/theme/seasonal';
import { useOrbit } from '@/store/orbit-store';
import { AppText as Text } from '@/components/orbit/app-text';

/** Fixed chrome row height below the status bar (logo + chips). */
export const TAB_CHROME_BODY = 52;

/**
 * Shared breathing room between the sticky chrome hairline and first page content
 * (Home date, Tasks title, Plan chips, etc.). Keep identical on every chrome tab.
 */
export const TAB_CHROME_CONTENT_GAP = 14;

/**
 * Sticky tab chrome: larger Choremaxx mark + Notifications/Settings.
 * Bell opens Notifications + Activity only when the user taps it.
 * Never auto-opens when IUI is live.
 */
export function GlobalHeaderChips() {
  const insets = useSafeAreaInsets();
  const { wide, gutter } = useAdaptive();
  const {
    accentTheme,
    orbitPalette,
    unreadNotificationCount,
    notifications,
  } = useOrbit();
  const drive = usePoppinsUiDrive();
  const badge = Math.min(unreadNotificationCount, 9);
  // A permission moving is the one alert worth colouring: green when something opened up,
  // amber when it closed. Otherwise the bell stays in the household accent.
  const permissionTone = notifications.find(
    (item) => !item.isRead && item.data?.kind === 'permission_changed'
  )?.data?.tone;
  const bellTone =
    permissionTone === 'granted' ? '#34D399' : permissionTone === 'removed' ? '#FF9F1C' : null;
  // Christmas, New Year and Lunar New Year paint the header in their own night (pine or
  // cranberry, midnight indigo, lacquer red) with a gold edge, and the buttons turn gold so
  // they read on any of them.
  const xmas = seasonChrome(useSeasonal().active, accentTheme.id);
  const accent = xmas ? '#FFE3A3' : accentTheme.primary;
  const secondary = accentTheme.secondary;
  const isDark = orbitPalette.isDark;
  const blurTint = isDark ? 'systemChromeMaterialDark' : 'systemChromeMaterialLight';
  const blurFallback = isDark ? 'dark' : 'light';

  const openInbox = () => {
    if (drive.live) poppinsUiOrchestrator.pause();
    router.push('/notifications' as never);
  };

  return (
    <View
      pointerEvents="box-none"
      style={[styles.chrome, { paddingTop: insets.top + 6 }]}>
      {/* Frosted material — blur + vivid theme wash (not clear glass). */}
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <BlurView
          intensity={Platform.OS === 'ios' ? 72 : 90}
          tint={Platform.OS === 'ios' ? blurTint : blurFallback}
          experimentalBlurMethod={Platform.OS === 'android' ? 'dimezisBlurView' : undefined}
          style={StyleSheet.absoluteFill}
        />
        <LinearGradient
          colors={
            xmas
              ? [`${xmas.top}F0`, `${xmas.mid}E6`, `${orbitPalette.background}F2`]
              : [
                  `${accent}${isDark ? 'CC' : 'D9'}`,
                  `${secondary}${isDark ? 'A8' : 'B8'}`,
                  `${orbitPalette.background}${isDark ? 'E6' : 'F2'}`,
                ]
          }
          locations={[0, 0.55, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <View
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: isDark ? 'rgba(7,13,28,0.28)' : 'rgba(255,255,255,0.22)',
            },
          ]}
        />
      </View>

      <View style={[styles.row, wide ? { paddingHorizontal: gutter - 2 } : null]}>
        <View style={styles.logoWrap}>
          <ChoremaxxBadge size="xl" />
        </View>
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Notifications"
            hitSlop={8}
            onPress={openInbox}
            style={[
              styles.bell,
              {
                borderColor: bellTone ? `${bellTone}AA` : `${accent}55`,
                backgroundColor: bellTone
                  ? `${bellTone}26`
                  : isDark
                    ? 'rgba(255,255,255,0.12)'
                    : 'rgba(255,255,255,0.45)',
              },
            ]}>
            <MaterialIcons
              name={bellTone ? 'notifications-active' : 'notifications-none'}
              size={18}
              color={bellTone ?? accent}
            />
            {badge > 0 ? (
              <View style={[styles.badge, bellTone ? { backgroundColor: bellTone } : null]}>
                <Text style={styles.badgeText}>{badge}</Text>
              </View>
            ) : null}
          </Pressable>

          <TourTarget id="header.settings">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Settings"
            hitSlop={8}
            onPress={() => {
              if (drive.live) poppinsUiOrchestrator.pause();
              router.push('/settings' as never);
            }}
            style={[
              styles.settings,
              {
                borderColor: `${accent}55`,
                backgroundColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.45)',
              },
            ]}>
            <MaterialIcons name="settings" size={14} color={accent} />
            <Text style={[styles.settingsLabel, { color: accent }]}>Settings</Text>
          </Pressable>
          </TourTarget>
        </View>
      </View>
      <View style={[styles.hairline, { backgroundColor: xmas ? xmas.line : `${accent}66` }, xmas ? { height: 1.5 } : null]} />
    </View>
  );
}

/**
 * Total sticky offset for ScrollView / header content under GlobalHeaderChips.
 * Always use the default so Home, Tasks, Plan, Rewards, Poppins, Groceries share one gap.
 */
export function useTabChromePaddingTop(extra = TAB_CHROME_CONTENT_GAP) {
  const insets = useSafeAreaInsets();
  return insets.top + 6 + TAB_CHROME_BODY + extra;
}

const styles = StyleSheet.create({
  chrome: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 40,
    overflow: 'hidden',
  },
  row: {
    height: TAB_CHROME_BODY,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  logoWrap: {
    justifyContent: 'center',
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  bell: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  badgeText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '800',
  },
  settings: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
  },
  settingsLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  hairline: {
    height: StyleSheet.hairlineWidth,
  },
});
