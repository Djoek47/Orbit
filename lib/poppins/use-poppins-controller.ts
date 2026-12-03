/**
 * Everything the Poppins tab does, without any layout.
 *
 * The screen used to be one 2,000-line component where capture, the live session, the turn
 * pipeline and the layout were tangled together. This hook owns the behaviour; the screen
 * only arranges what it returns. Transport code (quiet capture, the realtime session) is
 * ported unchanged — it worked. What changed:
 *
 *  - Max plans an act only from the FINAL transcript, never from partial deltas.
 *  - Every spoken or typed utterance begins a turn (turn-ownership.ts), and model plans
 *    arrive as `source: 'model'`, so one request can never become two acts.
 *  - Pending confirmations go to the stage's confirm card only — the second, modal sheet
 *    is gone — and a pending act the person's own words already staged is closed with the
 *    model instead of being asked twice.
 *  - Switching Base ↔ Max clears errors and any stale chain from the other tier.
 *
 * Base is Max without the voice. One tap opens a listening session on the iPhone's own
 * recognizer (base-listener.ts): the words appear as they are heard, each finished sentence
 * drives the stage exactly like a Max transcript would, and it keeps listening after an act
 * lands so the next one can follow. Nothing is uploaded and nothing talks back. Tap again —
 * or say "that's all" — and the session and the stage close and reset.
 */
import { isUnfinished } from '@/lib/poppins/speech-reading';
import { useEffect, useMemo, useRef, useState } from 'react';

import { AppState, Keyboard, Linking } from 'react-native';
import { TOKENS_PER_DAY } from '@/constants/poppins-ai-rates';
import { allowanceFraction, currentMonthlyAllowance } from '@/lib/billing/allowance-state';
import {
  isCorrectionUtterance,
  logAssistantError,
  logAssistantReport,
} from '@/lib/activity/activity-log';
import { stageAccent } from '@/constants/iui-stage';
import { POPPINS_PAUSED_COPY } from '@/lib/ai/credits';
import {
  buildActEvent,
  notifyActUndone,
  summarizeActUsage,
} from '@/lib/ai/act-events';
import { getMajordomoProfile, resolveMajordomoProfileId } from '@/lib/ai/majordomo-profiles';
import { filterDuplicateUiActions } from '@/lib/poppins/act-ledger';
import { driveAiuic, hearAndDrive } from '@/lib/poppins/aiuic';
import { resolveBaseUtterance } from '@/lib/poppins/base-utterance';
import { parseCompoundHouseholdIntent } from '@/lib/poppins/clause-segment';
import { preferLocalOnPlanMismatch } from '@/lib/poppins/context-precedence';
import {
  isContinuityFresh,
  loadIuiContinuity,
  openActSnapshot,
  rememberTurn,
  saveIuiContinuity,
  snapshotFromDrive,
  type IuiContinuity,
} from '@/lib/poppins/iui-continuity';
import { copyIuiVoiceError } from '@/lib/poppins/iui-voice-error';
import { drainPreviewFill, turnActCost } from '@/lib/poppins/orb-levels';
import { subscribeTokenGrants } from '@/lib/billing/token-grants';
import {
  DEFAULT_POPPINS_INTERACTION_PREFS,
  prefsForTier,
  savePoppinsInteractionPrefs,
  subscribePoppinsPrefs,
  type PoppinsInteractionPrefs,
} from '@/lib/poppins/poppins-prefs';
import {
  getSessionActMode,
  setSessionActMode,
  setSessionSelfName,
} from '@/lib/poppins/session-act-mode';
import { commitSpeakOpen, hydrateHouseMemory, prepareSpeakOpen } from '@/lib/poppins/speak-open';
import { stageHeaderLabel } from '@/lib/poppins/stage-header';
import { setIntentEvents, setIntentPlaces } from '@/lib/poppins/ui-intent';
import {
  confirmationForLocalWrite,
  findCommittableLocalWriteBeat,
  pendingLineForLocalWrite,
} from '@/lib/poppins/local-act-confirm';
import { subscribeCommitOutcome } from '@/lib/poppins/iui-commit';
import type { IuiBeat } from '@/lib/poppins/ui-scenes';
import { getAdHocTourHooks } from '@/lib/tour/ad-hoc-tour';
import { poppinsUiOrchestrator, usePoppinsUiDrive } from '@/lib/poppins/ui-orchestrator';
import { HOLD_MS_DEFAULT, HOLD_MS_KID } from '@/lib/poppins/ui-scenes';
import { canShowPoppinsTab } from '@/lib/sidekick/permissions';
import { useOrbitColors } from '@/lib/theme/use-orbit-colors';
import { greetingWord } from '@/lib/time/greeting';
import { tourForcesQuietSpeak } from '@/lib/tour/tour-store';
import {
  isPoppinsNativeVoiceAvailable,
  PoppinsVoiceSession,
  waitForPendingVoiceNativeSettle,
  type PoppinsVoiceVisualState,
} from '@/lib/voice/poppins-voice-session';
import {
  createQuietCapture,
  QUIET_FAILURE_MESSAGES,
  type QuietCapture,
} from '@/lib/voice/quiet-capture';
import {
  BaseListener,
  baseListenerInstalled,
  baseListeningAvailable,
  listenLocale,
  vocabularyFor,
  type BaseListenFailure,
} from '@/lib/voice/base-listener';
import { friendlyMicError } from '@/lib/voice/mic-capture';
import { persistVoiceFailure } from '@/lib/voice/quiet-failures';
import { micUiForPrefs, quietCaptureAvailable, speakTransportForPrefs } from '@/lib/voice/speak-transport';
import {
  applyLiveCaptionTurn,
  captionWindow,
  type LiveCaption,
} from '@/lib/voice/transcript-merge';
import type { HouseholdTask } from '@/types/orbit';
import { useOrbit } from '@/store/orbit-store';
import {
  baseTroubleForFailure,
  isEndOfSessionUtterance,
  misheardTrouble,
  reframeUtterance,
  SILENT_START_TROUBLE,
  unknownSentenceTrouble,
  type BaseTrouble,
  type BaseTroubleAction,
  type ReframeFamily,
} from '@/lib/poppins/base-session';
import {
  appleEndedPrefersCloud,
  resolveAppleFailure,
  resolveAppleUtterance,
} from '@/lib/voice/base-listen-hybrid';

export type PoppinsVisualState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'success';
export type CaptureMode = 'hold' | 'tap';
export type TurnInputSource = 'typed' | 'dictated';
export type NothingHeard = null | 'no_audio' | 'too_short' | 'transcribe_failed' | 'empty_transcript';

const VOICE_FAILURE_CAUSES: ReadonlySet<string> = new Set([
  'ai_off',
  'signed_out',
  'whisper_failed',
  'budget_tripped',
]);

/** Max couldn't reach the talking part — Base listening takes over. */
export const MODEL_DOWN_NOTICE =
  "The talking part is offline, so I'll keep it short until it's back. Everything you ask for still happens.";

/** After an act lands in Base, the line that invites the next one. */
export const BASE_AFTER_LINE = "All set. Say what's next — or tap the mic to close.";

/** Server tools whose confirmations the stage's HOLD already answers. */
const HOLD_WRITE_TOOLS = new Set([
  'create_task_draft',
  'assign_task',
  'create_task',
  'add_grocery',
  'complete_task',
  'create_calendar_event',
  'create_itinerary',
  'update_task',
  'claim_reward',
]);

/** The held first half of a sentence and the rest, if the rest came within a few seconds. */
function joinFragment(pending: { text: string; at: number } | null, next: string): string {
  if (!pending || Date.now() - pending.at > 8000) return next.trim();
  return `${pending.text} ${next}`.replace(/\s+/g, ' ').trim();
}

