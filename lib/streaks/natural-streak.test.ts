import assert from 'node:assert/strict';

import {
  closeStreakDays,
  countStreakToday,
  emptyStreakState,
  rescueAvailableFor,
  useStreakRescue,
  type StreakDayClass,
  type StreakState,
} from '@/lib/streaks/natural-streak';

const close = (s: StreakState, ...days: [string, StreakDayClass][]) =>
  closeStreakDays(s, days.map(([day, dayClass]) => ({ day, dayClass })));

// Every day done: +1 a day, once, however many times it's counted or closed.
{
  let s = emptyStreakState(5);
  s = countStreakToday(s, '2026-12-01');
  assert.equal(s.streak, 6);
  s = countStreakToday(s, '2026-12-01'); // second phone, same day
  assert.equal(s.streak, 6);
  s = close(s, ['2026-12-01', 'complete']); // midnight close of a day already counted
  assert.equal(s.streak, 6);
  s = close(s, ['2026-12-01', 'complete']); // another phone closes it again
  assert.equal(s.streak, 6);
  s = countStreakToday(s, '2026-12-02');
  assert.equal(s.streak, 7);
  assert.equal(s.best, 7);
}

// A day finished on another device is counted when the day is closed.
{
  const s = close(emptyStreakState(3), ['2026-12-01', 'complete'], ['2026-12-02', 'complete']);
  assert.equal(s.streak, 5);
}

// No daily jobs, or Recess: nothing counts, nothing breaks.
{
  const s = close(emptyStreakState(4), ['2026-12-01', 'neutral'], ['2026-12-02', 'recess']);
  assert.equal(s.streak, 4);
  assert.equal(s.rescuePending, null);
}

// Miss a day, don't use the Rescue: the streak is over; next good day starts again at 1.
{
  let s = close(emptyStreakState(8), ['2026-12-03', 'missed']);
  assert.equal(s.streak, 8, 'held while the Rescue is on offer');
  assert.equal(s.rescuePending, '2026-12-03');
  s = close(s, ['2026-12-04', 'missed']);
  assert.equal(s.streak, 0);
  assert.equal(s.endedOn, '2026-12-03');
  assert.equal(s.best, 8, 'the record stays');
  s = countStreakToday(s, '2026-12-05');
  assert.equal(s.streak, 1);
}

// The offer lasts until the end of the next day, even if that day is done.
{
  let s = close(emptyStreakState(8), ['2026-12-03', 'missed']);
  s = countStreakToday(s, '2026-12-04');
  assert.equal(s.streak, 9);
  s = close(s, ['2026-12-04', 'complete']);
  assert.equal(s.streak, 0, 'no Rescue by the end of the 4th');
  // Opening the app days later with the offer unanswered also ends it.
  let t = close(emptyStreakState(8), ['2026-12-03', 'missed']);
  t = countStreakToday(t, '2026-12-06');
  assert.equal(t.streak, 1);
}

// Use the Rescue: the streak carries on.
{
  let s = close(emptyStreakState(8), ['2026-12-03', 'missed']);
  const r = useStreakRescue(s);
  assert.equal(r.used, true);
  s = r.state;
  assert.equal(s.rescuePending, null);
  assert.equal(s.rescueMonth, '2026-12');
  s = countStreakToday(s, '2026-12-04');
  s = close(s, ['2026-12-04', 'complete']);
  assert.equal(s.streak, 9);

  // One Rescue a month: the next miss in December ends the streak straight away.
  s = close(s, ['2026-12-10', 'missed']);
  assert.equal(s.streak, 0);
  assert.equal(s.rescuePending, null);
  assert.equal(useStreakRescue(s).used, false);
}

// A new month brings a new Rescue.
{
  const s = { ...emptyStreakState(6), rescueMonth: '2026-12' };
  assert.equal(rescueAvailableFor(s, '2026-12-20'), false);
  assert.equal(rescueAvailableFor(s, '2027-01-02'), true);
  assert.equal(close(s, ['2027-01-02', 'missed']).rescuePending, '2027-01-02');
}

// Missing with no streak changes nothing, and offers nothing.
{
  const s = close(emptyStreakState(0), ['2026-12-03', 'missed']);
  assert.equal(s.streak, 0);
  assert.equal(s.rescuePending, null);
}

// Two misses in a row: the second ends it (only one Rescue, and it isn't stacked).
{
  const s = close(emptyStreakState(5), ['2026-12-03', 'missed'], ['2026-12-04', 'missed']);
  assert.equal(s.streak, 0);
}

// Days come in any order and already-checked days are ignored.
{
  const a = close(emptyStreakState(2), ['2026-12-02', 'complete'], ['2026-12-01', 'complete']);
  assert.equal(a.streak, 4);
  assert.equal(a.checkedThrough, '2026-12-02');
  const b = close(a, ['2026-12-01', 'missed']);
  assert.equal(b.streak, 4);
}

// Counted, then a daily job undone before midnight: the day closes as a miss and the count
// is taken back (and the Rescue is offered as for any miss).
{
  let s = countStreakToday(emptyStreakState(4), '2026-12-05');
  assert.equal(s.streak, 5);
  s = close(s, ['2026-12-05', 'missed']);
  assert.equal(s.streak, 4);
  assert.equal(s.rescuePending, '2026-12-05');
}

console.log('natural-streak: ok');
