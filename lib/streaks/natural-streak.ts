/**
 * The streak, as a family would expect it from any app.
 *
 *  - A day counts when every daily job you had that day is done: the streak goes up by one,
 *    once, no matter how many phones are open.
 *  - A day with no daily jobs (or on Recess) doesn't count and doesn't break anything.
 *  - Miss a day and the streak is over: you start again from 1 next time.
 *  - Unless you use your Rescue: one per calendar month, free. A missed day holds the streak
 *    until the end of the next day so you can use it; if you don't, the streak ends.
 *  - Your best streak ever is kept as a record.
 *
 * The state lives on the member's row in Supabase (the server runs the same rules in
 * `streak_apply`, supabase/migrations/20261208190000_natural_streak.sql), so reinstalling the
 * app or switching phones changes nothing. This file is the reference for those rules, and
 * what mock mode runs.
 */
import { addLocalDays } from '@/lib/streaks/local-date';

export type StreakDayClass = 'complete' | 'missed' | 'neutral' | 'recess';

export type StreakState = {
  /** Current streak in days. */
  streak: number;
  /** Best streak ever reached. */
  best: number;
  /** Last day (YYYY-MM-DD) that counted. */
  lastDay: string | null;
  /** Every day up to and including this one has been checked for a miss. */
  checkedThrough: string | null;
  /** A missed day the streak is waiting on a Rescue for. */
  rescuePending: string | null;
  /** Calendar month (YYYY-MM) of the last Rescue used. */
  rescueMonth: string | null;
  /** The day the last streak ended, for the "streak lost" sheet. */
  endedOn: string | null;
};

export type StreakDayReport = { day: string; dayClass: StreakDayClass };

export function emptyStreakState(streak = 0): StreakState {
  return {
    streak: Math.max(0, streak),
    best: Math.max(0, streak),
    lastDay: null,
    checkedThrough: null,
    rescuePending: null,
    rescueMonth: null,
    endedOn: null,
  };
}

const month = (day: string) => day.slice(0, 7);

/** A Rescue for this missed day is still possible (none used in that month yet). */
export function rescueAvailableFor(state: StreakState, missedDay: string): boolean {
  return state.rescueMonth !== month(missedDay);
}

function end(state: StreakState, on: string): StreakState {
  return { ...state, streak: 0, rescuePending: null, endedOn: on };
}

/** An unused Rescue offer runs out at the end of the day after the miss. */
function expireRescue(state: StreakState, day: string, inclusive: boolean): StreakState {
  if (!state.rescuePending) return state;
  const lastChance = addLocalDays(state.rescuePending, 1);
  if (day > lastChance || (inclusive && day >= lastChance)) return end(state, state.rescuePending);
  return state;
}

function countDay(state: StreakState, day: string): StreakState {
  if (state.lastDay === day) return state;
  const streak = state.streak + 1;
  return { ...state, streak, best: Math.max(state.best, streak), lastDay: day };
}

/**
 * Close finished days, oldest first. Days already checked are ignored, so every phone in the
 * house can send the same days and the result is the same.
 */
export function closeStreakDays(state: StreakState, days: StreakDayReport[]): StreakState {
  let next = { ...state };
  const ordered = [...days].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  for (const { day, dayClass } of ordered) {
    if (next.checkedThrough && day <= next.checkedThrough) continue;
    next = expireRescue(next, day, false);
    if (dayClass === 'complete') {
      next = countDay(next, day);
    } else if (dayClass === 'missed' && next.lastDay === day) {
      // Counted earlier, then a daily job was undone: take the count back, then it's a miss.
      next = { ...next, streak: Math.max(0, next.streak - 1), lastDay: null };
    }
    if (dayClass === 'missed' && next.streak > 0 && next.rescuePending !== day) {
      next =
        !next.rescuePending && rescueAvailableFor(next, day)
          ? { ...next, rescuePending: day }
          : end(next, next.rescuePending ?? day);
    }
    next = expireRescue(next, day, true);
    next.checkedThrough = day;
  }
  return next;
}

/** Today's daily jobs are all done: count today (once). */
export function countStreakToday(state: StreakState, today: string): StreakState {
  return countDay(expireRescue(state, today, false), today);
}

/** Use this month's Rescue on the pending missed day. */
export function useStreakRescue(state: StreakState): { state: StreakState; used: boolean } {
  const missed = state.rescuePending;
  if (!missed || !rescueAvailableFor(state, missed)) return { state, used: false };
  return { state: { ...state, rescuePending: null, rescueMonth: month(missed) }, used: true };
}
