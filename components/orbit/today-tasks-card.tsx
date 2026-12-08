import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { Link, router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { Avatar } from '@/components/orbit/avatar';
import { FireEdgeProgress } from '@/components/orbit/fire-edge-progress';
import { CandyCaneStripes } from '@/components/orbit/seasonal/season-decor';
import { GlassCard } from '@/components/orbit/glass-card';
import { freshnessLabel } from '@/lib/refresh/day-rollover';
import { glassFill, useOrbitColors } from '@/lib/theme/use-orbit-colors';
import { isAvatarImageUri, MEMBER_ACCENTS, memberDisplayEmoji } from '@/lib/game-levels';
import { isSharedDeviceRole } from '@/lib/household/shared-device';
import { tasksTabHref } from '@/lib/navigation/open-tasks-tab';
import { needsSidekickPhotoReply } from '@/lib/tasks/proof-eligibility';
import { taskMatchesAssignee } from '@/lib/tasks/split-assign';
import { isTodayTask } from '@/lib/tasks/today';
import { radius } from '@/constants/orbit-theme';
import type { AccentTheme } from '@/constants/accent-themes';
import type { HouseholdMember, HouseholdTask } from '@/types/orbit';
import { AppText as Text } from '@/components/orbit/app-text';

type TodayTasksCardProps = {
  tasks: HouseholdTask[];
  members: HouseholdMember[];
  currentMember?: HouseholdMember | null;
  accentTheme: AccentTheme;
  /** Household IANA timezone — matches expiry / streak day boundaries. */
  timeZone?: string;
  /** Admin / household managers can open a member’s Tasks view from the chips. */
  canFocusMembers?: boolean;
  mineOnly?: boolean;
  streak: number;
  onAwardDailyStreak?: () => void;
  /** When the figures on this card were last settled. Drives the freshness line. */
  lastRefreshedAt?: number | null;
  /** Tapping the time re-runs the catch-up. Omitted on screens that cannot refresh. */
  onRefresh?: () => void;
};

function PersonChipEnter({ index, children }: { index: number; children: ReactNode }) {
  const opacity = useSharedValue(0);
  const translateY = useSharedValue(8);

  useEffect(() => {
    opacity.value = withDelay(index * 70, withSpring(1, { damping: 18, stiffness: 160 }));
    translateY.value = withDelay(index * 70, withSpring(0, { damping: 18, stiffness: 160 }));
  }, [index, opacity, translateY]);

  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }],
  }));

  return <Animated.View style={style}>{children}</Animated.View>;
}