export function usePoppinsController() {
  const { c, isDark } = useOrbitColors();
  const {
    appendPoppinsTurn,
    amendLastPoppinsReply,
    askPoppins,
    household,
    currentMember,
    permissions,
    actEvents,
    poppinsConversation,
    recordPoppinsUsage,
    recordActEvent,
    metrics,
    orbitPalette,
    deleteTask,
    deleteEvent,
    createEvent,
    updateTask,
    removeGroceryItem,
    removeSavedPlace,
    rejectAllowance,
    addMissingGrocery,
  } = useOrbit();

  const majordomo = useMemo(() => {
    const id = resolveMajordomoProfileId({
      householdProfileId: household.majordomoProfileId,
      memberProfileId: currentMember?.majordomoProfileId,
    });
    return getMajordomoProfile(id);
  }, [currentMember?.majordomoProfileId, household.majordomoProfileId]);

  const nativeVoice = isPoppinsNativeVoiceAvailable();
  const [topUpBalance, setTopUpBalance] = useState(0);
  const [interactionPrefs, setInteractionPrefs] = useState<PoppinsInteractionPrefs>(
    DEFAULT_POPPINS_INTERACTION_PREFS
  );
  const quietRef = useRef<QuietCapture | null>(null);
  const quietStoppingRef = useRef(false);
  const [quietListening, setQuietListening] = useState(false);
  const [captureMode, setCaptureMode] = useState<CaptureMode | null>(null);
  const captureModeRef = useRef<CaptureMode | null>(null);
  const longPressArmedRef = useRef(false);
  const tapTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [tapSecondsLeft, setTapSecondsLeft] = useState<number | null>(null);
  const [capSecondsLeft, setCapSecondsLeft] = useState<number | null>(null);
  const [holdTip, setHoldTip] = useState<string | null>(null);
  const [waveLevelDb, setWaveLevelDb] = useState<number | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  /** Absolute user-turn ordinal → how it was entered (session only). */
  const sourceByUserOrdinal = useRef(new Map<number, TurnInputSource>());
  const [sourceEpoch, setSourceEpoch] = useState(0);
  const [nothingHeard, setNothingHeard] = useState<NothingHeard>(null);
  // Base listening session (see file header).
  const baseRef = useRef<BaseListener | null>(null);
  /**
   * After Apple mishears (French / silence / language), Base prefers cloud STT for this
   * session. Cleared when the person closes listening.
   */
  const preferCloudListenRef = useRef(false);
  /** Bound after Quiet capture helpers exist — Apple hybrid escalates through this. */
  const cloudListenRef = useRef<(notice?: string) => void>(() => undefined);
  /** Max fell back to Base listening this session: results say the talking part is offline. */
  const modelDownRef = useRef(false);
  const baseQueueRef = useRef<Promise<void>>(Promise.resolve());
  const [baseOn, setBaseOn] = useState(false);
  /** Words arriving right now, before the sentence ends. */
  const [baseLive, setBaseLive] = useState('');
  /** The last finished sentence — shown above the card it made. */
  const [baseHeard, setBaseHeard] = useState('');
  const baseHeardRef = useRef('');
  /** "All set. Say what's next — or tap the mic to close." */
  const [baseAfter, setBaseAfter] = useState<string | null>(null);
  const [baseTrouble, setBaseTrouble] = useState<BaseTrouble | null>(null);

  const micUi = useMemo(
    () =>
      micUiForPrefs(tourForcesQuietSpeak() ? false : interactionPrefs.speakBack, {
        quiet: baseListenerInstalled() || quietCaptureAvailable(),
        realtime: nativeVoice,
      }),
    [interactionPrefs.speakBack, nativeVoice]
  );

  useEffect(() => {
    setSessionSelfName(currentMember?.name);
  }, [currentMember?.name]);

  // Events and trips resolve "at school" / "work" against the household's saved places.
  useEffect(() => {
    setIntentPlaces(
      (household.savedPlaces ?? []).map((place) => ({
        id: place.id,
        name: place.name,
        address: place.address,
        kind: place.kind,
      }))
    );
  }, [household.savedPlaces]);

  // "Cancel the dentist" finds the event on the calendar.
  useEffect(() => {
    setIntentEvents(
      (household.events ?? []).map((event) => ({
        id: event.id,
        title: event.title,
        date: (event as { date?: string }).date,
        time: (event as { time?: string }).time,
      }))
    );
  }, [household.events]);

  /**
   * The tier the household is actually on — null until prefs first load. The defaults this
   * hook starts with are not a tier choice, so their arrival is never a "switch".
   */
  const tierRef = useRef<boolean | null>(null);
  useEffect(() => {
    return subscribePoppinsPrefs(household.id, (prefs) => {
      if (tierRef.current === null) tierRef.current = prefs.speakBack;
      setInteractionPrefs(prefs);
    });
  }, [household.id]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { loadTokenGrants, topUpBalanceFromGrants } = await import('@/lib/billing/token-grants');
      const grants = await loadTokenGrants(household.id);
      if (!cancelled) setTopUpBalance(topUpBalanceFromGrants(grants));
    })();
    // A pack bought anywhere refills the orb straight away.
    const unsubscribe = subscribeTokenGrants((id, balance) => {
      if (!cancelled && id === household.id) setTopUpBalance(balance);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [household.id, actEvents]);

  const aiSummary = useMemo(
    () =>
      summarizeActUsage(
        actEvents,
        household.members.map((member) => ({ id: member.id, name: member.name })),
        { topUpBalance }
      ),
    [actEvents, household.members, topUpBalance]
  );

  useEffect(() => {
    poppinsUiOrchestrator.setUndoHandler(async (beat, reverse) => {
      if (reverse) {
        const { reverseIuiCommit } = await import('@/lib/poppins/iui-reverse');
        await reverseIuiCommit(reverse, {
          deleteTask,
          deleteEvent,
          createEvent,
          removeGroceryItem,
          updateTask,
          removeSavedPlace,
          rejectAllowance,
          addMissingGrocery,
        });
      }
      await notifyActUndone(beat.id, beat.payload.write, beat.payload.actMode);
    });
    return () => {
      poppinsUiOrchestrator.setUndoHandler(null);
    };
  }, [
    deleteTask,
    deleteEvent,
    createEvent,
    updateTask,
    removeGroceryItem,
    removeSavedPlace,
    rejectAllowance,
    addMissingGrocery,
  ]);

  const [threadOpen, setThreadOpen] = useState(() => micUi.preferKeyboard);
  const [draft, setDraft] = useState('');
  const [asking, setAsking] = useState(false);
  const [listening, setListening] = useState(false);
  const [liveConnected, setLiveConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [voiceSettling, setVoiceSettling] = useState(false);
  const [error, setError] = useState('');
  const [voiceState, setVoiceState] = useState<PoppinsVoiceVisualState>('idle');
  const voiceStateRef = useRef<PoppinsVoiceVisualState>('idle');
  voiceStateRef.current = voiceState;
  const [liveCaption, setLiveCaption] = useState<LiveCaption | null>(null);
  const [toolFlash, setToolFlash] = useState<string | null>(null);
  const voiceRef = useRef<PoppinsVoiceSession | null>(null);
  const householdRef = useRef(household);
  householdRef.current = household;
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [remoteStreamUrl, setRemoteStreamUrl] = useState<string | null>(null);
  const drive = usePoppinsUiDrive();
  const kidSession = currentMember?.role === 'child';
  const memberNames = useMemo(
    () => household.members.map((member) => member.name),
    [household.members]
  );
  const memberNamesRef = useRef(memberNames);
  memberNamesRef.current = memberNames;
  const kidSessionRef = useRef(kidSession);
  kidSessionRef.current = kidSession;
  const voiceFailedRef = useRef(false);
  const lastUtteranceRef = useRef('');
  /** Words still coming in — spoken (Base or Max) or typed — that the live draft card reads. */
  const [livePreview, setLivePreview] = useState('');
  /** Max ended a turn mid-sentence: the first half waits here for the rest. */
  const pendingFragmentRef = useRef<{ text: string; at: number } | null>(null);
  const billedSpeakRef = useRef(false);
  const voiceSessionIdRef = useRef<string | null>(null);
  const voiceTurnIndexRef = useRef(0);
  const continuityRef = useRef<IuiContinuity | null>(null);
  const wasLiveRef = useRef(false);

  useEffect(() => {
    if (micUi.preferKeyboard) setThreadOpen(true);
  }, [micUi.preferKeyboard]);

  useEffect(() => {
    return () => {
      if (tapTimerRef.current) clearInterval(tapTimerRef.current);
    };
  }, []);

  const clearTapTimer = () => {
    if (tapTimerRef.current) {
      clearInterval(tapTimerRef.current);
      tapTimerRef.current = null;
    }
    setTapSecondsLeft(null);
  };

  const rememberInputSource = (source: TurnInputSource) => {
    const ordinal = poppinsConversation.filter((m) => m.role === 'user').length;
    sourceByUserOrdinal.current.set(ordinal, source);
    setSourceEpoch((n) => n + 1);
  };

  const persistContinuity = (patch?: IuiContinuity) => {
    const householdId = household.id;
    if (!householdId) return;
    const next =
      patch ??
      snapshotFromDrive(continuityRef.current, householdId, poppinsUiOrchestrator.getState());
    continuityRef.current = next;
    void saveIuiContinuity(next);
  };

  const holdMsForSession = () => (kidSessionRef.current ? HOLD_MS_KID : HOLD_MS_DEFAULT);

  const restoreOpenAct = (record: IuiContinuity | null, opts?: { resumeHold?: boolean }) => {
    const snap = openActSnapshot(record, holdMsForSession());
    if (!snap) return false;
    poppinsUiOrchestrator.restore(snap, { resumeHold: opts?.resumeHold === true });
    return true;
  };

  const surfaceVoiceError = (raw: unknown) => {
    voiceFailedRef.current = true;
    const copy = copyIuiVoiceError(raw);
    console.warn('[poppins-voice] surface', copy.kind, copy.detail || raw);
    void logAssistantError({
      householdId: householdRef.current.id ?? '',
      memberId: currentMember?.id,
      tier: 'max',
      stage: `voice:${copy.kind}`,
      message: copy.detail || copy.message,
      transcript: lastUtteranceRef.current || undefined,
    });
    // The talking part is down; the acts are not. Keep listening the Base way, say so once.
    const canFallBack =
      copy.kind !== 'mic_denied' && copy.kind !== 'signed_out' && baseListeningAvailable();
    if (canFallBack) {
      modelDownRef.current = true;
      setError('');
      setStatusNotice(MODEL_DOWN_NOTICE);
      setTimeout(() => void startBaseSession(), 0);
    } else {
      setError(copy.message);
    }
    if (copy.kind === 'mic_denied') setThreadOpen(true);
    setConnecting(false);
    setLiveConnected(false);
    setVoiceState('idle');
    setListening(false);
    setRemoteStreamUrl(null);
    try {
      voiceRef.current?.disconnect();
    } catch {
      /* already down */
    }
    voiceRef.current = null;
  };

  const flashToolSuccess = (label: string) => {
    setToolFlash(label);
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    flashTimerRef.current = setTimeout(() => setToolFlash(null), 1600);
  };

  const mapVisual = (state: PoppinsVoiceVisualState): PoppinsVisualState => {
    if (state === 'needs_attention' || state === 'connecting') return 'thinking';
    if (state === 'listening' || state === 'thinking' || state === 'speaking') return state;
    return 'idle';
  };

  const visualState: PoppinsVisualState = toolFlash
    ? 'success'
    : mapVisual(voiceState) !== 'idle'
      ? mapVisual(voiceState)
      : asking
        ? // A sentence is being understood (the server round trip): say so, even while the
          // mic stays open — "Listening" here read as if nothing had been heard.
          'thinking'
        : listening
          ? 'listening'
          : connecting
            ? 'thinking'
            : 'idle';

  const STATE_CONFIG: Record<PoppinsVisualState, { label: string; color: string }> = {
    idle: {
      label: micUi.micEnabled
        ? `${majordomo.displayName} · Tap to speak`
        : `${majordomo.displayName} · Ready`,
      color: majordomo.accent,
    },
    listening: { label: `${majordomo.displayName} · Listening`, color: '#34D399' },
    thinking: { label: `${majordomo.displayName} · Thinking…`, color: '#A78BFA' },
    speaking: { label: `${majordomo.displayName} · Speaking`, color: '#38BDF8' },
    success: { label: `${majordomo.displayName} · Done`, color: '#34D399' },
  };
  const cfg = connecting
    ? { label: `${majordomo.displayName} · Tuning in…`, color: '#A78BFA' }
    : STATE_CONFIG[visualState];
  const isActive = visualState !== 'idle' || liveConnected;

  useEffect(() => {
    return () => {
      voiceRef.current?.disconnect();
      voiceRef.current = null;
      baseRef.current?.abort();
      baseRef.current = null;
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      // Leaving Poppins ends the conversation. A card mid-build is paused (a tap resumes
      // it); anything finished — "All set", the Undo row, a trouble card — closes, so the
      // stage never waits frozen for the next visit.
      settleStageOnExit();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- unmount only
  }, []);

  // Backgrounding the app: iOS takes the mic away, so the conversation is over. Close it the
  // same way a tap would, instead of leaving "Listening" or "All set" on screen.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'background') return;
      if (baseRef.current) {
        const listener = baseRef.current;
        baseRef.current = null;
        listener.abort();
        setBaseOn(false);
        setListening(false);
        setVoiceState('idle');
        setWaveLevelDb(null);
      }
      if (voiceRef.current?.isConnected) {
        void endNativeVoice();
        return; // endNativeVoice resets the stage
      }
      settleStageOnExit();
      setBaseAfter(null);
      setBaseLive('');
      setBaseTrouble(null);
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one subscription
  }, []);

  useEffect(() => {
    void hydrateHouseMemory(household.id);
  }, [household.id]);

  // Every error sentence the person actually sees lands in the activity log with what they
  // had just said — whatever raised it. Specific sites add detail; this is the net.
  useEffect(() => {
    if (!error) return;
    void logAssistantError({
      householdId: householdRef.current.id ?? '',
      memberId: currentMember?.id,
      tier: voiceRef.current?.isConnected ? 'max' : 'base',
      stage: 'shown:error',
      message: error,
      transcript: lastUtteranceRef.current || undefined,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- log each new sentence once
  }, [error]);

  // A row that came back failed ("Bread didn't save") is an error the person saw, too.
  const loggedFailedRef = useRef('');
  useEffect(() => {
    const failed = poppinsUiOrchestrator.failedRows();
    const key = failed ? failed.items.map((item) => item.id).join(',') : '';
    if (!key || key === loggedFailedRef.current) {
      if (!key) loggedFailedRef.current = '';
      return;
    }
    loggedFailedRef.current = key;
    void logAssistantError({
      householdId: householdRef.current.id ?? '',
      memberId: currentMember?.id,
      tier: voiceRef.current?.isConnected ? 'max' : 'base',
      stage: `shown:row_failed:${failed!.beat.scene}`,
      message: `didn't save: ${failed!.items.map((item) => item.label).join(', ')}`,
      transcript: lastUtteranceRef.current || undefined,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reacts to the stage snapshot
  }, [drive]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const prior = await loadIuiContinuity(household.id);
      if (cancelled || !prior) return;
      continuityRef.current = prior;
      if (!poppinsUiOrchestrator.getState().live) {
        restoreOpenAct(prior);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restore once per household
  }, [household.id]);

  useEffect(() => {
    if (wasLiveRef.current && !drive.live) {
      persistContinuity();
    }
    wasLiveRef.current = drive.live;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- persist on the live→idle edge only
  }, [drive.live]);

  useEffect(() => {
    voiceRef.current?.disconnect();
    voiceRef.current = null;
    setLiveConnected(false);
    setRemoteStreamUrl(null);
  }, [majordomo.id]);

  useEffect(() => {
    poppinsUiOrchestrator.setSpeaking(visualState === 'speaking');
  }, [visualState]);

  useEffect(() => {
    if (visualState === 'speaking') {
      billedSpeakRef.current = true;
      return;
    }
    if (
      billedSpeakRef.current &&
      (visualState === 'listening' || visualState === 'idle') &&
      lastUtteranceRef.current.trim()
    ) {
      billedSpeakRef.current = false;
      if (!voiceSessionIdRef.current) {
        voiceSessionIdRef.current = `live-${household.id}-${Date.now()}`;
      }
      const turnIndex = voiceTurnIndexRef.current;
      voiceTurnIndexRef.current = turnIndex + 1;
      void recordPoppinsUsage('voice', {
        question: lastUtteranceRef.current,
        answer: liveCaption?.text ?? '',
        usage: { model: 'gpt-realtime-2.1' },
        mode: 'spoken',
        sessionId: voiceSessionIdRef.current,
        turnIndex,
      });
    }
  }, [household.id, liveCaption?.text, recordPoppinsUsage, visualState]);

  useEffect(() => {
    // The stage's confirm card answers the model's pending confirmation.
    poppinsUiOrchestrator.setPendingHandler((approved, ids) => {
      voiceRef.current?.notifyConfirmationResolved(ids, approved);
      if (approved) flashToolSuccess('Confirmed');
    });
    const unsubTap = poppinsUiOrchestrator.subscribeTap((tap) => {
      setVoiceState((state) => (state === 'speaking' || state === 'thinking' ? 'listening' : state));
      poppinsUiOrchestrator.setSpeaking(false);
      const iui = poppinsUiOrchestrator.getState();
      const step = iui.playlist[iui.index]?.payload.composeStep;
      const needsReply = tap.kind !== 'confirm' && step !== 'ready';
      voiceRef.current?.notifyStageTap(tap, { needsReply });
    });
    return () => {
      poppinsUiOrchestrator.setPendingHandler(null);
      unsubTap();
    };
  }, []);

  /**
   * "No, that's wrong" in any tier — keep what was said before and the correction, with what
   * the stage showed, so the misread can be fixed later. One report per sentence.
   */
  const lastReportedRef = useRef('');
  const prevUserTextRef = useRef('');
  const reportIfCorrection = (text: string, tier: 'base' | 'max') => {
    const previous = prevUserTextRef.current;
    prevUserTextRef.current = text;
    if (!isCorrectionUtterance(text) || lastReportedRef.current === text) return;
    lastReportedRef.current = text;
    void logAssistantReport({
      householdId: householdRef.current.id ?? '',
      memberId: currentMember?.id,
      tier,
      transcript: previous ? `${previous} → ${text}` : text,
      note: stageSummary(),
    });
  };

  /** The person spoke or typed something final: start a turn and paint the local plan. */
  const planLocally = (text: string) => {
    reportIfCorrection(text, voiceRef.current?.isConnected ? 'max' : 'base');
    poppinsUiOrchestrator.beginTurn();
    lastUtteranceRef.current = text;
    continuityRef.current = rememberTurn(continuityRef.current, householdRef.current.id, {
      role: 'user',
      text,
    });
    void saveIuiContinuity(continuityRef.current);
    hearAndDrive(text, memberNamesRef.current, {
      kid: kidSessionRef.current,
      selfName: currentMember?.name,
      existingTasks: householdRef.current.tasks,
      userOriginated: true,
    });
  };

  const isEchoOfAssistant = (text: string) => {
    const turns = continuityRef.current?.turns ?? [];
    const lastAssistant = [...turns].reverse().find((t) => t.role === 'assistant')?.text ?? '';
    const norm = (s: string) =>
      s
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const a = norm(text);
    const b = norm(lastAssistant);
    return Boolean(a && b && (a === b || (a.length > 8 && b.includes(a)) || (b.length > 8 && a.includes(b))));
  };

  const applyTranscript = (
    role: 'user' | 'assistant',
    text: string,
    meta?: { replace?: boolean; final?: boolean }
  ) => {
    const speaker = role === 'user' ? 'you' : 'poppins';
    setLiveCaption((prev) => applyLiveCaptionTurn(prev, speaker, text, meta?.replace));
    if (!text.trim()) return;
    if (role === 'user') {
      // Partial transcripts drive the caption only. Planning on every delta made the stage
      // reshape itself mid-sentence ("assign" → "assign a task" → …). They still update
      // what the person is saying now, so a model plan that lands before the final
      // transcript is compared against this sentence — not the previous one.
      if (!meta?.final) {
        if (!(voiceStateRef.current === 'speaking' && isEchoOfAssistant(text))) {
          lastUtteranceRef.current = text;
          // The card starts filling in while they talk (tentative until they finish).
          setLivePreview(joinFragment(pendingFragmentRef.current, text));
        }
        return;
      }
      // Echo guard by content, so a spoken correction over Poppins still lands.
      if (voiceStateRef.current === 'speaking' && isEchoOfAssistant(text)) return;
      // A turn the server ended on a breath ("add the task to…"): keep it and read it
      // together with what comes next, instead of making a card from half a sentence.
      const joined = joinFragment(pendingFragmentRef.current, text);
      if (isUnfinished(joined)) {
        pendingFragmentRef.current = { text: joined, at: Date.now() };
        setLivePreview(joined);
        return;
      }
      pendingFragmentRef.current = null;
      setLivePreview('');
      planLocally(joined);
      return;
    }
    continuityRef.current = rememberTurn(continuityRef.current, householdRef.current.id, {
      role: 'assistant',
      text,
    });
    void saveIuiContinuity(continuityRef.current);
    poppinsUiOrchestrator.syncSpoken(text, memberNamesRef.current);
  };

  /** A plan from the model. It refines what the person's words staged; it never duplicates. */
  const applyUiActions = (actions: Array<Record<string, unknown>>, replace = false) => {
    if (!actions.length) return;
    const onlyMemberPick = actions.every((a) => {
      const t = String(a.type ?? '');
      return t === 'member_pick' || t === 'list_members';
    });
    const local = parseCompoundHouseholdIntent(lastUtteranceRef.current, {
      memberNames: memberNamesRef.current,
      selfName: currentMember?.name,
      existingTasks: householdRef.current.tasks,
    });
    // Groceries never ask "who".
    if (onlyMemberPick && local.some((a) => String(a.type) === 'add_grocery')) return;
    const preferred = preferLocalOnPlanMismatch(local, actions);
    const deduped = filterDuplicateUiActions(preferred.actions);
    if (!deduped.length) return;
    driveAiuic(deduped, lastUtteranceRef.current, {
      kid: kidSessionRef.current,
      replace,
      existingTasks: householdRef.current.tasks,
      memberNames: memberNamesRef.current,
      selfName: currentMember?.name,
      source: 'model',
    });
    persistContinuity();
  };

  const connectNativeVoice = async () => {
    if (tourForcesQuietSpeak()) return null; // The tour never opens Realtime.
    if (voiceRef.current?.isConnected) return voiceRef.current;
    if (voiceSettling) return null;
    setConnecting(true);
    setError('');
    setLiveCaption(null);
    setSessionActMode('spoken');
    voiceFailedRef.current = false;
    voiceSessionIdRef.current = `live-${household.id}-${Date.now()}`;
    voiceTurnIndexRef.current = 0;
    const prep = await prepareSpeakOpen(household, metrics);
    continuityRef.current = prep.continuity;
    restoreOpenAct(prep.continuity);
    let reportedError = false;
    const session = new PoppinsVoiceSession({
      getHousehold: () => householdRef.current,
      stageShowsAct: () => poppinsUiOrchestrator.getState().live,
      onStateChange: (state) => {
        if (voiceFailedRef.current && state !== 'idle') return;
        setVoiceState(state);
        setLiveConnected(
          state === 'listening' ||
            state === 'speaking' ||
            state === 'thinking' ||
            state === 'needs_attention'
        );
      },
      onTranscript: applyTranscript,
      onPendingConfirmations: (items) => {
        const handled = items.filter((item) =>
          poppinsUiOrchestrator.stageHasActFor(item.tool, item.args ?? {})
        );
        const autoApprove = items.filter(
          (item) => !handled.includes(item) && HOLD_WRITE_TOOLS.has(item.tool)
        );
        const ask = items.filter((item) => !handled.includes(item) && !autoApprove.includes(item));
        if (handled.length) {
          voiceRef.current?.notifyHandledOnStage(
            handled.map((item) => item.id),
            handled.map((item) => item.summary).join('; ')
          );
        }
        if (autoApprove.length) {
          voiceRef.current?.notifyConfirmationResolved(
            autoApprove.map((item) => item.id),
            true
          );
        }
        if (!ask.length) return;
        setVoiceState('needs_attention');
        applyUiActions(
          ask.map((item) => ({
            type: 'confirm',
            confirmSummary: item.summary,
            confirmationIds: [item.id],
          }))
        );
      },
      onUiActions: applyUiActions,
      onSessionEnd: () => {
        setLiveConnected(false);
        setVoiceState('idle');
        setLiveCaption(null);
        if (endingManuallyRef.current) return; // endNativeVoice resets the stage itself
        const iui = poppinsUiOrchestrator.getState();
        // The line dropped mid-act: keep the card, paused, so a tap resumes it. Anything
        // already done (settle, "All set", Undo) closes — it never stays up frozen.
        if (iui.live && (iui.holding || iui.phase === 'hold' || iui.phase === 'unfold')) {
          poppinsUiOrchestrator.pause();
          persistContinuity();
        } else {
          resetStageForClose();
        }
      },
      onSoftIdlePrompt: () => {
        /* Stay listening. */
      },
      onRemoteStream: setRemoteStreamUrl,
      onError: (message) => {
        reportedError = true;
        surfaceVoiceError(message);
      },
    });
    const ok = await session
      .connect(household, metrics, currentMember?.majordomoProfileId, {
        pageContext: 'poppins tab',
        capabilityProfile: 'Daily',
        openerInstructions: prep.opening.instructions,
        listenPrompt: prep.listenPrompt,
        seedTurns: prep.seedTurns,
        memoryHint: prep.memoryHint,
      })
      .catch((err) => {
        reportedError = true;
        surfaceVoiceError(err);
        return false;
      });
    setConnecting(false);
    if (!ok || reportedError || voiceFailedRef.current) {
      setVoiceSettling(true);
      try {
        session.disconnect();
        await waitForPendingVoiceNativeSettle();
      } finally {
        setVoiceSettling(false);
      }
      if (!reportedError) {
        surfaceVoiceError('start_failed: connect returned false with no onError');
      }
      return null;
    }
    void commitSpeakOpen(prep.memory, prep.opening);
    modelDownRef.current = false;
    setStatusNotice(null);
    voiceRef.current = session;
    setLiveConnected(true);
    poppinsUiOrchestrator.unfreeze();
    return session;
  };

  /** Exit without a tap: keep a card that's still being built (paused), close everything else. */
  const settleStageOnExit = () => {
    const iui = poppinsUiOrchestrator.getState();
    if (iui.live && (iui.holding || iui.phase === 'hold' || iui.phase === 'unfold')) {
      poppinsUiOrchestrator.pause();
      persistContinuity();
      return;
    }
    if (iui.live) poppinsUiOrchestrator.clear();
  };

  /**
   * Closing is a reset (owner's rule): the stage, the caption and any half-made act go
   * away, so the next open starts clean — never "blocked" on an old All set.
   * Anything already saved stays saved.
   */
  const resetStageForClose = () => {
    poppinsUiOrchestrator.clear();
    setLiveCaption(null);
    setBaseAfter(null);
    setBaseHeard('');
    baseHeardRef.current = '';
    setBaseLive('');
    setBaseTrouble(null);
    setNothingHeard(null);
    setHoldTip(null);
    persistContinuity(snapshotFromDrive(continuityRef.current, household.id, poppinsUiOrchestrator.getState()));
  };

  const endingManuallyRef = useRef(false);
  const endNativeVoice = async () => {
    endingManuallyRef.current = true;
    setVoiceSettling(true);
    try {
      await voiceRef.current?.end('manual');
    } finally {
      voiceRef.current = null;
      setLiveConnected(false);
      setVoiceState('idle');
      setListening(false);
      setRemoteStreamUrl(null);
      setVoiceSettling(false);
      resetStageForClose();
      endingManuallyRef.current = false;
    }
  };

  // Switching tier is a clean slate: no leftover error, notice, or half-finished chain from
  // the other tier. (A card in its Undo window is kept — the person may still want it.)
  // Only a change after prefs loaded counts; the first load just records the tier.
  useEffect(() => {
    if (tierRef.current === null || tierRef.current === interactionPrefs.speakBack) return;
    tierRef.current = interactionPrefs.speakBack;
    setError('');
    setStatusNotice(null);
    setNothingHeard(null);
    setHoldTip(null);
    setLiveCaption(null);
    const iui = poppinsUiOrchestrator.getState();
    const inUndo = Boolean(iui.undoUntil && Date.now() < iui.undoUntil);
    if (iui.live && !inUndo) poppinsUiOrchestrator.clear();
    if (!interactionPrefs.speakBack && (voiceRef.current?.isConnected || liveConnected)) {
      void endNativeVoice();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- react to the tier flip only
  }, [interactionPrefs.speakBack]);

  const submitUtterance = async (text: string, source: TurnInputSource) => {
    const trimmed = text.trim();
    if (!trimmed || asking) return;
    if (source === 'typed') setDraft('');
    rememberInputSource(source);
    const liveSpeak = Boolean(voiceRef.current?.isConnected);
    setSessionActMode(liveSpeak ? 'spoken' : 'silent');
    setLiveCaption(applyLiveCaptionTurn(null, 'you', trimmed, true));
    lastUtteranceRef.current = trimmed;
    setError('');
    setStatusNotice(null);
    setHoldTip(null);

    // Live duplex: the session echoes typed text back as a final transcript, which plans it.
    if (liveSpeak && voiceRef.current?.isConnected) {
      voiceRef.current.sendUserText(trimmed);
      appendPoppinsTurn(trimmed, '(live voice)');
      return;
    }

    // Base: typing is just another way of saying it.
    if (currentTransport() === 'quiet') {
      baseQueueRef.current = baseQueueRef.current
        .then(() => runBaseTurn(trimmed, source))
        .catch(() => undefined);
      return;
    }

    poppinsUiOrchestrator.beginTurn();
    setAsking(true);
    if (interactionPrefs.showThinking) setVoiceState('thinking');
    const thinkStarted = Date.now();
    try {
      const resolved = await resolveBaseUtterance(trimmed, {
        memberNames: memberNamesRef.current,
        kid: kidSessionRef.current,
        selfName: currentMember?.name,
        existingTasks: household.tasks,
        ask: askPoppins,
      });

      if (resolved.kind === 'coach' && currentMember) {
        void recordActEvent(
          buildActEvent({
            memberId: currentMember.id,
            memberName: currentMember.name,
            actKind: 'coach',
            mode: 'silent',
            outcome: 'committed',
            utteranceChars: trimmed.length,
          })
        );
      }

      if (interactionPrefs.showThinking && resolved.calledModel) {
        const elapsed = Date.now() - thinkStarted;
        if (elapsed < 400) await new Promise((r) => setTimeout(r, 400 - elapsed));
      }

      setVoiceState('speaking');
      setLiveCaption(applyLiveCaptionTurn(null, 'poppins', resolved.answer, true));
      const maxReply =
        (resolved.answer ?? '').trim() ||
        (resolved.localConfirm ?? '').trim() ||
        (resolved.modelAnswer ?? '').trim() ||
        (poppinsUiOrchestrator.getState().live
          ? 'On the card above — tap Add now when it looks right.'
          : `${majordomo.displayName} needs a clearer ask.`);
      appendPoppinsTurn(trimmed, maxReply);
      if (poppinsUiOrchestrator.getState().live) Keyboard.dismiss();

      if (resolved.kind === 'model') {
        if (resolved.actions?.length) flashToolSuccess(resolved.actions[0]!.label);
        if (resolved.ui_actions?.length) {
          applyUiActions(resolved.ui_actions as Record<string, unknown>[], true);
        }
        if (resolved.modelAnswer) {
          poppinsUiOrchestrator.syncSpoken(resolved.modelAnswer, memberNamesRef.current);
        }
      }
    } catch {
      appendPoppinsTurn(
        trimmed,
        `${majordomo.displayName} could not answer right now. Try again in a moment.`
      );
      setError(`${majordomo.displayName} could not answer right now. Try again in a moment.`);
    } finally {
      setAsking(false);
      setTimeout(() => setVoiceState('idle'), 1800);
    }
  };

  const handleSend = async () => {
    await submitUtterance(draft, 'typed');
  };

  // ── Base ──────────────────────────────────────────────────────────────────────────────

  const stageSummary = () => {
    const s = poppinsUiOrchestrator.getState();
    const beat = s.playlist[s.index];
    if (!beat) return 'stage empty';
    const p = beat.payload;
    return `${beat.scene}: ${p.title ?? p.groceryName ?? p.itineraryTitle ?? ''}${p.assignee ? ` → ${p.assignee}` : ''}`;
  };

  /**
   * One sentence, heard or typed, in Base. The words drive the stage through the same
   * grammar as Max; the model is asked only when the grammar found nothing to put on stage,
   * and nothing is ever spoken back.
   */
  // The thread said "Adding Bread…" for this card. When it saves (or doesn't), the line says so —
  // it must never read "Added" over a card that shows "Not saved".
  const pendingThreadBeatRef = useRef<IuiBeat | null>(null);
  const amendLastPoppinsReplyRef = useRef(amendLastPoppinsReply);
  amendLastPoppinsReplyRef.current = amendLastPoppinsReply;
  useEffect(
    () =>
      subscribeCommitOutcome((outcome) => {
        const beat = pendingThreadBeatRef.current;
        if (!beat || beat.id !== outcome.beatId) return;
        pendingThreadBeatRef.current = null;
        const amend = amendLastPoppinsReplyRef.current;
        if (outcome.ok) {
          amend(outcome.note?.trim() || confirmationForLocalWrite(beat));
        } else {
          const what = beat.payload.groceryName || beat.payload.title;
          amend(
            outcome.ask?.trim() ||
              (what ? `Couldn't save “${what}” — tap Try again on the card.` : "Couldn't save that — tap Try again on the card.")
          );
        }
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const runBaseTurn = async (text: string, source: TurnInputSource) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const householdId = householdRef.current.id ?? '';
    setBaseTrouble(null);
    setBaseAfter(null);
    setNothingHeard(null);
    setError('');
    setStatusNotice(null);
    setHoldTip(null);
    if (source === 'dictated') rememberInputSource('dictated');

    const previous = baseHeardRef.current;
    baseHeardRef.current = trimmed;
    setBaseHeard(trimmed);

    // "No, that's wrong" — keep the pair so it can be fixed later. It still steers the card.
    prevUserTextRef.current = previous;
    reportIfCorrection(trimmed, 'base');

    if (isEndOfSessionUtterance(trimmed) && !poppinsUiOrchestrator.getState().live) {
      endBaseSession();
      return;
    }

    setSessionActMode('silent');
    setLiveCaption(applyLiveCaptionTurn(null, 'you', trimmed, true));
    lastUtteranceRef.current = trimmed;
    continuityRef.current = rememberTurn(continuityRef.current, householdId, { role: 'user', text: trimmed });
    void saveIuiContinuity(continuityRef.current);
    poppinsUiOrchestrator.beginTurn();
    setAsking(true);
    try {
      const resolved = await resolveBaseUtterance(trimmed, {
        memberNames: memberNamesRef.current,
        kid: kidSessionRef.current,
        selfName: currentMember?.name,
        existingTasks: householdRef.current.tasks,
        ask: askPoppins,
        askWhenStaged: false,
      });
      const staged = () => poppinsUiOrchestrator.getState().live;
      // Always put a real reply in the thread — empty shells drew as hollow purple ovals.
      const replyForThread = (() => {
        // While the card is still up, say what's about to happen, not that it happened.
        const iui = poppinsUiOrchestrator.getState();
        const pendingBeat = iui.live ? findCommittableLocalWriteBeat(iui.playlist, iui.index) : null;
        if (pendingBeat) {
          pendingThreadBeatRef.current = pendingBeat;
          return pendingLineForLocalWrite(pendingBeat);
        }
        const confirm = (resolved.localConfirm ?? '').trim();
        if (confirm) return confirm;
        const answer = (resolved.answer ?? resolved.modelAnswer ?? '').trim();
        if (answer) return answer;
        if (staged()) return 'On the card above — tap Add now when it looks right.';
        return `I couldn't place that. Try something clear like "add milk to groceries".`;
      })();
      appendPoppinsTurn(trimmed, replyForThread);

      if (resolved.kind === 'coach' && currentMember) {
        void recordActEvent(
          buildActEvent({
            memberId: currentMember.id,
            memberName: currentMember.name,
            actKind: 'coach',
            mode: 'silent',
            outcome: 'committed',
            utteranceChars: trimmed.length,
          })
        );
      }

      if (staged()) {
        // Card is up — free the keyboard so Add now / HOLD aren't buried under it.
        Keyboard.dismiss();
      }
      if (modelDownRef.current && staged()) poppinsUiOrchestrator.flagModelOffline();
      if (resolved.kind === 'model') {
        if (resolved.ui_actions?.length) applyUiActions(resolved.ui_actions as Record<string, unknown>[], true);
        if (!staged()) {
          // A question, not a request: Base writes the answer, it doesn't say it.
          const written = (resolved.modelAnswer ?? '').trim();
          if (written) setLiveCaption(applyLiveCaptionTurn(null, 'poppins', written, true));
          else setBaseTrouble(unknownSentenceTrouble(trimmed));
        }
      } else if (resolved.kind === 'model_error' && !staged()) {
        setBaseTrouble(unknownSentenceTrouble(trimmed));
        void logAssistantError({
          householdId,
          memberId: currentMember?.id,
          tier: 'base',
          stage: 'plan',
          message: 'grammar found no act and the model did not answer',
          transcript: trimmed,
        });
      }
    } catch (err) {
      if (!poppinsUiOrchestrator.getState().live) setBaseTrouble(unknownSentenceTrouble(trimmed));
      void logAssistantError({
        householdId,
        memberId: currentMember?.id,
        tier: 'base',
        stage: 'plan',
        message: err instanceof Error ? err.message : String(err),
        transcript: trimmed,
      });
    } finally {
      setAsking(false);
      // The live draft stays up until the real card (or the answer) is there — no gap.
      setLivePreview('');
    }
  };

  const listenVocabulary = () => {
    const h = householdRef.current;
    return vocabularyFor([
      ...h.members.map((member) => member.name),
      ...(h.savedPlaces ?? []).map((place) => place.name),
      ...h.tasks.slice(0, 40).map((task) => task.title),
      ...(h.groceries ?? []).slice(0, 30).map((item) => item.name),
      'Poppins',
    ]);
  };

  const startBaseSession = async () => {
    if (baseRef.current?.active || voiceSettling) return;
    if (aiSummary.tripped) {
      persistVoiceFailure('budget_tripped');
      setError('');
      setStatusNotice(POPPINS_PAUSED_COPY);
      return;
    }
    // Sticky cloud preference after Apple misheard — listening only, English pinned server-side.
    if (preferCloudListenRef.current && quietCaptureAvailable()) {
      cloudListenRef.current('Listening more carefully…');
      return;
    }
    if (liveConnected || voiceRef.current?.isConnected) await endNativeVoice();
    const { emitTourEvent } = await import('@/lib/tour/tour-events');
    emitTourEvent('poppins_spoke', { phase: 'press' });
    setBaseTrouble(null);
    setNothingHeard(null);
    setError('');
    setStatusNotice(null);
    setBaseAfter(null);
    setBaseLive('');
    setSessionActMode('silent');
    const listener = new BaseListener();
    baseRef.current = listener;
    setBaseOn(true);
    setListening(true);
    setVoiceState('listening');
    const ok = await listener.start(
      {
        onLive: (text) => {
          setBaseLive(text);
          setLivePreview(text);
          if (text) {
            lastUtteranceRef.current = text;
            setBaseAfter(null);
            setBaseTrouble(null);
          }
        },
        onUtterance: (text) => {
          setBaseLive('');
          const decision = resolveAppleUtterance(text, preferCloudListenRef.current);
          if (decision.action === 'cloud') {
            preferCloudListenRef.current = true;
            if (decision.reason === 'non_english') {
              setBaseTrouble(misheardTrouble(text));
            }
            if (baseRef.current === listener) baseRef.current = null;
            listener.abort();
            setBaseOn(false);
            setListening(false);
            setVoiceState('idle');
            setWaveLevelDb(null);
            if (quietCaptureAvailable()) {
              cloudListenRef.current(
                decision.reason === 'non_english'
                  ? 'Listening more carefully in English — speak again…'
                  : 'Listening more carefully…'
              );
            } else if (decision.reason === 'non_english') {
              setBaseTrouble(misheardTrouble(text));
            } else {
              setBaseTrouble(SILENT_START_TROUBLE);
            }
            return;
          }
          const heard = decision.action === 'use_text' ? decision.text : text.trim();
          baseQueueRef.current = baseQueueRef.current
            .then(() => runBaseTurn(heard, 'dictated'))
            .catch(() => undefined);
        },
        onLevel: (level) => setWaveLevelDb(level > 0.02 ? -60 + level * 60 : null),
        onFailure: (reason: BaseListenFailure, detail) => {
          const decision = resolveAppleFailure(reason, quietCaptureAvailable());
          if (decision.action === 'cloud') {
            preferCloudListenRef.current = true;
            if (baseRef.current === listener) baseRef.current = null;
            setBaseOn(false);
            setListening(false);
            setVoiceState('idle');
            setWaveLevelDb(null);
            cloudListenRef.current('Listening more carefully…');
            void logAssistantError({
              householdId: householdRef.current.id ?? '',
              memberId: currentMember?.id,
              tier: 'base',
              stage: `listen:${reason}:cloud`,
              message: detail,
            });
            return;
          }
          setBaseTrouble(baseTroubleForFailure(reason));
          if (reason === 'permission' || reason === 'unavailable' || reason === 'language') {
            setThreadOpen(true);
          }
          void logAssistantError({
            householdId: householdRef.current.id ?? '',
            memberId: currentMember?.id,
            tier: 'base',
            stage: `listen:${reason}`,
            message: detail,
          });
        },
        onEnded: (why) => {
          if (baseRef.current === listener) baseRef.current = null;
          setBaseOn(false);
          setListening(false);
          setBaseLive('');
          setWaveLevelDb(null);
          setVoiceState('idle');
          if (why === 'silent_start' && appleEndedPrefersCloud(why) && quietCaptureAvailable()) {
            preferCloudListenRef.current = true;
            cloudListenRef.current("I didn't catch that — speak again, listening more carefully…");
          } else if (why === 'silent_start') {
            setBaseTrouble(SILENT_START_TROUBLE);
          }
          if (why === 'idle') setBaseAfter(null);
          void import('@/lib/tour/tour-events').then(({ emitTourEvent: emit }) =>
            emit('poppins_spoke', { phase: 'done' })
          );
        },
      },
      {
        locale: listenLocale(),
        vocabulary: listenVocabulary(),
        // A card on stage, or a walkthrough in progress ("do it for me" must be heard).
        keepOpen: () =>
          poppinsUiOrchestrator.getState().live || Boolean(getAdHocTourHooks()?.isAdHocActive()),
        idleCloseMs: 30_000,
        silentStartMs: 12_000,
      }
    );
    if (!ok) {
      if (baseRef.current === listener) baseRef.current = null;
      setBaseOn(false);
      setListening(false);
      setVoiceState('idle');
      // Module present but recogniser refused — cloud when we can.
      if (preferCloudListenRef.current === false && quietCaptureAvailable() && baseListeningAvailable() === false) {
        preferCloudListenRef.current = true;
        cloudListenRef.current('Listening more carefully…');
      }
    }
  };

  /** Tap to close: stop listening and reset the stage. Half a sentence is dropped. */
  const endBaseSession = () => {
    preferCloudListenRef.current = false;
    const listener = baseRef.current;
    baseRef.current = null;
    listener?.abort();
    setBaseOn(false);
    setListening(false);
    setVoiceState('idle');
    setWaveLevelDb(null);
    resetStageForClose();
  };

  const toggleBaseSession = async () => {
    if (baseRef.current?.active || baseOn) {
      endBaseSession();
      return;
    }
    await startBaseSession();
  };

  /** A sentence the grammar missed, re-read as the kind of thing the person picked. */
  const reframeBaseSentence = (family: ReframeFamily) => {
    const heard = baseTrouble?.heard ?? baseHeardRef.current;
    if (!heard) return;
    setBaseTrouble(null);
    baseQueueRef.current = baseQueueRef.current
      .then(() => runBaseTurn(reframeUtterance(heard, family), 'typed'))
      .catch(() => undefined);
  };

  const onBaseTroubleAction = (action: BaseTroubleAction) => {
    if (action === 'settings') {
      void Linking.openSettings();
      return;
    }
    if (action === 'type') {
      setBaseTrouble(null);
      setThreadOpen(true);
      return;
    }
    setBaseTrouble(null);
    // "Again" after a listen miss → cloud English STT when available (Apple-first hybrid).
    if (quietCaptureAvailable()) {
      preferCloudListenRef.current = true;
      cloudListenRef.current('Listening more carefully…');
      return;
    }
    void startBaseSession();
  };

  // When the act a sentence made has landed and the stage clears, invite the next one.
  const baseWasLiveRef = useRef(false);
  useEffect(() => {
    if (baseOn && baseWasLiveRef.current && !drive.live) setBaseAfter(BASE_AFTER_LINE);
    baseWasLiveRef.current = drive.live;
  }, [drive.live, baseOn]);

  const resetCaptureUi = () => {
    clearTapTimer();
    setCapSecondsLeft(null);
    setCaptureMode(null);
    captureModeRef.current = null;
    setQuietListening(false);
    setListening(false);
  };

  const startQuietCapture = async (mode: CaptureMode) => {
    if (quietRef.current?.active || quietStoppingRef.current || asking || connecting || voiceSettling) {
      return;
    }
    if (aiSummary.tripped) {
      persistVoiceFailure('budget_tripped');
      setError('');
      setStatusNotice(POPPINS_PAUSED_COPY);
      return;
    }
    setSessionActMode('silent');
    setError('');
    setStatusNotice(null);
    setHoldTip(null);
    setNothingHeard(null);
    setCapSecondsLeft(null);
    setWaveLevelDb(null);
    const capture = createQuietCapture();
    quietRef.current = capture;
    captureModeRef.current = mode;
    setCaptureMode(mode);
    setQuietListening(true);
    setListening(true);
    setVoiceState('listening');
    setLiveCaption(applyLiveCaptionTurn(null, 'you', 'Listening…', true));
    try {
      await capture.start({
        onAutoStop: () => {
          void stopQuietCapture();
        },
        onCapCountdown: (secondsLeft) => setCapSecondsLeft(secondsLeft),
        onLevel: (db) => setWaveLevelDb(db),
        onPartial: (partial) => setLiveCaption(applyLiveCaptionTurn(null, 'you', partial, true)),
        onStatus: (status) => {
          if (status === 'got_it') setLiveCaption(applyLiveCaptionTurn(null, 'you', 'Got it', true));
          if (status === 'transcribing') {
            setVoiceState('thinking');
            setWaveLevelDb(null);
          }
        },
      });
    } catch (err) {
      resetCaptureUi();
      quietRef.current = null;
      setWaveLevelDb(null);
      setVoiceState('idle');
      setError(friendlyMicError(err));
    }
  };

  cloudListenRef.current = (notice?: string) => {
    if (quietRef.current?.active || quietStoppingRef.current || asking || connecting || voiceSettling) {
      return;
    }
    setStatusNotice(notice ?? 'Listening more carefully…');
    void startQuietCapture('tap');
  };

  const stopQuietCapture = async () => {
    const capture = quietRef.current;
    if (!capture || quietStoppingRef.current) return;
    quietStoppingRef.current = true;
    // Null before the await so an overlapping stop / press-out / cap cannot double-submit.
    quietRef.current = null;
    clearTapTimer();
    setQuietListening(false);
    setListening(false);
    setWaveLevelDb(null);
    try {
      const result = await capture.stop(householdRef.current, metrics);
      setCaptureMode(null);
      captureModeRef.current = null;
      setCapSecondsLeft(null);
      if ('failed' in result) {
        setVoiceState('idle');
        const failed = result.failed;
        const line = QUIET_FAILURE_MESSAGES[failed] ?? "Didn't catch that. Hold while you speak.";
        if (failed === 'too_short') {
          setHoldTip('Hold while you speak');
          setLiveCaption(applyLiveCaptionTurn(null, 'poppins', line, true));
          setNothingHeard(null);
          return;
        }
        if (VOICE_FAILURE_CAUSES.has(failed)) {
          setNothingHeard(null);
          if (failed === 'budget_tripped') {
            setError('');
            setStatusNotice(line);
          } else {
            setStatusNotice(null);
            setError(line);
          }
          setLiveCaption(applyLiveCaptionTurn(null, 'poppins', line, true));
          return;
        }
        setNothingHeard(
          failed === 'no_audio' || failed === 'transcribe_failed' || failed === 'empty_transcript'
            ? failed
            : 'empty_transcript'
        );
        setLiveCaption(applyLiveCaptionTurn(null, 'poppins', line, true));
        return;
      }
      setNothingHeard(null);
      setHoldTip(null);
      setStatusNotice(null);
      setLiveCaption(applyLiveCaptionTurn(null, 'you', result.transcript, true));
      await submitUtterance(result.transcript, 'dictated');
    } catch {
      resetCaptureUi();
      setVoiceState('idle');
      setError('Could not hear that. Try again.');
    } finally {
      quietStoppingRef.current = false;
    }
  };

  const connectOrToggleRealtime = async () => {
    if (voiceSettling) return;
    const { emitTourEvent } = await import('@/lib/tour/tour-events');
    emitTourEvent('poppins_spoke', { phase: 'press' });
    if (liveConnected || voiceRef.current?.isConnected) {
      await endNativeVoice();
      emitTourEvent('poppins_spoke', { phase: 'done' });
      return;
    }
    if (asking || connecting) return;
    if (aiSummary.tripped) {
      persistVoiceFailure('budget_tripped');
      setError('');
      setStatusNotice(POPPINS_PAUSED_COPY);
      return;
    }
    setSessionActMode('spoken');
    await connectNativeVoice();
  };

  const beginQuietMic = async (mode: CaptureMode) => {
    const { emitTourEvent } = await import('@/lib/tour/tour-events');
    emitTourEvent('poppins_spoke', { phase: 'press' });
    if (quietRef.current?.active || quietListening) {
      await stopQuietCapture();
      emitTourEvent('poppins_spoke', { phase: 'done' });
      return;
    }
    if (liveConnected || voiceRef.current?.isConnected) await endNativeVoice();
    await startQuietCapture(mode);
  };

  const currentTransport = () =>
    speakTransportForPrefs(tourForcesQuietSpeak() ? false : interactionPrefs.speakBack);

  const onMicLongPress = () => {
    if (voiceSettling || !micUi.micEnabled) return;
    longPressArmedRef.current = true;
    if (currentTransport() === 'quiet') {
      // Base listens on a tap; a long press is the same gesture, not a timer.
      if (baseListenerInstalled()) {
        void toggleBaseSession();
        return;
      }
      void beginQuietMic('hold');
      return;
    }
    void connectOrToggleRealtime();
  };

  const onMicPressOut = () => {
    if (captureModeRef.current === 'hold' && (quietRef.current?.active || quietListening)) {
      void stopQuietCapture();
    }
    // After a long press RN never fires onPress — clear so the next tap works.
    if (longPressArmedRef.current) {
      requestAnimationFrame(() => {
        longPressArmedRef.current = false;
      });
    }
  };

  const switchToBaseFromMic = () => {
    if (!permissions.canManageHousehold) return;
    void savePoppinsInteractionPrefs(household.id, prefsForTier('base', interactionPrefs));
  };

  const onMicPress = () => {
    if (voiceSettling) return;
    if (longPressArmedRef.current) {
      longPressArmedRef.current = false;
      return;
    }
    if (!micUi.micEnabled) {
      if (micUi.offerSwitchToBase && permissions.canManageHousehold) switchToBaseFromMic();
      return;
    }
    if (currentTransport() === 'quiet') {
      if (baseListenerInstalled()) {
        void toggleBaseSession();
        return;
      }
      // Older build without the recognizer: tap to start recording, tap to stop.
      if (quietRef.current?.active || quietListening) {
        void stopQuietCapture();
        return;
      }
      void beginQuietMic('tap');
      return;
    }
    void connectOrToggleRealtime();
  };

  const selectPoppinsTier = (tier: 'base' | 'max') => {
    if (!permissions.canManageHousehold) return;
    void savePoppinsInteractionPrefs(household.id, prefsForTier(tier, interactionPrefs));
  };

  const retryAfterNothingHeard = () => {
    setNothingHeard(null);
    if (quietCaptureAvailable()) {
      preferCloudListenRef.current = true;
      cloudListenRef.current('Listening more carefully…');
      return;
    }
    if (baseListenerInstalled()) {
      void startBaseSession();
      return;
    }
    void startQuietCapture('tap');
  };

  /** After a HOLD creates a task: keep the live session's picture of the house current. */
  const onVoiceTaskCreated = (task: HouseholdTask) => {
    const current = householdRef.current;
    const next = {
      ...current,
      tasks: current.tasks.some((item) => item.id === task.id) ? current.tasks : [task, ...current.tasks],
    };
    householdRef.current = next;
    voiceRef.current?.syncHousehold(next);
    voiceRef.current?.notifyTaskCommitted({
      title: task.title,
      assignee: task.assignee,
      due: task.due,
    });
  };

  // ── What the view shows ─────────────────────────────────────────────────────────────
  const isBaseTier = currentTransport() === 'quiet';
  const idleHint = micUi.micEnabled
    ? isBaseTier
      ? `${greetingWord()}. Tap the mic and say what you need — Poppins writes it down and sets it up.`
      : `${greetingWord()}. Tap the mic to talk with ${majordomo.displayName}.`
    : micUi.preferKeyboard
      ? `${greetingWord()}. Type below.`
      : `${greetingWord()}. ${micUi.hint ?? 'Type below.'}`;
  const continueHint =
    continuityRef.current &&
    isContinuityFresh(continuityRef.current) &&
    continuityRef.current.householdId === household.id
      ? 'Tap to continue.'
      : null;

  const isClarifyingQuestion =
    liveCaption?.speaker === 'poppins' &&
    (/\?/.test(liveCaption.text) || /^(who|when|what|which|where)\b/i.test(liveCaption.text.trim()));
  const showWrittenCaption =
    Boolean(toolFlash) ||
    interactionPrefs.writtenReplies ||
    isClarifyingQuestion ||
    liveCaption?.speaker === 'you' ||
    quietListening ||
    baseOn ||
    isBaseTier;
  const understanding = asking && Boolean(lastUtteranceRef.current) && !drive.live && !(baseOn && baseLive);
  const liveSpeaker: 'you' | 'poppins' | 'done' | 'thinking' | null = toolFlash
    ? 'done'
    : understanding
      ? 'thinking'
      : showWrittenCaption && liveCaption
      ? liveCaption.speaker
      : interactionPrefs.showThinking && (visualState === 'thinking' || connecting)
        ? 'thinking'
        : null;
  const liveLabel = connecting
    ? `${majordomo.displayName} · Tuning in…`
    : liveSpeaker === 'you'
      ? 'YOU'
      : liveSpeaker === 'done'
        ? 'DONE'
        : liveSpeaker === 'thinking'
          ? 'THINKING'
          : majordomo.displayName.toUpperCase();
  const liveText = toolFlash
    ? toolFlash
    : baseOn && baseLive
      ? baseLive
      : understanding
        ? `Understanding “${captionWindow(lastUtteranceRef.current)}”`
      : connecting
      ? 'Tuning in to the house…'
      : liveCaption?.text
        ? captionWindow(liveCaption.text)
        : liveSpeaker === 'thinking'
          ? 'Working on your household…'
          : '';
  const liveAccent = liveSpeaker === 'you' || liveSpeaker === 'done' ? '#34D399' : cfg.color;
  const showCaptionDots =
    liveSpeaker !== 'done' &&
    !toolFlash &&
    (visualState === 'thinking' || connecting || (visualState === 'listening' && !liveText));
  const captionTextColor = isDark ? 'rgba(255,255,255,0.9)' : c.text;

  const primaryConnected = liveConnected || quietListening || baseOn;
  // What this household can still spend: whichever of the month's allowance and the day's cap
  // is lower, plus any bought packs. The chip used to be TOKENS_PER_DAY minus this person's
  // month-to-date — a daily cap measured against a monthly total, blind to bought tokens, so
  // buying 2,000 still read "300 LEFT".
  const tokensLeft = aiSummary.tokensRemaining;
  const dailyLeft = tokensLeft;
  const dailyFill = TOKENS_PER_DAY > 0 ? Math.min(1, tokensLeft / TOKENS_PER_DAY) : 0;
  // On a trial the allowance is zero; the glow then reflects bought actions rather than
  // dividing by zero and rendering nothing.
  const monthGlow = permissions.canManageHousehold
    ? currentMonthlyAllowance() > 0
      ? 1 - allowanceFraction(aiSummary.tokensUsedThisPeriod)
      : aiSummary.topUpBalance > 0
        ? 1
        : 0
    : dailyFill;

  // One orb, never unmounted. Live or typing: 72. Idle: 196. It carries the tick through
  // the whole Undo window.
  const liveScene = drive.playlist[drive.index]?.scene;
  const undoWindowOpen = Boolean(drive.undoUntil && Date.now() < drive.undoUntil);
  const orbIsSettle =
    undoWindowOpen ||
    (drive.live && (drive.phase === 'settle' || liveScene === 'result_mark' || liveScene === 'task_done'));
  const orbSize = drive.live || threadOpen ? 72 : 196;
  const orbVisual: PoppinsVisualState = orbIsSettle ? 'success' : visualState;
  const showDrainPreview =
    drive.live && !orbIsSettle && (drive.holding || drive.phase === 'hold' || drive.phase === 'unfold');
  const drainPreview = showDrainPreview
    ? drainPreviewFill(dailyFill, turnActCost(getSessionActMode()), TOKENS_PER_DAY)
    : null;

  const stageBeat = drive.playlist[drive.index];
  const stageTint = stageBeat ? stageAccent(stageBeat.scene, stageBeat.payload.write) : null;
  const ambient = drive.live && stageTint
    ? `${stageTint}12`
    : visualState === 'listening'
      ? 'rgba(52,211,153,0.12)'
      : visualState === 'speaking'
        ? 'rgba(56,189,248,0.14)'
        : visualState === 'thinking'
          ? 'rgba(167,139,250,0.12)'
          : visualState === 'success'
            ? 'rgba(52,211,153,0.16)'
            : isDark
              ? 'rgba(56,189,248,0.06)'
              : `${orbitPalette.primary}18`;

  const headerLabel = stageHeaderLabel(drive, majordomo.displayName);
  const headerDot = drive.live && stageTint ? stageTint : cfg.color;

  const micLabel = micUi.micEnabled
    ? baseOn
      ? 'Listening · tap to close'
      : primaryConnected
        ? captureMode === 'tap'
          ? 'Stop'
          : 'Done'
        : isBaseTier
          ? 'Speak · Poppins writes it down'
          : 'Speak'
    : cfg.label;

  /** The sentence above the card: what Poppins heard (Base shows words as they arrive). */
  const heard: { text: string; live: boolean } | null =
    baseOn && baseLive
      ? { text: baseLive, live: true }
      : baseHeard
        ? { text: baseHeard, live: false }
        : liveCaption?.speaker === 'you' && liveCaption.text.trim()
          ? { text: liveCaption.text.trim(), live: false }
          : null;

  const poppinsAllowed = canShowPoppinsTab({
    role: currentMember?.role,
    sidekickPoppinsAi: household.sidekickPoppinsAi,
  });

  return {
    // identity & permissions
    poppinsAllowed,
    majordomo,
    canManageHousehold: permissions.canManageHousehold,
    // stage
    drive,
    onVoiceTaskCreated,
    headerLabel,
    headerDot,
    ambient,
    // orb
    orb: {
      size: orbSize,
      state: orbVisual,
      speaking: visualState === 'speaking',
      dailyFill,
      monthGlow,
      accent: majordomo.accent,
      drainPreview,
      label: `${majordomo.displayName}, ${cfg.label}`,
    },
    dailyLeft,
    /** Everything this household can still spend: the month's allowance plus bought packs. */
    tokensRemaining: aiSummary.tokensRemaining,
    outOfActions: aiSummary.tripped,
    topUpBalance: aiSummary.topUpBalance,
    meterLabel:
      drive.live && (liveScene === 'coach_steps' || liveScene === 'navigate_coach')
        ? 'NO TOKENS USED'
        : `${dailyLeft} LEFT`,
    // caption
    caption: {
      speaker: liveSpeaker,
      label: liveLabel,
      text: liveText,
      accent: liveAccent,
      textColor: captionTextColor,
      showDots: showCaptionDots,
    },
    idleHint,
    continueHint,
    waveLevelDb,
    visualState,
    stateColor: cfg.color,
    isActive,
    // notices
    error,
    statusNotice,
    holdTip,
    nothingHeard,
    retryAfterNothingHeard,
    // Base
    isBaseTier,
    baseOn,
    baseAfter,
    baseTrouble,
    heard,
    onBaseTroubleAction,
    reframeBaseSentence,
    // mic & dock
    micUi,
    micLabel,
    primaryConnected,
    connecting,
    voiceSettling,
    captureMode,
    tapSecondsLeft,
    capSecondsLeft,
    onMicPress,
    onMicLongPress,
    onMicPressOut,
    switchToBaseFromMic,
    interactionPrefs,
    selectPoppinsTier,
    // thread
    threadOpen,
    setThreadOpen,
    draft,
    setDraft,
    // what the live draft card reads while words are still coming (spoken, not typed)
    livePreview,
    handleSend,
    liveConnected,
    conversation: poppinsConversation,
    sourceByUserOrdinal: sourceByUserOrdinal.current,
    sourceEpoch,
    // audio sink
    remoteStreamUrl,
  };
}

export type PoppinsController = ReturnType<typeof usePoppinsController>;
