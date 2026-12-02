/**
 * "Assign it to me" — the speaker. Poppins Max's model passes "me" through as the assignee,
 * which matched no face (none of them lit up) and could be saved as a person called "me".
 */
const SELF_WORDS = /^(?:me|myself|moi|i|mine|my\s*self)$/i;

export function isSelfWord(name: string | undefined | null): boolean {
  return Boolean(name && SELF_WORDS.test(name.trim()));
}

/** The real member name for "me"; anything else unchanged. */
export function resolveSelfName(name: string | undefined, selfName: string | undefined | null): string | undefined {
  if (!name) return name;
  if (isSelfWord(name) && selfName?.trim()) return selfName.trim();
  return name;
}
