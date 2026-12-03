/**
 * Expo Go / text-twin fallback: turn a clear spoken or typed clause into ui_actions.
 * Live Luna/Realtime still win when they already returned ui_actions — AIUIC rewrites
 * leftover navigate_coach ("I can open that for you") into the stage.
 */

import { formatLocalDate } from '@/lib/streaks/local-date';
import { capitalizeFirst, cleanActTitle, prepareUtterance, sanitizeActs, sentenceCase } from '@/lib/poppins/understand';
import { handOver, speakerAssignee, splitCorrection } from '@/lib/poppins/speech-reading';
import { isHomeworkUtterance, parseHomeworkUtterance } from '@/lib/poppins/homework-parse';
import { isEventUtterance, parseEventUtterance } from '@/lib/poppins/event-parse';
import { parseTripUtterance, type TripPlace } from '@/lib/poppins/trip-parse';
import { occurrenceDateForDueLabel } from '@/lib/tasks/due-label';
import {
  assigneeBlockedByMemory,
  getActiveHouseMemory,
  preferredStore,
} from '@/lib/poppins/house-memory';
import {
  completeTitleFromUtterance,
  dueLabelFromUtterance,
  extractItemName,
  extractSpokenChoreTitle,
  GROCERY_META_TASK_IDS,
  groceryAddActionsFromUtterance,
  isAssignSurfaceRoute,
  isChoreAssignIntent,
  isCompleteIntent,
  isGroceryAddIntent,
  isGrocerySurfaceRoute,
  isHomeworkIntent,
  isScheduleIntent,
  isShoppingIntent,
  matchLibraryIntent,
  parseReleaseDate,
  repeatFromUtterance,
  resolvePoppinsChoreTitle,
  scheduleTitleFromUtterance,
  timeFromUtterance,
  toChoreDisplayTitle,
  wantsFullEditor,
  looksLikeSpokenSentence,
  type ExistingChoreTitle,
  CHORE_PHRASE_START,
} from '@/lib/poppins/catalog-match';

/** B4 — refuse these as grocery names / task titles. */
export const FILLER_ITEM_NAMES = new Set([
  'something',
  'stuff',
  'thing',
  'things',
  'it',
  'that',
  'some',
  'anything',
]);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const WEEKDAYS = 'monday|tuesday|wednesday|thursday|friday|saturday|sunday';

/**
 * The task itself, from a spoken sentence: openers, the person, and the day removed — each
 * of those is its own slot. Pure. Returns '' when nothing is left.
 *
 *   "and walk the dog for Mia"        → "walk the dog"
 *   "have Mia walk the dog tomorrow"  → "walk the dog"
 *   "Mia should walk the dog"         → "walk the dog"
 *   "also take out the trash for Nero"→ "take out the trash"
 */