export function TodayTasksCard({
  tasks,
  members,
  currentMember,
  accentTheme,
  timeZone,
  canFocusMembers = false,
  mineOnly = false,
  streak,
  onAwardDailyStreak,
  lastRefreshedAt,
  onRefresh,
}: TodayTasksCardProps) {
  const { c, isDark, glass, glassBorder } = useOrbitColors();
  // Recompute “today” when the store ticks (poll / expiry) without waiting for midnight remount.
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    setNowTick(Date.now());
  }, [tasks]);

  const [spinning, setSpinning] = useState(false);
  const spin = useSharedValue(0);
  useEffect(() => {
    if (!spinning) {
      spin.value = 0;
      return;
    }
    spin.value = withRepeat(
      withTiming(360, { duration: 700, easing: Easing.linear }),
      -1,
      false
    );
  }, [spinning, spin]);
  const freshSpinStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${spin.value}deg` }],
  }));
  // The freshness line ages on its own, so "just now" does not sit there for an hour.
  const [freshTick, setFreshTick] = useState(() => Date.now());
  useEffect(() => {
    if (lastRefreshedAt == null) return;
    const id = setInterval(() => setFreshTick(Date.now()), 30_000);
    return () => clearInterval(id);
  }, [lastRefreshedAt]);

  const freshness = freshnessLabel(lastRefreshedAt ?? null, freshTick);

  const tapRefresh = useCallback(() => {
    if (!onRefresh || spinning) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSpinning(true);
    onRefresh();
    // The catch-up resolves through the store, so the spin is timed rather than awaited —
    // long enough to read as deliberate, short enough not to feel stuck.
    setTimeout(() => setSpinning(false), 900);
  }, [onRefresh, spinning]);

  const scoped = useMemo(() => {
    const now = new Date(nowTick);
    const today = tasks.filter((task) => isTodayTask(task, now, timeZone));
    const isAdmin =
      currentMember?.role === 'admin' || currentMember?.role === 'owner';
    const withoutAdminHomework = isAdmin
      ? today.filter((task) => {
          const homework =
            task.category === 'homework_education' || /homework/i.test(task.category);
          if (!homework) return true;
          return taskMatchesAssignee(task, currentMember?.name);
        })
      : today;
    if (mineOnly && currentMember) {
      return withoutAdminHomework.filter((task) => {
        const homework =
          task.category === 'homework_education' || /homework/i.test(task.category);
        if (isAdmin && homework && !taskMatchesAssignee(task, currentMember.name)) return false;
        return taskMatchesAssignee(task, currentMember.name);
      });
    }
    return withoutAdminHomework;
  }, [currentMember, mineOnly, nowTick, tasks, timeZone]);

  const done = scoped.filter((task) => task.status === 'Completed').length;
  const openCount = scoped.filter((task) => task.status !== 'Completed').length;
  const total = Math.max(1, scoped.length);
  const pct = Math.round((done / total) * 100);
  const progress = scoped.length === 0 ? 0 : done / scoped.length;
  const complete = scoped.length > 0 && done === scoped.length && openCount === 0;

  const perPerson = useMemo(() => {
    if (mineOnly) return [];
    return members
      .filter(
        (member) =>
          member.status === 'active' &&
          member.role !== 'guest' &&
          !isSharedDeviceRole(member.role)
      )
      .map((member) => {
        const theirs = scoped.filter((task) => taskMatchesAssignee(task, member.name));
        const finished = theirs.filter((task) => task.status === 'Completed').length;
        return {
          member,
          done: finished,
          total: theirs.length,
          color: MEMBER_ACCENTS[member.name]?.color ?? accentTheme.primary,
        };
      })
      .filter((row) => row.total > 0)
      .sort((a, b) => b.done / Math.max(1, b.total) - a.done / Math.max(1, a.total));
  }, [accentTheme.primary, members, mineOnly, scoped]);

  // Open + photo-needed first; at most one freshly completed row so the card stays live.
  const preview = useMemo(() => {
    const photoNeeded = scoped.filter((task) => needsSidekickPhotoReply(task));
    const open = scoped.filter(
      (task) => task.status !== 'Completed' && !needsSidekickPhotoReply(task)
    );
    const freshlyDone = scoped.filter(
      (task) => task.status === 'Completed' && !needsSidekickPhotoReply(task)
    );
    const limit = mineOnly ? 6 : 5;
    const head = [...photoNeeded, ...open].slice(0, limit);
    if (head.length < limit && freshlyDone[0]) {
      return [...head, freshlyDone[0]].slice(0, limit);
    }
    return head;
  }, [mineOnly, scoped]);

  useEffect(() => {
    if (complete && onAwardDailyStreak) {
      onAwardDailyStreak();
    }
  }, [complete, onAwardDailyStreak]);

  return (
    <View style={styles.wrap}>
      <FireEdgeProgress progress={progress} radius={24}>
        <LinearGradient
          colors={[`${accentTheme.primary}22`, `${accentTheme.primary}08`, 'transparent']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.wash, { borderColor: `${accentTheme.primary}33` }]}>
          <GlassCard style={styles.card}>
            <View style={styles.sectionHead}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.sectionTitle, { color: c.text }]}>
                  {mineOnly ? 'My tasks today' : "Today's Tasks"}
                </Text>
                <View style={styles.eyebrowRow}>
                  <Text style={[styles.eyebrow, { color: c.textSubtle }]}>
                    {done} of {scoped.length} complete
                    {complete ? ' · daily streak ready' : openCount > 0 ? ` · ${openCount} still open` : ''}
                  </Text>
                  {onRefresh && freshness ? (
                    <Pressable
                      onPress={tapRefresh}
                      hitSlop={10}
                      accessibilityRole="button"
                      accessibilityLabel={`Updated ${freshness}. Tap to update now.`}
                      style={({ pressed }) => [styles.freshBtn, { opacity: pressed ? 0.6 : 1 }]}>
                      <Animated.View style={freshSpinStyle}>
                        <MaterialIcons
                          name="refresh"
                          size={12}
                          color={spinning ? accentTheme.primary : c.textSubtle}
                        />
                      </Animated.View>
                      <Text
                        style={[
                          styles.freshText,
                          { color: spinning ? accentTheme.primary : c.textSubtle },
                        ]}>
                        {spinning ? 'Updating…' : freshness}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
              <View style={styles.rightMeta}>
                <View style={[styles.streakChip, complete && styles.streakChipHot]}>
                  <MaterialIcons
                    name="local-fire-department"
                    size={14}
                    color={complete ? '#FB923C' : c.warning}
                  />
                  <Text style={[styles.streakText, { color: complete ? '#FB923C' : c.warning }]}>
                    {streak}d
                  </Text>
                </View>
                <View style={[styles.pctPill, { backgroundColor: glass(0.08) }]}>
                  <Text style={[styles.pctPillText, { color: c.textSoft }]}>{pct}%</Text>
                </View>
              </View>
            </View>

            <View style={[styles.progressTrack, { backgroundColor: glass(0.08) }]}>
              <View style={[styles.progressFill, { width: `${pct}%`, overflow: 'hidden' }]}>
                <LinearGradient
                  colors={
                    complete ? ['#FB923C', '#FBBF24'] : [accentTheme.primary, accentTheme.secondary]
                  }
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={StyleSheet.absoluteFill}
                />
                <CandyCaneStripes height={8} />
              </View>
            </View>

            {!mineOnly && perPerson.length > 0 ? (
              <View style={styles.personRow}>
                {perPerson.map((row, index) => {
                  const chip = (
                    <>
                      <Avatar
                        name={row.member.name}
                        emoji={memberDisplayEmoji(row.member)}
                        imageUri={
                          isAvatarImageUri(row.member.avatar) ? row.member.avatar : undefined
                        }
                        size="xs"
                      />
                      <Text style={[styles.personName, { color: row.color }]} numberOfLines={1}>
                        {row.member.name}
                      </Text>
                      <Text style={[styles.personCount, { color: c.textMuted }]}>
                        {row.done}/{row.total}
                      </Text>
                    </>
                  );
                  return (
                    <PersonChipEnter key={row.member.id} index={index}>
                      {canFocusMembers ? (
                        <Link href={tasksTabHref({ memberName: row.member.name }) as never} asChild>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Open ${row.member.name}'s tasks`}
                            // Flattened: Link asChild rejects style arrays on web.
                            style={StyleSheet.flatten([
                              styles.personChip,
                              styles.personChipPressable,
                              {
                                borderColor: `${row.color}88`,
                                backgroundColor: `${row.color}18`,
                              },
                            ])}>
                            {chip}
                          </Pressable>
                        </Link>
                      ) : (
                        <View
                          style={[
                            styles.personChip,
                            {
                              borderColor: `${row.color}55`,
                              backgroundColor: glassFill(isDark, 0.04),
                            },
                          ]}>
                          {chip}
                        </View>
                      )}
                    </PersonChipEnter>
                  );
                })}
              </View>
            ) : null}

            {preview.length === 0 ? (
              <Text style={[styles.eyebrow, { color: c.textSubtle }]}>All clear for today.</Text>
            ) : (
              preview.map((task, index) => {
                const photoNeeded = needsSidekickPhotoReply(task);
                const finished = task.status === 'Completed' && !photoNeeded;
                return (
                  <Animated.View
                    key={task.id}
                    entering={FadeInDown.delay(80 + index * 40).springify()}>
                    <Pressable
                      style={[
                        styles.taskRow,
                        photoNeeded && {
                          backgroundColor: `${c.warning}14`,
                          borderRadius: radius.control,
                          paddingHorizontal: 8,
                          marginHorizontal: -8,
                        },
                      ]}
                      onPress={() =>
                        router.push(
                          (photoNeeded
                            ? `/task/${task.id}?proof=reply`
                            : `/task/${task.id}`) as never
                        )
                      }>
                      <View
                        style={[
                          styles.check,
                          { borderColor: photoNeeded ? `${c.warning}88` : glassBorder(0.2) },
                          finished && styles.checkDone,
                          photoNeeded && { backgroundColor: `${c.warning}22` },
                        ]}>
                        {photoNeeded ? (
                          <MaterialIcons name="photo-camera" size={12} color={c.warning} />
                        ) : finished ? (
                          <MaterialIcons name="check" size={12} color={c.ink} />
                        ) : null}
                      </View>
                      <Text
                        style={[
                          styles.taskText,
                          { color: photoNeeded ? c.text : finished ? c.textSubtle : c.text },
                          finished && styles.taskDone,
                        ]}
                        numberOfLines={1}>
                        {photoNeeded ? `${task.title} · photo` : task.title}
                      </Text>
                      {!mineOnly ? (
                        <Text style={[styles.assignee, { color: c.textSubtle }]}>
                          {task.assignee?.[0] ?? '?'}
                        </Text>
                      ) : null}
                    </Pressable>
                  </Animated.View>
                );
              })
            )}

            <Link
              href={tasksTabHref({
                status: complete ? 'completed' : 'active',
              }) as never}
              asChild>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Open tasks"
                hitSlop={12}
                style={styles.linkBtn}>
                <Text style={[styles.link, { color: accentTheme.primary, textAlign: 'center' }]}>
                  Open tasks
                </Text>
                <MaterialIcons name="chevron-right" size={16} color={accentTheme.primary} />
              </Pressable>
            </Link>
          </GlassCard>
        </LinearGradient>
      </FireEdgeProgress>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'stretch', width: '100%' },
  wash: {
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  card: { gap: 8, paddingBottom: 10, backgroundColor: 'transparent' },
  sectionHead: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: 10,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  eyebrowRow: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  freshBtn: { alignItems: 'center', flexDirection: 'row', gap: 3, minHeight: 20 },
  freshText: { fontSize: 11, fontWeight: '600' },
  eyebrow: { fontSize: 12 },
  rightMeta: { alignItems: 'flex-end', gap: 6 },
  streakChip: {
    alignItems: 'center',
    backgroundColor: 'rgba(251,146,60,0.12)',
    borderRadius: 999,
    flexDirection: 'row',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  streakChipHot: {
    backgroundColor: 'rgba(251,146,60,0.28)',
  },
  streakText: {
    fontSize: 12,
    fontWeight: '800',
  },
  pctPill: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  pctPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  progressTrack: {
    borderRadius: 999,
    height: 8,
    overflow: 'hidden',
  },
  progressFill: {
    borderRadius: 999,
    height: 8,
  },
  personRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  personChip: {
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  personChipPressable: {
    minHeight: 32,
  },
  personName: { fontSize: 12, fontWeight: '700', maxWidth: 72 },
  personCount: { fontSize: 11, fontWeight: '700' },
  taskRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
    minHeight: 36,
    paddingVertical: 4,
  },
  check: {
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 2,
    height: 24,
    justifyContent: 'center',
    width: 24,
  },
  checkDone: { backgroundColor: '#34D399', borderColor: '#34D399' },
  taskText: { flex: 1, fontSize: 14, fontWeight: '600' },
  taskDone: { textDecorationLine: 'line-through' },
  assignee: { fontSize: 12, fontWeight: '700' },
  linkBtn: {
    alignItems: 'center',
    alignSelf: 'stretch',
    flexDirection: 'row',
    gap: 2,
    justifyContent: 'center',
    marginBottom: 0,
    marginTop: 4,
    minHeight: 44,
    paddingVertical: 10,
  },
  link: { fontSize: 13, fontWeight: '700' },
});
