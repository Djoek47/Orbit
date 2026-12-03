/**
 * The card while the person is still talking (or typing).
 *
 * Every partial transcript — and every keystroke in the Poppins box — is read with the same
 * reader the final card uses (parseCompoundHouseholdIntent), so what fills in live is what
 * will be saved. Nothing here is ever saved: the live card only shows what's understood so
 * far, and the real card takes its place, field for field, once the sentence is finished.
 *
 *   "add a task for"                  → task · who: … · when: …           (still listening)
 *   "add a task for Jack to rake"     → task · "Rake" · Jack              (still listening)
 *   "add a task for Jack to rake the leaves tomorrow"
 *                                     → task · "Rake the leaves" · Jack · Tomorrow
 *
 * Words trailing off on glue ("…to", "…the") are read without them, so the card never
 * shows "to" as part of a name while the person is mid-word. Deleting typed words takes
 * them back off the card.
 */
import { parseCompoundHouseholdIntent } from '@/lib/poppins/clause-segment';
import type { HouseholdIntentOpts } from '@/lib/poppins/ui-intent';
import { isUnfinished } from '@/lib/poppins/speech-reading';

export type LiveDraftKind = 'task' | 'grocery' | 'event' | 'other';

export type LiveDraft = {
  kind: LiveDraftKind;
  /** '' while the thing itself hasn't been said yet. */
  title: string;
  who?: string;
  when?: string;
  /** The person is mid-sentence: show it as tentative. */
  listening: boolean;
  /** More than one thing in the sentence ("dishes then the trash"). */
  more: number;
};

const TRAILING_GLUE =
  /(?:\s+(?:and|then|for|to|at|on|with|the|a|an|my|our|of|in|from|by|or|um+|uh+|like|so|called|named|is|be|add|assign|put|remind|give))+\s*$/i;

/** A request word somewhere: only then is it worth showing a card at all. */
const REQUEST_WORDS =
  /\b(?:add|create|make|assign|put|remind|give|schedule|buy|need|needs|have|get|task|chore|todo|to-do|list|groceries|calendar|appointment)\b/i;

export function readLiveDraft(text: string, opts: HouseholdIntentOpts): LiveDraft | null {
  const raw = text.replace(/\s+/g, ' ').trim();
  if (raw.length < 3) return null;
  const listening = isUnfinished(raw);
  const readable = raw.replace(TRAILING_GLUE, '').trim();
  if (!readable) return null;

  let acts: Array<Record<string, unknown>> = [];
  try {
    acts = parseCompoundHouseholdIntent(readable, opts);
  } catch {
    acts = [];
  }
  const first = acts.find((a) => KIND_OF[String(a.type)]);
  if (!first) {
    // "add a task", "remind" — a request has started; show the empty card so the person sees
    // it's being heard, but only if they're clearly asking for something.
    if (REQUEST_WORDS.test(raw) && /\b(?:task|chore|to-?do|remind|assign)\b/i.test(raw)) {
      return { kind: 'task', title: '', listening: true, more: 0 };
    }
    return null;
  }
  const kind = KIND_OF[String(first.type)]!;
  const title = String(first.title ?? first.name ?? '').trim();
  const who = typeof first.assignee === 'string' && first.assignee.trim() ? first.assignee : undefined;
  const when =
    typeof first.due === 'string' && first.due.trim()
      ? first.due
      : typeof first.dateLabel === 'string'
        ? first.dateLabel
        : undefined;
  return {
    kind,
    title,
    who,
    when,
    listening,
    more: Math.max(0, acts.filter((a) => KIND_OF[String(a.type)]).length - 1),
  };
}

const KIND_OF: Record<string, LiveDraftKind> = {
  create_task: 'task',
  create_task_draft: 'task',
  assign_task: 'task',
  add_grocery: 'grocery',
  create_calendar_event: 'event',
  create_event_draft: 'event',
};