export function taskPhraseFromUtterance(text: string, memberNames: string[] = []): string {
  const names = [...memberNames, 'me', 'myself', 'us']
    .map((n) => n.trim())
    .filter(Boolean)
    .map(escapeRegExp);
  const who = names.length ? `(?:${names.join('|')})` : '(?!)';
  let s = ` ${text.trim()} `;

  // Openers: greetings, fillers, conjunctions, polite frames. Repeated, in any order.
  const opener = new RegExp(
    String.raw`^\s*(?:(?:hi|hey|hello)(?:\s+there)?(?:\s+poppins)?|poppins|and|also|so|then|plus|oh|ok(?:ay)?|um+|uh+|please|` +
      String.raw`(?:can|could|would|will)\s+you(?:\s+please)?|i(?:'d|\s+would)\s+like(?:\s+you)?\s+to|` +
      String.raw`i\s+(?:want|need)(?:\s+you)?\s+to|we\s+need\s+to|let'?s)\b[,\s]*`,
    'i'
  );
  for (let i = 0; i < 6; i++) {
    const next = s.replace(opener, ' ');
    if (next === s) break;
    s = next;
  }

  // The person as the subject: "have/get/ask/tell Mia (to) …", "Mia should/needs to …".
  s = s.replace(new RegExp(String.raw`^\s*(?:have|get|ask|tell|let|remind)\s+${who}\s+(?:to\s+)?`, 'i'), ' ');
  s = s.replace(
    new RegExp(
      String.raw`^\s*${who}\s+(?:should|needs\s+to|has\s+to|must|can|could|will|is\s+going\s+to|is\s+gonna)\s+`,
      'i'
    ),
    ' '
  );
  // The person as the target: "… for Mia", "… to Nero" (a member name only — "to the store" stays).
  s = s.replace(new RegExp(String.raw`\s(?:for|to)\s+${who}\b`, 'gi'), ' ');

  // The day and time: slots of their own.
  s = s.replace(
    new RegExp(
      String.raw`\b(?:today|tonight|tomorrow(?:\s+(?:morning|afternoon|evening|night))?|` +
        String.raw`this\s+(?:morning|afternoon|evening|weekend)|every\s*day|daily|` +
        String.raw`(?:on|every|next)\s+(?:${WEEKDAYS})|(?:${WEEKDAYS})|` +
        String.raw`at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?|by\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\b`,
      'gi'
    ),
    ' '
  );

  return s.replace(/[.,!?;:]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function isFillerItemName(name: string | undefined | null): boolean {
  const cleaned = name?.trim().toLowerCase().replace(/[.!?]+$/g, '') ?? '';
  return Boolean(cleaned) && FILLER_ITEM_NAMES.has(cleaned);
}

export type HouseholdIntentOpts = {
  memberNames?: string[];
  selfName?: string;
  existingTasks?: ExistingChoreTitle[];
  /** Saved place names; defaults to the session's (setIntentPlaceNames). */
  placeNames?: string[];
};

let sessionPlaceNames: string[] = [];
let sessionPlaces: TripPlace[] = [];
/** The household's saved place names — events and trips resolve "at school" against them. */
export function setIntentPlaceNames(names: string[]) {
  sessionPlaceNames = names.filter(Boolean);
}
/** The household's saved places (name, address, kind) — trips resolve stops against them. */
export function setIntentPlaces(places: TripPlace[]) {
  sessionPlaces = places.filter((place) => place.name?.trim());
  sessionPlaceNames = sessionPlaces.map((place) => place.name);
}
let sessionEvents: import('@/lib/poppins/task-edit-intent').EditableEvent[] = [];
/** The household's upcoming events — "cancel the dentist" finds the one on the calendar. */
export function setIntentEvents(events: import('@/lib/poppins/task-edit-intent').EditableEvent[]) {
  sessionEvents = events.filter((event) => event.title?.trim());
}
export function intentEvents() {
  return sessionEvents;
}
export function intentPlaceNames(): string[] {
  return sessionPlaceNames;
}
export function intentPlaces(): TripPlace[] {
  return sessionPlaces;
}

/** A run of stops → one create_itinerary act, times laid out, saved places resolved. */
export function tripActionFromUtterance(text: string): Record<string, unknown> | null {
  const trip = parseTripUtterance(text, { places: sessionPlaces });
  if (!trip) return null;
  return {
    type: 'create_itinerary',
    title: trip.title,
    date: trip.date,
    start: trip.start,
    stops: trip.stops,
    sourceUtterance: text,
  };
}

/** A calendar sentence → one create_calendar_event act with every slot the words carried. */
export function eventActionFromUtterance(
  text: string,
  opts?: HouseholdIntentOpts
): Record<string, unknown> {
  const parsed = parseEventUtterance(text, {
    memberNames: opts?.memberNames,
    placeNames: opts?.placeNames ?? sessionPlaceNames,
  });
  return {
    type: 'create_calendar_event',
    title: parsed.title,
    date: parsed.date ?? '',
    time: parsed.time ?? '',
    endTime: parsed.endTime,
    allDay: parsed.allDay || undefined,
    timeGuessed: parsed.timeGuessed || undefined,
    location: parsed.location ?? '',
    assignee: parsed.who,
    withWho: parsed.withWho,
    remind: parsed.remind,
  };
}

export function parseHouseholdIntent(
  utterance: string,
  opts?: HouseholdIntentOpts
): Array<Record<string, unknown>> {
  const text = utterance.trim();
  if (!text) return [];
  const raw = parseHouseholdIntentRaw(text, opts);
  return raw.map((action) => {
    const type = String(action.type ?? '');
    if (type === 'create_task' || type === 'create_task_draft' || type === 'assign_task') {
      return enrichTaskDraft(action, text, opts);
    }
    if (type === 'add_grocery') {
      return enrichGrocery(action, text)[0] ?? action;
    }
    return action;
  });
}

function parseHouseholdIntentRaw(
  utterance: string,
  opts?: HouseholdIntentOpts
): Array<Record<string, unknown>> {
  const text = utterance.trim();
  if (!text) return [];
  const lower = text.toLowerCase();
  const memberNames = opts?.memberNames ?? [];
  const selfName = opts?.selfName;

  if (wantsFullEditor(lower)) {
    if (/\bevent|calendar|appointment|dentist/.test(lower)) {
      return [{ type: 'navigate', route: '/create-event', openEditor: true, reason: 'Opening the editor.' }];
    }
    if (/\bitinerary|trip|route/.test(lower)) {
      return [{ type: 'navigate', route: '/create-itinerary', openEditor: true, reason: 'Opening the editor.' }];
    }
    if (/\bgrocer|shopping|list\b/.test(lower)) {
      return [{ type: 'navigate', route: '/(tabs)/groceries', openEditor: true, reason: 'Opening the list.' }];
    }
    return [{ type: 'navigate', route: '/assign-task', openEditor: true, reason: 'Opening Assign so you can pick it yourself.' }];
  }

  if (/\bhouse rules\b/.test(lower)) {
    return [{ type: 'navigate', route: '/house-rules', reason: 'I can open House Rules for you.' }];
  }
  if (/\brecess\b/.test(lower)) {
    return [{ type: 'navigate', route: '/recess', reason: 'I can open Recess for you.' }];
  }
  if (/\b(billing|premium|subscription)\b/.test(lower)) {
    return [{ type: 'navigate', route: '/premium?source=settings', reason: 'I can open billing for you.' }];
  }
  if (/\b(settings|account)\b/.test(lower)) {
    return [{ type: 'navigate', route: '/settings', reason: 'I can open Settings for you.' }];
  }

  // Ranks peek — read-only leaderboard on the stage (not a write).
  if (
    /\b(who('?s| is) ahead|show (me )?(the )?ranks|leaderboard|rankings|who('?s| is) winning)\b/i.test(
      text
    )
  ) {
    const rows = (opts?.memberNames ?? []).map((name, i) => ({
      id: `rank-${i}`,
      title: name,
      detail: undefined as string | undefined,
    }));
    return [{ type: 'ranks_peek', rows }];
  }

  // WO16 §2.5 — "next stop" / "what's overdue" as local Base capabilities.
  if (/\bnext stop\b/i.test(text) || /\badvance (the )?(trip|itinerary|route)\b/i.test(text)) {
    return [{ type: 'advance_itinerary_stop' }];
  }
  if (
    /\bwhat('?s| is) overdue\b/i.test(text) ||
    /\boverdue (tasks?|chores?)\b/i.test(text) ||
    /\bwhat('?s| is) on my list\b/i.test(text)
  ) {
    const tasks = opts?.existingTasks ?? [];
    const overdue = tasks.filter((t) => {
      const status = String((t as { status?: string }).status ?? '').toLowerCase();
      if (status === 'done' || status === 'completed') return false;
      const due = String((t as { dueDate?: string; due?: string }).dueDate ?? (t as { due?: string }).due ?? '');
      return /overdue|yesterday|past/i.test(due) || status === 'overdue';
    });
    const rows = (overdue.length ? overdue : tasks.filter((t) => {
      const status = String((t as { status?: string }).status ?? '').toLowerCase();
      return status !== 'done' && status !== 'completed';
    }))
      .slice(0, 3)
      .map((t, i) => ({
        id: String((t as { id?: string }).id ?? i),
        title: String((t as { title?: string }).title ?? 'Task'),
        assignee: (t as { assigneeName?: string; assignee?: string }).assigneeName
          ?? (t as { assignee?: string }).assignee,
      }));
    return [
      {
        type: /\boverdue\b/i.test(text) ? 'list_overdue' : 'list_peek',
        rows,
        thinkingLine: /\boverdue\b/i.test(text) ? 'Overdue' : 'On your list',
      },
    ];
  }

  // Save place — HOLD on the Places card.
  const savePlace = text.match(
    /\b(?:save|remember|add)\s+(?:(?:the|this|our)\s+)?(?:place|address|spot)\s+(?:as\s+)?(.+?)(?:\s+at\s+(.+))?$/i
  ) ?? text.match(
    /\b(?:save|remember)\s+(.+?)\s+(?:as\s+)?(?:a\s+)?(?:place|address|spot)(?:\s+at\s+(.+))?$/i
  );
  if (savePlace) {
    const placeName = (savePlace[1] ?? '').trim().replace(/[.!?]+$/, '');
    const placeAddress = (savePlace[2] ?? '').trim().replace(/[.!?]+$/, '');
    if (placeName && !isFillerItemName(placeName)) {
      return [
        {
          type: 'save_place',
          name: placeName,
          address: placeAddress || undefined,
          kind: 'custom',
        },
      ];
    }
  }

  // Grant allowance — confirm-only on stage.
  const allowance = text.match(
    /\b(?:grant|give|pay)\s+([A-Z][a-zA-Z]+)\s+(?:an?\s+)?(?:allowance\s+of\s+)?(?:\$\s*)?(\d+(?:\.\d{1,2})?)\b/i
  ) ?? text.match(
    /\b(?:grant|give)\s+([A-Z][a-zA-Z]+)\s+(?:\$\s*)?(\d+(?:\.\d{1,2})?)\s+(?:allowance|bucks|dollars|xp)\b/i
  );
  if (allowance) {
    const memberName = allowance[1]!.trim();
    const amount = allowance[2]!;
    return [
      {
        type: 'grant_allowance',
        memberName,
        amountLabel: `$${amount}`,
        kind: 'grant',
      },
    ];
  }

  if (isCompleteIntent(text)) {
    const title = completeTitleFromUtterance(text);
    return [{ type: 'complete_task', title: title || 'this task' }];
  }

  if (/\bclear\s+(the\s+)?(grocery\s+|shopping\s+)?list\b/i.test(text)) {
    return [{ type: 'clear_grocery_list' }];
  }

  // Homework has its own reader: the title is what was said, with subject, repeat and photo.
  if (isHomeworkUtterance(text)) {
    return [homeworkDraftFromUtterance(text, memberNames, { type: 'create_task_draft' })];
  }

  // A calendar sentence, before the grocery reader can mistake "piano monday" for an item.
  if (isEventUtterance(text, { memberNames, placeNames: opts?.placeNames ?? sessionPlaceNames })) {
    return [eventActionFromUtterance(text, opts)];
  }

  const groceryFromSpeech = groceryAddActionsFromUtterance(text, {
    excludeNames: memberNames,
  });
  if (groceryFromSpeech?.length) {
    return groceryFromSpeech.flatMap((action) => enrichGrocery(action, text));
  }

  const wantsItineraryStop =
    /\b(store|shop|stop)\b/.test(lower) && /\b(itinerary|trip|route)\b/.test(lower);

  if (isScheduleIntent(text)) {
    // "a store on the itinerary then a dentist appointment" — the event is its own clause.
    const eventText = wantsItineraryStop
      ? text.split(/\bthen\b/i).find((part) => isScheduleIntent(part)) ?? text
      : text;
    const eventAction = eventActionFromUtterance(eventText, opts);
    if (wantsItineraryStop) {
      return [{ type: 'create_itinerary', title: 'Store' }, eventAction];
    }
    return [eventAction];
  }

  if (
    isChoreAssignIntent(text, { excludeNames: memberNames }) ||
    // "can you add clean my car": a chore verb phrase after the request is a task.
    CHORE_PHRASE_START.test(chorePhrase(taskPhraseFromUtterance(text, memberNames)))
  ) {
    return [readChoreSentence(text, opts)];
  }

  return [];
}

/**
 * A chore request read from the words alone: the thing, the person, the day, the repeat.
 * The one place a local task reading happens — the planner's chore branch and the card
 * enrichment both use it, so they can't disagree (the enrichment used to re-read the whole
 * sentence and overwrite a clean name with "Jack the Dishes" or "Task to Me").
 */
export function readChoreSentence(text: string, opts?: HouseholdIntentOpts): Record<string, unknown> {
  const memberNames = opts?.memberNames ?? [];
  const selfName = opts?.selfName;
    // "wash the windows, no actually make it Saturday": the chore comes from what was said
    // first, the person and the day from the correction when it names them.
    const { said, correction } = splitCorrection(text);
    const given = handOver(said, memberNames);
    const match = matchLibraryIntent(said, memberNames, selfName);
    // Resolve the title from the task itself — not the openers, the person, or the day,
    // which are slots of their own ("and walk the dog for Mia" → "walk the dog").
    const plain = chorePhrase(given ? given.what : taskPhraseFromUtterance(said, memberNames));
    // Speech-to-text debris before the chore ("I'll set desk for to wash my car"): when the
    // words don't start with the chore, take the verb + object found inside them.
    const found = !given && !CHORE_PHRASE_START.test(plain) ? extractSpokenChoreTitle(said) : undefined;
    const phrase = found ? found.toLowerCase() : plain;
    const resolved = phrase
      ? resolvePoppinsChoreTitle(phrase, { existingTasks: opts?.existingTasks })
      : { title: '' as string, libraryTaskId: undefined, category: undefined, provisional: false };
    // The name is what the person said ("Clean my car", "Rake the leaves"). The library only
    // names a lone noun ("dishes" → "Wash the dishes") and supplies category and points.
    const phraseWords = phrase.split(/\s+/).filter(Boolean).length;
    // The library's wording only when it's the same chore said more fully ("wash car" →
    // "Wash the car"); otherwise the person's own words.
    const SMALL = /^(?:a|an|the|my|our|your|his|her|their|some|to|of|on|in|for)$/i;
    const big = (t: string) =>
      [...new Set(t.toLowerCase().split(/\s+/).filter((w) => w && !SMALL.test(w)))].sort().join(' ');
    const libSaysSame =
      Boolean(resolved.title && resolved.libraryTaskId) &&
      !resolved.provisional &&
      (resolved.title ?? '').toLowerCase() !== phrase.toLowerCase() &&
      big(resolved.title ?? '') === big(phrase);
    const named =
      libSaysSame
        ? resolved.title!
        : phraseWords >= 2
        ? sentenceCase(phrase, memberNames)
        : resolved.title && !resolved.provisional
          ? resolved.title
          : phrase
            ? sentenceCase(phrase, memberNames)
            : '';
    const rawTitle = cleanActTitle(named, { memberNames, selfName });
    const domainOnly =
      Boolean(match.domainLabel) &&
      !resolved.libraryTaskId &&
      rawTitle.toLowerCase() === String(match.domainLabel).toLowerCase();
    const title =
      !rawTitle || /^(task|chore)$/i.test(rawTitle) || domainOnly || isFillerItemName(rawTitle)
        ? ''
        : rawTitle;
    const due = (correction && dueLabelFromUtterance(correction)) || dueLabelFromUtterance(said);
    const correctedWho = correction ? memberNameIn(correction, memberNames) ?? speakerAssignee(correction, selfName) : undefined;
    const who =
      correctedWho ??
      given?.who ??
      match.assignee ??
      speakerAssignee(said, selfName) ??
      said.match(/\b(?:for|to)\s+([A-Z][a-zA-Z]+)\b/)?.[1];
    const assignee = who && !/^(?:me|myself)$/i.test(who) ? who : match.assignee;
    const useCatalog = Boolean(resolved.libraryTaskId);
    const homework = isHomeworkIntent(text) || resolved.category === 'homework_education';
    return {
        type: 'create_task_draft',
        localRead: true,
        title,
        assignee,
        due,
        category:
          homework
            ? 'homework_education'
            : resolved.category ?? match.domainId ?? (useCatalog ? match.task?.domainId : undefined),
        libraryTaskId: resolved.libraryTaskId,
        taskQuery: useCatalog ? undefined : match.taskQuery,
        repeat: repeatFromUtterance(text),
        provisional: resolved.provisional === true,
      };
  }

const FILLERS = /\b(?:um+|uh+|er+|erm|hmm+|like|basically|you know|kind of|sort of|i guess|actually|just)\b[,]?/gi;
const COMMAND_FRAME =
  /^(?:please\s+)?(?:add|create|make|put|new|assign|schedule|set\s+up|give|start)(?:\s+(?:me|us|it))?(?:\s+(?:a|an|the|new|another|one))*(?:\s+(?:task|chore|to-?do|reminder|job))?(?:\s+(?:called|named|for|to|that\s+says|saying|is))?\s+/i;

/**
 * The chore words alone: fillers out ("uh", "basically"), and the command wrapped around the
 * chore ("add a task called …", "create a new task …", "add …") peeled off, however many
 * times it was said. "add a task to to clean the garage" → "clean the garage".
 */
export function chorePhrase(raw: string): string {
  let s = ` ${raw} `.replace(FILLERS, ' ').replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 5; i++) {
    const next = s.replace(COMMAND_FRAME, '').replace(/^(?:to|for|and|so|then)\s+/i, '').trim();
    if (next === s) break;
    s = next;
  }
  // A frame with nothing after it ("add a task", "add the task to") leaves only glue.
  if (/^(?:(?:add|create|make|put|new|assign|a|an|the|task|chore|to-?do|reminder|to|for|and|with|on|at|of|my|our)\s*)+$/i.test(s)) return '';
  return s.replace(/[.,!?;:]+$/g, '').trim();
}

/** A household member named anywhere in the words, as they're written in the household. */
function memberNameIn(text: string, memberNames: string[]): string | undefined {
  const lower = ` ${text.toLowerCase()} `;
  return memberNames.find((n) => n.trim() && new RegExp(`[^\\p{L}]${n.trim().toLowerCase().replace(/[.*+?^\${}()|[\]\\]/g, '\\$&')}[^\\p{L}]`, 'u').test(lower));
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function groceryRewriteFromDraft(
  action: Record<string, unknown>,
  utterance: string
): Array<Record<string, unknown>> | null {
  if (isGroceryAddIntent(utterance)) {
    const itemName = extractItemName(utterance);
    if (itemName && !/\btask\b/i.test(itemName)) {
      return enrichGrocery({ type: 'add_grocery', name: itemName }, utterance);
    }
  }
  const libraryTaskId = String(action.libraryTaskId ?? '');
  if (libraryTaskId && GROCERY_META_TASK_IDS.has(libraryTaskId)) {
    const itemName = extractItemName(utterance) || (typeof action.title === 'string' ? action.title.trim() : '') || undefined;
    if (!itemName) return null;
    return enrichGrocery({ type: 'add_grocery', name: itemName }, utterance);
  }
  const title = String(action.title ?? '').trim().toLowerCase();
  if (title.includes('add items to the grocery list') || title.includes('add items to grocery list')) {
    const itemName = extractItemName(utterance);
    if (itemName) return enrichGrocery({ type: 'add_grocery', name: itemName }, utterance);
    return null;
  }
  return null;
}

/**
 * A homework draft from the sentence. Speech wins over whatever `base` (a model plan)
 * proposed for title, subject and repeat; the model only fills what speech left empty.
 * Never a library chore: that swapped "math homework" for "Practice math facts" and its
 * weekday repeat.
 */
export function homeworkDraftFromUtterance(
  text: string,
  memberNames: string[],
  base: Record<string, unknown>
): Record<string, unknown> {
  const hw = parseHomeworkUtterance(text, memberNames);
  const baseAssignee = typeof base.assignee === 'string' && base.assignee.trim() ? base.assignee : undefined;
  const baseDue = typeof base.due === 'string' && base.due.trim() ? base.due : undefined;
  const next: Record<string, unknown> = {
    ...base,
    title: hw.title,
    category: 'homework_education',
    homeworkSubject: hw.subject ?? (typeof base.homeworkSubject === 'string' ? base.homeworkSubject : undefined),
    assignee: hw.assignee ?? baseAssignee,
    due: hw.due ?? baseDue,
    repeat: hw.repeat,
    homeworkParsed: true,
    namedByPerson: true,
    sourceUtterance: text,
  };
  if (hw.proof !== undefined) next.proofRequired = hw.proof;
  delete next.libraryTaskId;
  delete next.taskQuery;
  return next;
}

function enrichTaskDraft(
  action: Record<string, unknown>,
  utterance: string,
  opts?: HouseholdIntentOpts
): Record<string, unknown> {
  if (action.homeworkParsed === true) return action;
  // One homework sentence: speech decides the card, whoever planned it (Base or Max).
  const oneAct = !/\s(?:then|and also|also|plus|after that)\s|[.;!?]\s/i.test(utterance);
  if (oneAct && isHomeworkUtterance(utterance)) {
    return homeworkDraftFromUtterance(utterance, opts?.memberNames ?? [], action);
  }
  // Person-assigned errands stay chores — don't rewrite "Drako, buy milk" into a grocery add.
  const namedAssignee =
    typeof action.assignee === 'string' && action.assignee.trim()
      ? action.assignee
      : utterance.match(/\b([A-Z][a-zA-Z]{1,20})\s*,/)?.[1];
  const choreSaid = CHORE_PHRASE_START.test(chorePhrase(taskPhraseFromUtterance(utterance, opts?.memberNames ?? [])));
  const groceryRewrite = namedAssignee || choreSaid ? null : groceryRewriteFromDraft(action, utterance);
  if (groceryRewrite?.length) {
    return groceryRewrite[0]!;
  }

  const next: Record<string, unknown> = { ...action };
  if (next.localRead === true) {
    // Already read from these exact words by readChoreSentence — trust it.
    delete next.localRead;
  } else {
    // A plan from elsewhere (the model, a compound clause): its name is cleaned with the same
    // rules, and whatever it left out comes from reading the words.
    const severalActs = /\s(?:then|and also|also|plus|after that)\s|[.;!?]\s/i.test(utterance);
    const local = severalActs ? null : readChoreSentence(utterance, opts);
    const ctx = { memberNames: opts?.memberNames ?? [], selfName: opts?.selfName };
    const cleaned = cleanActTitle(String(next.title ?? ''), ctx);
    // A room or area alone ("kitchen") is where, not what — the card asks for the chore.
    const area = String(matchLibraryIntent(utterance, ctx.memberNames, ctx.selfName).domainLabel ?? '');
    const proposed = area && cleaned.toLowerCase() === area.toLowerCase() ? '' : cleaned;
    const localTitle = String(local?.title ?? '');
    if (proposed && !looksLikeSpokenSentence(proposed)) {
      next.title = capitalizeFirst(proposed);
      if (!next.libraryTaskId) {
        const resolved = resolvePoppinsChoreTitle(proposed, { existingTasks: opts?.existingTasks });
        if (resolved.libraryTaskId && !resolved.provisional) {
          next.libraryTaskId = resolved.libraryTaskId;
          next.category = next.category ?? resolved.category;
        }
      }
    } else {
      next.title = localTitle;
      if (local?.libraryTaskId && !next.libraryTaskId) next.libraryTaskId = local.libraryTaskId;
      if (local?.taskQuery && !next.taskQuery) next.taskQuery = local.taskQuery;
    }
    for (const key of ['assignee', 'due', 'repeat', 'category'] as const) {
      if (!next[key] && local?.[key]) next[key] = local[key];
    }
    if (!local) {
      const due = dueLabelFromUtterance(utterance);
      if (due && !next.due) next.due = due;
      const spoken = repeatFromUtterance(utterance);
      if (spoken && !next.repeat) next.repeat = spoken;
    }
  }
  if (typeof next.title !== 'string') next.title = '';
  if (isFillerItemName(String(next.title))) {
    next.title = '';
    next.ask = 'What should I add?';
    next.thinkingLine = 'What should I add?';
  }
  const assignee = typeof next.assignee === 'string' ? next.assignee : undefined;
  const title = typeof next.title === 'string' ? next.title : undefined;
  if (assigneeBlockedByMemory(getActiveHouseMemory(), assignee, title)) {
    next.assignee = undefined;
  }
  if (isHomeworkIntent(utterance) || next.category === 'homework_education') {
    next.category = 'homework_education';
  }
  if (!namedAssignee && !choreSaid) {
    const postRewrite = groceryRewriteFromDraft(next, utterance);
    if (postRewrite?.length) return postRewrite[0]!;
  }
  return next;
}

function enrichGrocery(
  action: Record<string, unknown>,
  utterance: string
): Array<Record<string, unknown>> {
  // Narrow near-tie — keep chips / provisional; do not invent a name.
  if (
    action.provisional === true &&
    Array.isArray(action.chips) &&
    action.chips.length === 2 &&
    !String(action.name ?? '').trim()
  ) {
    return [
      {
        ...action,
        type: 'add_grocery',
        name: '',
        sourceUtterance: utterance,
      },
    ];
  }
  const rawName = String(action.name ?? '').trim() || extractItemName(utterance) || undefined;
  if (isFillerItemName(rawName)) {
    return [
      {
        type: 'add_grocery',
        name: '',
        ask: 'What should I add?',
        thinkingLine: 'What should I add?',
        sourceUtterance: utterance,
      },
    ];
  }
  const name = rawName;
  if (!name) {
    return [
      {
        type: 'add_grocery',
        name: '',
        ask: 'What should I add?',
        thinkingLine: 'What should I add?',
        sourceUtterance: utterance,
      },
    ];
  }
  const shopping = isShoppingIntent(utterance, name) || action.lane === 'clothing';
  const releaseDate =
    (action.releaseDate ? String(action.releaseDate) : undefined) || parseReleaseDate(utterance);
  const storeHint = preferredStore(getActiveHouseMemory());
  const grocery: Record<string, unknown> = {
    ...action,
    type: 'add_grocery',
    name,
    category: shopping ? String(action.category ?? 'Clothing') : action.category,
    lane: shopping ? 'clothing' : action.lane ?? 'grocery',
    storeHint: shopping ? action.storeHint : action.storeHint ?? storeHint,
  };
  const out = [grocery];
  if (releaseDate) {
    out.push({
      type: 'create_calendar_event',
      title: `${name} drop`,
      date: releaseDate,
      category: 'Family',
    });
  }
  return out;
}

/**
 * AIUIC rewrite: leftover navigate_coach ("I can open that for you") becomes
 * the Assign / grocery stage unless the person asked to drive the full screen.
 */
export function rewriteAiuicActions(
  actions: Array<Record<string, unknown>>,
  utterance = '',
  opts?: HouseholdIntentOpts
): Array<Record<string, unknown>> {
  // Read the sentence the way the grammar does. French the reader doesn't know is the model's
  // to understand: never re-derive titles from those words (that wrote "Bonjour Poppins
  // est-ce que tu peux…" over the model's "Dentist").
  const prepared = prepareUtterance(utterance);
  const readable = prepared.language === 'fr' && prepared.residue.length ? '' : prepared.text;
  const gate = (list: Array<Record<string, unknown>>) =>
    sanitizeActs(list, {
      utterance: readable,
      memberNames: opts?.memberNames,
      selfName: opts?.selfName,
    });
  return gate(rewriteAiuicActionsRaw(actions, readable, opts));
}

function rewriteAiuicActionsRaw(
  actions: Array<Record<string, unknown>>,
  utterance: string,
  opts?: HouseholdIntentOpts
): Array<Record<string, unknown>> {
  const parsed = utterance ? parseHouseholdIntent(utterance, opts) : [];
  const editor = wantsFullEditor(utterance);

  if (!actions.length) return parsed;

  const out: Array<Record<string, unknown>> = [];

  for (const action of actions) {
    const type = String(action.type ?? '');
    const route = String(action.route ?? asRecord(action.payload).route ?? '');

    if (type === 'navigate' && isAssignSurfaceRoute(route)) {
      if (editor || action.openEditor === true) {
        out.push({
          type: 'navigate',
          route: '/assign-task',
          openEditor: true,
          reason: action.reason ?? 'Opening Assign so you can pick it yourself.',
        });
        continue;
      }
      const fromSpeech = parsed.filter((item) => item.type === 'create_task_draft');
      if (fromSpeech.length) {
        out.push(...fromSpeech.map((item) => enrichTaskDraft(item, utterance, opts)));
        continue;
      }
      out.push(enrichTaskDraft({ type: 'create_task_draft', title: '' }, utterance, opts));
      continue;
    }

    if (type === 'navigate' && isGrocerySurfaceRoute(route)) {
      if (editor || action.openEditor === true) {
        out.push({
          ...action,
          route: route.includes('shopping') ? '/shopping-mode' : '/(tabs)/groceries',
        });
        continue;
      }
      const fromSpeech = parsed.filter(
        (item) => item.type === 'add_grocery' || item.type === 'create_calendar_event'
      );
      if (fromSpeech.length) {
        out.push(...fromSpeech);
        continue;
      }
      const name = extractItemName(utterance);
      if (name) out.push(...enrichGrocery({ type: 'add_grocery', name }, utterance));
      continue;
    }

    if (type === 'create_task' || type === 'create_task_draft' || type === 'assign_task') {
      const groceryRewrite = groceryRewriteFromDraft(action, utterance);
      if (groceryRewrite?.length) {
        out.push(...groceryRewrite);
        continue;
      }
      out.push(enrichTaskDraft(action, utterance, opts));
      continue;
    }

    if (type === 'add_grocery') {
      out.push(...enrichGrocery(action, utterance));
      continue;
    }

    out.push(action);
  }

  if (isCompleteIntent(utterance) && !out.some((item) => item.type === 'complete_task')) {
    const fromSpeech = parsed.filter((item) => item.type === 'complete_task');
    if (fromSpeech.length) return fromSpeech;
  }

  return out.filter((item, index, list) => {
    if (item.type !== 'navigate' || item.openEditor === true) return true;
    const route = String(item.route ?? '');
    const coveredAssign =
      isAssignSurfaceRoute(route) &&
      list.some(
        (row) =>
          row.type === 'create_task_draft' ||
          row.type === 'assign_task' ||
          row.type === 'create_task'
      );
    const coveredGrocery = isGrocerySurfaceRoute(route) && list.some((row) => row.type === 'add_grocery');
    if (coveredAssign || coveredGrocery) return false;
    return true;
  });
}

export function attachIntentActions(
  question: string,
  answer: { ui_actions?: Array<Record<string, unknown>> } & Record<string, unknown>,
  opts?: HouseholdIntentOpts
) {
  const rewritten = rewriteAiuicActions(answer.ui_actions ?? [], question, opts);
  return rewritten.length ? { ...answer, ui_actions: rewritten } : answer;
}
