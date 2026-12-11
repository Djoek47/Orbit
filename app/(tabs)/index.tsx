import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, RefreshControl, StyleSheet, View, type ScrollView } from 'react-native';
import Animated, { useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';

import { Avatar } from '@/components/orbit/avatar';
import { GlassCard } from '@/components/orbit/glass-card';
import { GettingStartedCard } from '@/components/orbit/tour/getting-started-card';
import { PromoterPromptCard } from '@/components/orbit/promoter-prompt-card';
import { ChristmasCountdownCard, SeasonCard } from '@/components/orbit/seasonal/seasonal-card';
import { TourTarget } from '@/components/orbit/tour/tour-target';
import { TourUpgradeOfferCard } from '@/components/orbit/tour/tour-upgrade-offer';
import { TourContinueCard } from '@/components/orbit/tour/tour-continue-card';
import { useTourControls } from '@/components/orbit/tour/tour-provider';
import { useTourScroll } from '@/components/orbit/tour/use-tour-scroll';
import { markTourSessionHealthy } from '@/lib/tour/tour-crash-recovery';
import { HomeHouseRulesCard } from '@/components/orbit/home-house-rules-card';
import { LargeTitleHeader } from '@/components/orbit/large-title-header';
import { Leaderboard, type LeaderboardEntry } from '@/components/orbit/leaderboard';
import { PoppinsCard } from '@/components/orbit/poppins-card';
import { Split, useAdaptive, useScreenPad } from '@/components/orbit/layout/adaptive';
import { PageEyebrow } from '@/components/orbit/page-eyebrow';
import { SharedDeviceSwitchMenu } from '@/components/orbit/shared-device-switch-menu';
import { TaskProofRequestSheet } from '@/components/orbit/task-proof-sheets';
import { StreakRescueSheet } from '@/components/orbit/streak-rescue-sheet';
import { StreakLostSheet } from '@/components/orbit/streak-lost-sheet';
import { TodayTasksCard } from '@/components/orbit/today-tasks-card';
import { useTabChromePaddingTop } from '@/components/orbit/global-header-chips';
import { useMajordomoName } from '@/lib/ai/use-majordomo-name';
import { VOCAB } from '@/constants/vocabulary';
import { orbitScreen, radius, space, typography } from '@/constants/orbit-theme';
import { isAvatarImageUri, memberDisplayEmoji } from '@/lib/game-levels';
import { orbitAlert } from '@/components/orbit/orbit-alert';
import {
  buildHomeHealthMetrics,
  personalStreakDays,
  resolveHomeHealthRole,
} from '@/lib/home-health-metrics';
import {
  isSharedDeviceAccount,
  isSharedDeviceRole,
} from '@/lib/household/shared-device';
import { isOnRecess } from '@/lib/recess/recess-engine';
import {
  displayTaskXp,
  normalizeRewardSettings,
} from '@/lib/rewards/reward-mode';
import { formatLocalDate } from '@/lib/streaks/local-date';
import { visibleEventsForMember } from '@/lib/calendar/plan-visibility';
import { useDayRollover } from '@/lib/refresh/use-day-rollover';
import { useHomeLiveRefresh } from '@/lib/refresh/use-home-live-refresh';
import { useHouseholdRefresh } from '@/lib/refresh/use-household-refresh';
import { useOrbitColors } from '@/lib/theme/use-orbit-colors';
import { canShowPoppinsTab } from '@/lib/sidekick/permissions';
import { canAdminRequestTaskProof, needsSidekickPhotoReply } from '@/lib/tasks/proof-eligibility';
import { composeHomeGlance, msUntilNextHomeGlance } from '@/lib/poppins/home-glance';
import { greetingWord } from '@/lib/time/greeting';
import { useOrbit } from '@/store/orbit-store';
import { AppText as Text } from '@/components/orbit/app-text';

export default function HomeScreen() {
  const chromePad = useTabChromePaddingTop();
  const {
    accentTheme,
    awardDailyStreak,
    confirmVerification,
    household,
    markNotDone,
    metrics,
    currentMember,
    permissions,
    redeemStreak,
    requestAnotherProof,
    rewardCapabilities,
    v2Permissions,
    orbitPalette,
    switchPersona,
  } = useOrbit();
  const tour = useTourControls();
  const { refreshing, onRefresh } = useHouseholdRefresh();
  useHomeLiveRefresh();
  // Keeping the data fresh and rolling the day are different jobs — this is the second.
  const { lastRefreshedAt, refreshNow } = useDayRollover();
  const majordomoName = useMajordomoName();
  const { c, glass } = useOrbitColors();
  const scrollRef = useRef<ScrollView>(null);
  // The offset is already tracked for the header; the tour reads it from there.
  useTourScroll('/(tabs)', scrollRef, { getOffset: () => scrollY.value });

  useEffect(() => {
    const id = setTimeout(() => {
      void markTourSessionHealthy();
    }, 5000);
    return () => clearTimeout(id);
  }, []);
  const rewardSettings = useMemo(
    () =>
      normalizeRewardSettings({
        rewardMode: household.rewardMode,
        hygieneRewarded: household.hygieneRewarded,
        hygieneXp: household.hygieneXp,
      }),
    [household.hygieneRewarded, household.hygieneXp, household.rewardMode]
  );
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });

  const displayName = currentMember?.name ?? household.greetingName;
  const firstName = displayName.trim().split(/\s+/)[0] || displayName;
  const pendingApprovals = useMemo(
    () =>
      household.tasks.filter(
        (task) =>
          task.status === 'Completed' &&
          (task.verification === 'unreviewed' || task.verification === 'proof_requested')
      ),
    [household.tasks]
  );
  // Admin personal login: drop any leftover shared-tablet Switch binding from testing.
  useEffect(() => {
    if (currentMember?.role !== 'owner' && currentMember?.role !== 'admin') return;
    void import('@/lib/device/device-session').then(({ demoteSharedSessionForPersonalAdmin }) =>
      demoteSharedSessionForPersonalAdmin(currentMember.role)
    );
  }, [currentMember?.id, currentMember?.role]);

  const sharedKidMode =
    isSharedDeviceAccount(currentMember, household.members) || currentMember?.role === 'child';
  const healthRole = resolveHomeHealthRole(currentMember, {
    isAdmin: permissions.canManageHousehold,
  });
  const healthItems = useMemo(
    () =>
      buildHomeHealthMetrics({
        role: healthRole,
        metrics,
        household,
        currentMember,
      }),
    [healthRole, metrics, household, currentMember],
  );

  const groceryListItems = useMemo(
    () =>
      household.groceries.filter(
        (g) => g.status === 'Missing' || g.status === 'Low' || g.status === 'Purchased'
      ),
    [household.groceries]
  );
  const groceryActive = groceryListItems.filter((g) => g.status !== 'Purchased');
  const groceryCategoryCount = useMemo(() => {
    const cats = new Set(
      groceryActive.map((g) => (g.category || 'Other').trim().toLowerCase()).filter(Boolean)
    );
    return cats.size;
  }, [groceryActive]);
  const grocerySubtitle =
    groceryActive.length === 0
      ? 'List is empty'
      : `${groceryActive.length} item${groceryActive.length === 1 ? '' : 's'} · ${groceryCategoryCount} categor${
          groceryCategoryCount === 1 ? 'y' : 'ies'
        }`;
  const groceryHasNewBadge = useMemo(() => {
    if (!permissions.canManageHousehold && !permissions.canManageGroceries) return false;
    const opened = household.groceriesLastOpenedAt
      ? Date.parse(household.groceriesLastOpenedAt)
      : 0;
    // Badge when there are active items and admin hasn't opened list this session / ever
    return groceryActive.length > 0 && (!opened || Number.isNaN(opened));
  }, [
    groceryActive.length,
    household.groceriesLastOpenedAt,
    permissions.canManageGroceries,
    permissions.canManageHousehold,
  ]);
  const nextEvent = useMemo(() => {
    const todayKey = formatLocalDate(new Date(), household.timezone);
    const ordered = [
      ...household.events.filter(
        (event) =>
          event.date === 'Today' ||
          (event.startsAt ?? '').startsWith(todayKey) ||
          event.date.toLowerCase().includes('today')
      ),
      ...household.events,
    ].filter((event, index, arr) => arr.findIndex((item) => item.id === event.id) === index);
    return visibleEventsForMember(ordered, currentMember)[0] ?? null;
  }, [currentMember, household.events, household.timezone]);

  const weekLeaders = useMemo<LeaderboardEntry[]>(() => {
    return household.members
      .filter(
        (member) =>
          member.status === 'active' &&
          member.role !== 'guest' &&
          !isSharedDeviceRole(member.role)
      )
      .map((member) => ({
        id: member.id,
        name: member.name,
        avatarEmoji: memberDisplayEmoji(member),
        avatarImageUri: isAvatarImageUri(member.avatar) ? member.avatar : undefined,
        xp: member.weekXp ?? 0,
      }));
  }, [household.members]);

  const personalWeekXp = currentMember?.weekXp ?? 0;
  const personalTotalXp = currentMember?.xp ?? 0;
  const personalStreak = personalStreakDays(currentMember);

  const todayLocal = formatLocalDate(new Date(), household.timezone);
  const recessPeriods = household.recessPeriods ?? [];
  const selfOnRecess =
    currentMember != null && isOnRecess(recessPeriods, currentMember.id, todayLocal);
  const othersOnRecess = household.members.filter(
    (m) =>
      m.id !== currentMember?.id &&
      isOnRecess(recessPeriods, m.id, todayLocal) &&
      !isSharedDeviceRole(m.role)
  );

  const [glanceNow, setGlanceNow] = useState(() => new Date());
  useEffect(() => {
    const wait = msUntilNextHomeGlance(glanceNow);
    const id = setTimeout(() => setGlanceNow(new Date()), wait);
    return () => clearTimeout(id);
  }, [glanceNow]);
  const homeGlance = useMemo(
    () =>
      composeHomeGlance({
        now: glanceNow,
        firstName,
        memberName: currentMember?.name ?? firstName,
        householdView: permissions.canManageHousehold,
        tasks: household.tasks,
        missingGroceries: household.groceries.filter(
          (item) => item.status === 'Missing' || item.status === 'Low'
        ),
        nextEvent: nextEvent
          ? { title: nextEvent.title, time: nextEvent.time }
          : null,
        pendingApprovals: pendingApprovals.length,
        speaker: majordomoName,
        timeZone: household.timezone,
      }),
    [
      currentMember?.name,
      firstName,
      glanceNow,
      household.groceries,
      household.tasks,
      household.timezone,
      nextEvent,
      majordomoName,
      pendingApprovals.length,
      permissions.canManageHousehold,
    ]
  );

  const [rescueVisible, setRescueVisible] = useState(false);
  const [rescueOffer, setRescueOffer] = useState<{
    streakDays: number;
    estimatedXpCost: number;
    freeEligible: boolean;
  } | null>(null);
  const [proofTaskId, setProofTaskId] = useState<string | null>(null);
  const [proofBusy, setProofBusy] = useState(false);
  const proofRequestTask = household.tasks.find((task) => task.id === proofTaskId) ?? null;
  const [streakLostVisible, setStreakLostVisible] = useState(false);
  const [streakLost, setStreakLost] = useState<{
    streakDays: number;
    reason: string | null;
    streakEndedAt: string;
  } | null>(null);

  // Streak prompts come from the member's streak on the server (natural streak): a missed
  // day with this month's Rescue still unused offers the Rescue; an ended streak shows once.
  const streakState = currentMember?.streakState ?? null;
  useEffect(() => {
    if (!currentMember || !streakState) return;
    let cancelled = false;
    void (async () => {
      const [{ hasAcknowledgedStreakLost }, { rescueAvailableFor }] = await Promise.all([
        import('@/lib/streaks/streak-lost-ack'),
        import('@/lib/streaks/natural-streak'),
      ]);
      if (cancelled) return;
      if (streakState.rescuePending && rescueAvailableFor(streakState, streakState.rescuePending)) {
        setRescueOffer({ streakDays: streakState.streak, estimatedXpCost: 0, freeEligible: true });
        setRescueVisible(true);
        setStreakLostVisible(false);
        return;
      }
      if (streakState.endedOn && streakState.streak === 0) {
        const seen = await hasAcknowledgedStreakLost(currentMember.id, streakState.endedOn);
        if (cancelled || seen) {
          setStreakLostVisible(false);
          return;
        }
        setStreakLost({
          streakDays: Math.max(streakState.best, 1),
          reason: 'missed',
          streakEndedAt: streakState.endedOn,
        });
        setStreakLostVisible(true);
        return;
      }
      setStreakLostVisible(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [
    currentMember?.id,
    streakState?.rescuePending,
    streakState?.endedOn,
    streakState?.streak,
    streakState?.best,
    streakState?.rescueMonth,
  ]);


  const screenPad = useScreenPad();
  const { xwide } = useAdaptive();
  // iPad: Home splits into two columns (see components/orbit/layout/adaptive). A phone keeps
  // the single column in its usual order.
  const homeHouseRules = (
    <>
        {sharedKidMode ? (
          <TourTarget id="home.houseRules">
          <HomeHouseRulesCard
            household={household}
            currentMember={currentMember}
            accentColor={accentTheme.primary}
            onPress={() => router.push('/house-rules' as never)}
          />
          </TourTarget>
        ) : null}
    </>
  );
  const homeNotices = (
    <>
        <PromoterPromptCard />
        <SeasonCard placement="home" />
        <ChristmasCountdownCard />
        <TourUpgradeOfferCard />
        <TourContinueCard />
        {tour?.checklistVisible ? (
          <GettingStartedCard
            hidden={Boolean(tour.tourState?.checklistHidden)}
            onHide={() => tour.hideChecklist()}
            onAllDoneSeen={() => tour.hideChecklist()}
          />
        ) : null}

        {selfOnRecess ? (
          <GlassCard>
            <Text style={[typography.body, { color: orbitPalette.text }]}>
              You&apos;re on {VOCAB.recess.toLowerCase()}. Your {personalStreak}-day streak is safe.
            </Text>
          </GlassCard>
        ) : othersOnRecess.length > 0 ? (
          <GlassCard>
            <Text style={[typography.body, { color: orbitPalette.text }]}>
              {othersOnRecess.map((m) => m.name).join(', ')}{' '}
              {othersOnRecess.length === 1 ? 'is' : 'are'} on {VOCAB.recess.toLowerCase()}.
            </Text>
          </GlassCard>
        ) : null}
    </>
  );
  const homePoppins = (
        <PoppinsCard
          kind={homeGlance.kind}
          speaker={majordomoName}
          message={homeGlance.message}
          actions={
            canShowPoppinsTab({
              role: currentMember?.role,
              sidekickPoppinsAi: household.sidekickPoppinsAi,
            })
              ? [{ label: `Open ${majordomoName}`, onPress: () => router.push('/(tabs)/poppins' as never) }]
              : []
          }
        />
  );
  const homeApprovals = (
    <>
        {v2Permissions.canApproveCompletion && pendingApprovals.length > 0 ? (
          <GlassCard style={styles.approvalsCard}>
            <View style={styles.approvalsHead}>
              <Text style={[typography.title2, { color: orbitPalette.text }]}>Approvals</Text>
              <View style={[styles.approvalsBadge, { backgroundColor: accentTheme.primary }]}>
                <Text style={styles.approvalsBadgeText}>{pendingApprovals.length}</Text>
              </View>
            </View>
            <Text style={[typography.footnote, { color: c.textMuted, marginBottom: 8 }]}>
              XP already awarded — confirm or ask for another photo.
            </Text>
            {pendingApprovals.slice(0, 6).map((task) => (
              <View key={task.id} style={styles.approvalRow}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[typography.headline, { color: orbitPalette.text }]} numberOfLines={1}>
                    {task.assignee} · {task.title}
                  </Text>
                  <Text style={[typography.caption1, { color: c.textMuted }]}>
                    +{displayTaskXp(task, rewardSettings)} XP
                    {task.verification === 'proof_requested' ? ' · waiting on photo' : ''}
                  </Text>
                </View>
                <Pressable
                  onPress={() => void confirmVerification(task.id)}
                  style={[styles.approvalBtn, { backgroundColor: `${accentTheme.primary}22` }]}>
                  <Text style={{ color: accentTheme.primary, fontWeight: '700', fontSize: 12 }}>
                    Confirm
                  </Text>
                </Pressable>
                {needsSidekickPhotoReply(task) ? (
                  <View style={[styles.approvalBtn, { backgroundColor: `${c.warning}18` }]}>
                    <Text style={{ color: c.warning, fontWeight: '700', fontSize: 12 }}>Photo asked</Text>
                  </View>
                ) : canAdminRequestTaskProof(
                    task,
                    household.members.find((member) => member.name === task.assignee)
                  ) ? (
                  <Pressable
                    onPress={() => setProofTaskId(task.id)}
                    style={[styles.approvalBtn, { backgroundColor: glass(0.08) }]}>
                    <Text style={{ color: c.text, fontWeight: '700', fontSize: 12 }}>Ask photo</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  onPress={() => {
                    void markNotDone(task.id).catch((error: unknown) => {
                      const detail =
                        error instanceof Error && error.message
                          ? error.message
                          : 'Try again in a moment.';
                      orbitAlert('Couldn’t undo', detail);
                    });
                  }}
                  style={[styles.approvalBtn, { backgroundColor: 'rgba(248,113,113,0.12)' }]}>
                  <Text style={{ color: '#F87171', fontWeight: '700', fontSize: 12 }}>
                    Not done
                  </Text>
                </Pressable>
              </View>
            ))}
            {pendingApprovals.length > 1 ? (
              <Pressable
                onPress={() => {
                  void Promise.all(pendingApprovals.map((task) => confirmVerification(task.id)));
                }}
                style={{ marginTop: 8 }}>
                <Text style={{ color: accentTheme.primary, fontWeight: '700' }}>Confirm all</Text>
              </Pressable>
            ) : null}
          </GlassCard>
        ) : null}
    </>
  );
  const homeDestinations = (
          <View style={styles.destRow}>
            <TourTarget id="home.groceryCard" style={styles.destSlot}>
              <Pressable
                style={[
                  styles.destCard,
                  xwide ? styles.destCardWide : null,
                  {
                    borderColor: glass(0.1),
                    backgroundColor: glass(0.05),
                  },
                ]}
                onPress={() => router.push('/(tabs)/groceries' as never)}>
                {groceryHasNewBadge ? (
                  <View style={[styles.destBadge, { backgroundColor: accentTheme.primary }]} />
                ) : null}
                <MaterialIcons name="shopping-cart" size={28} color={accentTheme.primary} />
                <Text
                  style={[typography.headline, { color: orbitPalette.text, textAlign: 'center' }]}
                  numberOfLines={1}>
                  Groceries
                </Text>
                <Text
                  style={[
                    typography.footnote,
                    { color: orbitPalette.textSoft, textAlign: 'center' },
                  ]}
                  numberOfLines={2}>
                  {grocerySubtitle}
                </Text>
              </Pressable>
            </TourTarget>
            <View style={styles.destSlot}>
              <Pressable
                style={[
                  styles.destCard,
                  xwide ? styles.destCardWide : null,
                  {
                    borderColor: glass(0.1),
                    backgroundColor: glass(0.05),
                  },
                ]}
                onPress={() => router.push('/(tabs)/plan' as never)}>
                <MaterialIcons name="calendar-today" size={28} color={accentTheme.primary} />
                <Text
                  style={[typography.headline, { color: orbitPalette.text, textAlign: 'center' }]}
                  numberOfLines={1}>
                  Plan
                </Text>
                <Text
                  style={[
                    typography.footnote,
                    { color: orbitPalette.textSoft, textAlign: 'center' },
                  ]}
                  numberOfLines={2}>
                  {nextEvent ? `${nextEvent.title} · ${nextEvent.time}` : 'Nothing on the calendar'}
                </Text>
              </Pressable>
            </View>
          </View>
  );
  // Today — unified typography-led section (tasks + grocery/event stats together).
  const homeToday = (withDestinations: boolean) => (
        <View style={styles.todaySection}>
          <Text style={[typography.title2, { color: orbitPalette.text }]}>Today</Text>
          <TourTarget id="home.todayTasks">
          <TodayTasksCard
            tasks={household.tasks}
            members={household.members}
            currentMember={currentMember}
            accentTheme={accentTheme}
            timeZone={household.timezone}
            canFocusMembers={permissions.canManageHousehold}
            mineOnly={sharedKidMode}
            streak={personalStreak}
            onAwardDailyStreak={() => {
              void awardDailyStreak();
            }}
            lastRefreshedAt={lastRefreshedAt}
            onRefresh={refreshNow}
          />
          </TourTarget>
          {withDestinations ? homeDestinations : null}
        </View>
  );
  // This week — demoted preview, not competing with Today.
  const homeWeek = (
        <View style={styles.weekSection}>
          <View style={styles.sectionHead}>
            <Text style={[typography.title3, { color: orbitPalette.text }]}>This week</Text>
            {rewardCapabilities.xpEnabled || rewardCapabilities.rewardsEnabled ? (
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: '/rewards',
                    params: { surface: rewardCapabilities.xpEnabled ? 'ranks' : 'rewards' },
                  } as never)
                }
                hitSlop={8}>
                <Text style={[typography.footnote, { color: accentTheme.primary, fontWeight: '700' }]}>
                  {sharedKidMode ? 'Rewards' : 'Ranks'}
                </Text>
              </Pressable>
            ) : null}
          </View>
          {sharedKidMode ? (
            <TourTarget id="home.streak">
            <View style={styles.personalXpRow}>
              {rewardCapabilities.xpEnabled ? (
                <>
                  <PersonalStat
                    label="This week"
                    value={`${personalWeekXp} XP`}
                    accent={accentTheme.primary}
                    glassBg={glass(0.05)}
                    labelColor={orbitPalette.textSoft}
                  />
                  <PersonalStat
                    label="Total"
                    value={`${personalTotalXp} XP`}
                    accent={accentTheme.primary}
                    glassBg={glass(0.05)}
                    labelColor={orbitPalette.textSoft}
                  />
                </>
              ) : null}
              <PersonalStat
                label={
                  (currentMember?.streakState?.best ?? 0) > personalStreak
                    ? `Streak · best ${currentMember?.streakState?.best}d`
                    : 'Streak'
                }
                value={`${personalStreak}d`}
                accent={accentTheme.primary}
                glassBg={glass(0.05)}
                labelColor={orbitPalette.textSoft}
              />
            </View>
            </TourTarget>
          ) : rewardCapabilities.xpEnabled && weekLeaders.length > 0 ? (
            <Leaderboard entries={weekLeaders.slice(0, 3)} variant="podium" />
          ) : (
            <Text style={[typography.subheadline, { color: orbitPalette.textSoft }]}>
              {rewardCapabilities.xpEnabled ? 'No XP yet this week.' : 'Keep the household rhythm going.'}
            </Text>
          )}
        </View>
  );
  const homeKidReward = (
    <>
        {sharedKidMode && rewardCapabilities.rewardsEnabled ? (
          <Pressable
            onPress={() =>
              router.push({ pathname: '/rewards', params: { surface: 'rewards' } } as never)
            }
            style={[
              styles.kidRewardCard,
              {
                borderColor: `${accentTheme.primary}44`,
                backgroundColor: glass(0.05),
              },
            ]}>
            <View style={[styles.kidRewardIcon, { backgroundColor: `${accentTheme.primary}22` }]}>
              <MaterialIcons name="card-giftcard" size={22} color={accentTheme.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[typography.headline, { color: orbitPalette.text }]}>Rewards</Text>
              <Text style={[typography.subheadline, { color: orbitPalette.textSoft }]}>
                Privileges your family set up for you
              </Text>
            </View>
            <MaterialIcons name="chevron-right" size={20} color={accentTheme.primary} />
          </Pressable>
        ) : null}
    </>
  );
  const homeHealth = (
        <Pressable onPress={() => router.push('/household-balance' as never)} style={styles.fullBleed}>
          <GlassCard>
            <View style={styles.sectionHead}>
              <Text style={[typography.headline, { color: orbitPalette.text }]}>Household Health</Text>
              <MaterialIcons name="chevron-right" size={16} color={c.textSubtle} />
            </View>
            <View style={styles.healthRow}>
              {healthItems.map((item) => (
                <View key={item.key} style={styles.healthCol}>
                  <View style={styles.healthLabelRow}>
                    <MaterialIcons name={item.icon} size={12} color={item.color} />
                    <Text
                      style={[typography.caption1, styles.healthLabel, { color: orbitPalette.textSoft }]}
                      numberOfLines={1}>
                      {item.label}
                    </Text>
                  </View>
                  <View style={[styles.progressTrack, { backgroundColor: glass(0.06) }]}>
                    <View
                      style={[
                        styles.progressFill,
                        { width: `${Math.max(4, Math.min(100, item.val))}%`, backgroundColor: item.color },
                      ]}
                    />
                  </View>
                  <Text style={[typography.footnote, styles.healthVal, { color: item.color }]}>
                    {item.valueLabel}
                  </Text>
                </View>
              ))}
            </View>
          </GlassCard>
        </Pressable>
  );

  return (
    <>
      <Animated.ScrollView
        ref={scrollRef}
        style={[orbitScreen.container, { backgroundColor: orbitPalette.background }]}
        contentContainerStyle={[
          orbitScreen.content,
          styles.pageContent,
          screenPad,
          { paddingTop: chromePad },
        ]}
        contentInsetAdjustmentBehavior="never"
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator
        persistentScrollbar
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={accentTheme.primary} />
        }>
        {/* Header — greeting + avatar (persona switch), date eyebrow. Kept per design-system/06. */}
        <View style={styles.headerRow}>
          <View style={styles.headerCopy}>
            <PageEyebrow>
              {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
            </PageEyebrow>
            <LargeTitleHeader
              title={`${greetingWord()}, ${firstName}`}
              scrollY={scrollY}
              size="compact"
            />
            <SharedDeviceSwitchMenu
              members={household.members}
              currentMember={currentMember}
              accentColor={accentTheme.primary}
              onSwitchPersona={switchPersona}
            />
          </View>
          <Pressable
            onPress={() => router.push('/settings' as never)}
            accessibilityRole="button"
            accessibilityLabel="Open settings">
            <Avatar
              name={displayName}
              emoji={currentMember ? memberDisplayEmoji(currentMember) : undefined}
              imageUri={
                currentMember?.avatar && isAvatarImageUri(currentMember.avatar)
                  ? currentMember.avatar
                  : undefined
              }
              size="l"
            />
          </Pressable>
        </View>

        <Split
          mainFlex={3}
          sideFlex={2}
          phoneOrder={
            <>
              {homeHouseRules}
              {homeNotices}
              {homePoppins}
              {homeApprovals}
              {homeToday(true)}
              {homeWeek}
              {homeKidReward}
              {homeHealth}
            </>
          }
          main={
            <>
              {homeHouseRules}
              {homeToday(false)}
              {homeNotices}
              {homeHealth}
            </>
          }
          side={
            <>
              {homePoppins}
              {homeApprovals}
              {homeDestinations}
              {homeWeek}
              {homeKidReward}
            </>
          }
        />
      </Animated.ScrollView>
      <StreakRescueSheet
        visible={rescueVisible}
        offer={rescueOffer}
        onAccept={() => {
          void redeemStreak().then(() => {
            setRescueVisible(false);
            setRescueOffer(null);
          });
        }}
        onDecline={() => {
          // Not using it now: the offer stays open until the end of tomorrow, then the
          // streak ends on its own.
          setRescueVisible(false);
          setRescueOffer(null);
        }}
        onDismiss={() => setRescueVisible(false)}
      />
      <TaskProofRequestSheet
        visible={Boolean(proofRequestTask)}
        taskTitle={proofRequestTask?.title ?? ''}
        sidekickName={
          household.members.find((member) => member.name === proofRequestTask?.assignee)?.name ??
          'your Sidekick'
        }
        busy={proofBusy}
        onDismiss={() => setProofTaskId(null)}
        onSend={async (note) => {
          if (!proofRequestTask) return;
          setProofBusy(true);
          try {
            await requestAnotherProof(proofRequestTask.id, note);
            setProofTaskId(null);
            orbitAlert(
              'Photo requested',
              'They’ll get a notification, and the task will ask for a picture.'
            );
          } catch (error) {
            orbitAlert(
              'Couldn’t request a photo',
              error instanceof Error ? error.message : 'Try again in a moment.'
            );
          } finally {
            setProofBusy(false);
          }
        }}
      />
      <StreakLostSheet
        visible={streakLostVisible}
        streakDays={streakLost?.streakDays ?? 0}
        reason={streakLost?.reason}
        showsBest
        onDismiss={() => {
          const memberId = currentMember?.id;
          const endedAt = streakLost?.streakEndedAt;
          setStreakLostVisible(false);
          setStreakLost(null);
          if (memberId && endedAt) {
            void import('@/lib/streaks/streak-lost-ack').then(({ acknowledgeStreakLost }) =>
              acknowledgeStreakLost(memberId, endedAt)
            );
          }
        }}
      />
    </>
  );
}

function PersonalStat({
  label,
  value,
  accent,
  glassBg,
  labelColor,
}: {
  label: string;
  value: string;
  accent: string;
  glassBg: string;
  labelColor: string;
}) {
  return (
    <View style={[styles.personalXpChip, { borderColor: `${accent}55`, backgroundColor: glassBg }]}>
      <Text style={[typography.caption1, { color: labelColor }]}>{label}</Text>
      <Text style={[typography.metricSmall, { color: accent }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  approvalsCard: { gap: 8 },
  approvalsHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  approvalsBadge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  approvalsBadgeText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  approvalRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  approvalBtn: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 6 },
  pageContent: {
    alignItems: 'stretch',
    alignSelf: 'stretch',
    gap: space.xl,
    width: '100%',
  },
  headerRow: {
    alignItems: 'center',
    alignSelf: 'stretch',
    flexDirection: 'row',
    gap: space.sm,
    justifyContent: 'space-between',
  },
  headerCopy: {
    flex: 1,
    gap: 2,
  },
  fullBleed: { alignSelf: 'stretch', width: '100%' },
  todaySection: {
    alignSelf: 'stretch',
    gap: space.sm,
  },
  destRow: {
    alignItems: 'stretch',
    alignSelf: 'stretch',
    flexDirection: 'row',
    gap: space.md,
    width: '100%',
  },
  /** Equal-width slots so TourTarget wrapping Groceries does not skew Plan. */
  destSlot: {
    flex: 1,
    minWidth: 0,
  },
  destCard: {
    alignItems: 'center',
    alignSelf: 'stretch',
    aspectRatio: 1,
    borderCurve: 'continuous',
    borderRadius: radius.card,
    borderWidth: 1,
    gap: space.xs,
    justifyContent: 'center',
    paddingHorizontal: space.sm,
    paddingVertical: space.md,
    position: 'relative',
    width: '100%',
  },
  /** iPad landscape: the side column is wide enough that squares are taller than needed. */
  destCardWide: {
    aspectRatio: 1.35,
  },
  destBadge: {
    borderRadius: 5,
    height: 10,
    position: 'absolute',
    right: 12,
    top: 12,
    width: 10,
  },
  weekSection: {
    alignSelf: 'stretch',
    gap: space.sm,
  },
  sectionHead: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  personalXpRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xs,
  },
  personalXpChip: {
    borderRadius: radius.control,
    borderCurve: 'continuous',
    borderWidth: 1,
    flex: 1,
    gap: 2,
    minWidth: 88,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
  },
  kidRewardCard: {
    alignItems: 'center',
    borderRadius: radius.card,
    borderCurve: 'continuous',
    borderWidth: 1,
    flexDirection: 'row',
    gap: space.md,
    paddingHorizontal: space.md,
    paddingVertical: space.md,
  },
  kidRewardIcon: {
    alignItems: 'center',
    borderRadius: radius.control,
    borderCurve: 'continuous',
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  healthCol: { alignItems: 'stretch', flex: 1, gap: 6, minWidth: 0 },
  healthLabel: { flexShrink: 1 },
  healthLabelRow: { alignItems: 'center', flexDirection: 'row', gap: 4 },
  healthRow: { alignSelf: 'stretch', flexDirection: 'row', gap: space.sm, width: '100%' },
  healthVal: { textAlign: 'center' },
  progressFill: {
    borderRadius: radius.full,
    height: '100%',
  },
  progressTrack: {
    borderRadius: radius.full,
    height: 6,
    overflow: 'hidden',
    width: '100%',
  },
});
