/**
 * How Poppins reads a spoken (or typed) request, in one place.
 *
 * People don't talk in commands. They ramble, correct themselves, trail off, and say the
 * person and the day in any order: "so um I need you to add a task for Jack to uh take out
 * the trash tomorrow — no, Friday". Every reader (Base's local planner, Max's tool plans,
 * the live preview while someone is still talking) goes through these few rules so they all
 * agree on what was meant.
 *
 *   splitCorrection   "wash the windows no actually make it Saturday"
 *                     → said: "wash the windows", correction: "make it Saturday"
 *   speakerAssignee   "… to me" / "for myself" → the person speaking
 *   handOver          "give Jack the dishes" → { who: Jack, what: "the dishes" }
 *   isUnfinished      "add the task to" → still talking; never a card from it
 *
 * Pure: no React, no network.
 */
import { looksUnfinished } from '@/lib/voice/utterance-endpointer';

const CORRECTION =
  /(?:^|[\s,;.!-]+)(?:no+\s*,?\s*(?:actually|wait|sorry)|actually\s*,?\s*no|i\s+mean|sorry\s*,?|wait\s*,?\s*no|scratch\s+that|make\s+(?:it|that)|change\s+(?:it|that)\s+to|instead\s+(?:of|make)|not\s+(?:today|tomorrow|tonight)\s*,?)(?=[\s,]|$)/i;

export type CorrectedSentence = {
  /** What was said before the person corrected themselves (the thing itself). */
  said: string;
  /** The correction ("make it Saturday", "I mean Mia"), '' when there was none. */
  correction: string;
};

/**
 * "add wash the windows, no actually make it Saturday" → the chore stays, the day changes.
 * The correction never becomes part of the name.
 */
export function splitCorrection(text: string): CorrectedSentence {
  const m = CORRECTION.exec(text);
  if (!m || m.index === undefined) return { said: text.trim(), correction: '' };
  const said = text.slice(0, m.index).replace(/[\s,;.!-]+$/, '').trim();
  const correction = text
    .slice(m.index + m[0].length)
    .replace(/^[\s,;.!-]+/, '')
    .trim();
  // A correction with nothing before it ("make it Saturday") is a plain request about the
  // card on screen; leave it whole for the steer reader.
  if (!said) return { said: text.trim(), correction: '' };
  return { said, correction };
}

/** "to me", "for myself", "assign me" — the person talking. */
export function speakerAssignee(text: string, selfName: string | undefined): string | undefined {
  if (!selfName) return undefined;
  if (/\b(?:for|to|assign|give)\s+(?:me|myself)\b/i.test(text)) return selfName;
  if (/\b(?:i\s+(?:need|have|want|got)\s+to|i'll|i\s+will|i\s+should|remind\s+me\s+to)\b/i.test(text)) return selfName;
  return undefined;
}

/**
 * "give Jack the dishes", "hand Mia the laundry" — a person, then the chore.
 * Returns null when the sentence isn't shaped like that.
 */
export function handOver(text: string, memberNames: string[]): { who: string; what: string } | null {
  if (!memberNames.length) return null;
  const names = memberNames.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const m = new RegExp(String.raw`\b(?:give|hand|pass)\s+(${names})\s+(?:the\s+|a\s+|an\s+)?(.+)$`, 'i').exec(text);
  if (!m) return null;
  const who = memberNames.find((n) => n.toLowerCase() === m[1]!.toLowerCase()) ?? m[1]!;
  return { who, what: m[2]!.trim() };
}

/** Still mid-sentence: ends on "to", "for", "and", "the", a bare command, or only an opener. */
export function isUnfinished(text: string): boolean {
  const t = text.trim();
  if (!t) return true;
  if (looksUnfinished(t)) return true;
  // A command with nothing to act on yet: "add a task", "create a new chore", "assign".
  return /^(?:(?:hey|so|ok(?:ay)?|um+|uh+|please|poppins|can\s+you|could\s+you)\s+)*(?:add|create|make|assign|put|new)(?:\s+(?:a|an|the|new|another))*(?:\s+(?:task|chore|to-?do|reminder))?$/i.test(
    t.replace(/[.,!?]+$/, '')
  );
}
