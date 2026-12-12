import assert from 'node:assert/strict';

import { MOJI_ART } from '@/components/orbit/moji/art';
import {
  daysUntilHalloween,
  HALLOWEEN_MONSTER,
  HALLOWEEN_RELEASED,
  halloweenAvailable,
  halloweenPalette,
  halloweenWindow,
} from './seasonal';

// Classic build: the season never shows until the flag flips.
assert.equal(HALLOWEEN_RELEASED, false, 'Halloween ships off in the classic build');
assert.equal(halloweenAvailable(new Date(2026, 9, 20)), false);
// With the flag: October only.
assert.equal(halloweenAvailable(new Date(2026, 9, 1), true), true);
assert.equal(halloweenAvailable(new Date(2026, 9, 31, 23, 59), true), true);
assert.equal(halloweenAvailable(new Date(2026, 10, 1, 0, 0), true), false);
assert.equal(halloweenWindow(new Date(2026, 8, 30)), false);
assert.equal(daysUntilHalloween(new Date(2026, 9, 13)), 18);
assert.equal(daysUntilHalloween(new Date(2026, 9, 31)), 0);
// Every color has a drawn monster.
for (const [id, m] of Object.entries(HALLOWEEN_MONSTER)) assert.ok(MOJI_ART[m.moji], id);
// The overlay keeps semantic colors and forces night.
const base = { primary: '#D85A30', success: '#34D399', isDark: false, background: '#fff' } as never;
const night = halloweenPalette(base, 'coral') as unknown as Record<string, unknown>;
assert.equal(night.isDark, true);
assert.equal(night.success, '#34D399');
assert.notEqual(night.background, '#fff');
console.log('seasonal — ok');

// ── Thanksgiving and Christmas ──────────────────────────────────────────────────────────
import {
  christmasCountdown,
  christmasNight,
  SEASON_SURFACE,
  seasonSurface,
  christmasWindow,
  currentSeason,
  daysUntil,
  SEASON_MASCOT,
  seasonAvailable,
  seasonPalette,
  thanksgivingWindow,
  usThanksgiving,
} from './seasonal';

// Fourth Thursday of November.
assert.equal(usThanksgiving(2026).getDate(), 26);
assert.equal(usThanksgiving(2027).getDate(), 25);
assert.equal(usThanksgiving(2028).getDate(), 23);
assert.equal(usThanksgiving(2026).getDay(), 4);
// Thanksgiving: Nov 1 up to the Monday after.
assert.equal(thanksgivingWindow(new Date(2026, 9, 31, 23, 59)), false);
assert.equal(thanksgivingWindow(new Date(2026, 10, 1)), true);
assert.equal(thanksgivingWindow(new Date(2026, 10, 29, 23, 59)), true);
assert.equal(thanksgivingWindow(new Date(2026, 10, 30)), false);
// Christmas picks up that Monday and runs through Boxing Day.
assert.equal(christmasWindow(new Date(2026, 10, 29)), false);
assert.equal(christmasWindow(new Date(2026, 10, 30)), true);
assert.equal(christmasWindow(new Date(2026, 11, 25)), true);
assert.equal(christmasWindow(new Date(2026, 11, 26, 23, 59)), true);
assert.equal(christmasWindow(new Date(2026, 11, 27)), false);
assert.equal(christmasWindow(new Date(2027, 0, 3)), false);
assert.equal(christmasWindow(new Date(2027, 6, 1)), false);
// Never two seasons at once, across several whole years (lunar dates move about).
for (let d = new Date(2026, 0, 1); d < new Date(2031, 0, 1); d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
  const n = SEASON_IDS.filter((id) => seasonAvailable(id, d, true)).length;
  assert.ok(n <= 1, d.toDateString());
}
assert.equal(currentSeason(new Date(2026, 10, 2)), 'thanksgiving');
assert.equal(currentSeason(new Date(2026, 11, 2)), 'christmas');
assert.equal(currentSeason(new Date(2026, 5, 2)), null);
assert.equal(daysUntil('thanksgiving', new Date(2026, 10, 2)), 24);
assert.equal(daysUntil('christmas', new Date(2026, 11, 24)), 1);
// Every color has a drawn character in every season.
for (const season of Object.values(SEASON_MASCOT)) {
  for (const [id, m] of Object.entries(season)) assert.ok(MOJI_ART[m.moji], `${id}: ${m.moji}`);
}
for (const s of ['thanksgiving', 'christmas', 'newyear', 'lunar'] as const) {
  const p = seasonPalette(base, 'coral', s) as unknown as Record<string, unknown>;
  assert.equal(p.isDark, true);
  assert.equal(p.success, '#34D399');
}
// Christmas has two nights: cranberry red for coral and berry, pine green for sky and citrus.
assert.equal(christmasNight('coral'), 'cranberry');
assert.equal(christmasNight('berry'), 'cranberry');
assert.equal(christmasNight('sky'), 'pine');
assert.equal(christmasNight('citrus'), 'pine');
assert.notEqual(seasonSurface('christmas', 'coral').background, seasonSurface('christmas', 'sky').background);
assert.equal(seasonSurface('halloween', 'coral').background, SEASON_SURFACE.halloween.background);
assert.equal(
  (seasonPalette(base, 'berry', 'christmas') as unknown as { background: string }).background,
  seasonSurface('christmas', 'berry').background
);
// The countdown: sleeps with an advent day, Christmas Eve, the day, then New Year.
assert.equal(christmasCountdown(new Date(2026, 11, 8)).title, '17 sleeps until Christmas');
assert.equal(christmasCountdown(new Date(2026, 11, 8)).advent, 8);
assert.equal(christmasCountdown(new Date(2026, 10, 30)).advent, null);
assert.equal(christmasCountdown(new Date(2026, 11, 24)).title, 'Christmas Eve');
assert.equal(christmasCountdown(new Date(2026, 11, 25, 18)).title, 'Merry Christmas!');
assert.equal(christmasCountdown(new Date(2026, 11, 26)).title, 'Boxing Day');
for (let d = new Date(2026, 10, 30); d < new Date(2026, 11, 27); d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
  assert.ok(MOJI_ART[christmasCountdown(d).moji], d.toDateString());
}
console.log('seasonal ok');

// ── New Year and Lunar New Year ─────────────────────────────────────────────────────────
import {
  bigDayPassed,
  LUNAR_NEW_YEAR,
  lunarCountdown,
  lunarNewYearDay,
  lunarWindow,
  newYearCountdown,
  newYearWindow,
  SEASON_IDS,
  seasonChrome,
  seasonCountdown,
  SEASONAL_THEMES,
} from './seasonal';

// New Year: Dec 27 through Jan 10, straddling the year.
assert.equal(newYearWindow(new Date(2026, 11, 26, 23, 59)), false);
assert.equal(newYearWindow(new Date(2026, 11, 27)), true);
assert.equal(newYearWindow(new Date(2027, 0, 1)), true);
assert.equal(newYearWindow(new Date(2027, 0, 10, 23, 59)), true);
assert.equal(newYearWindow(new Date(2027, 0, 11)), false);
assert.equal(currentSeason(new Date(2026, 11, 30)), 'newyear');
assert.equal(daysUntil('newyear', new Date(2026, 11, 27)), 5);
assert.equal(daysUntil('newyear', new Date(2027, 0, 1)), 0);
assert.equal(newYearCountdown(new Date(2026, 11, 27)).title, '5 days until 2027');
assert.equal(newYearCountdown(new Date(2026, 11, 31)).title, 'New Year’s Eve');
assert.equal(newYearCountdown(new Date(2027, 0, 1)).title, 'Happy New Year 2027!');
assert.equal(bigDayPassed('newyear', new Date(2027, 0, 1)), false);
assert.equal(bigDayPassed('newyear', new Date(2027, 0, 4)), true);
// Christmas hands straight to New Year: no gap, no overlap.
assert.equal(currentSeason(new Date(2026, 11, 26, 23, 59)), 'christmas');
assert.equal(currentSeason(new Date(2026, 11, 27, 0, 0)), 'newyear');

// Lunar New Year: the table is in Jan 21 – Feb 20, and the animals cycle in order.
const ZODIAC = ['Rat', 'Ox', 'Tiger', 'Rabbit', 'Dragon', 'Snake', 'Horse', 'Goat', 'Monkey', 'Rooster', 'Dog', 'Pig'];
for (const [y, e] of Object.entries(LUNAR_NEW_YEAR)) {
  const d = lunarNewYearDay(Number(y))!;
  assert.ok(d >= new Date(Number(y), 0, 21) && d <= new Date(Number(y), 1, 20), `${y} date`);
  assert.equal(e.animal, ZODIAC[(Number(y) - 2020) % 12], `${y} animal`);
}
assert.equal(lunarNewYearDay(2027)!.getTime(), new Date(2027, 1, 6).getTime());
// 2027 (Feb 6): from Jan 23 to the Lantern Festival on Feb 20, inclusive.
assert.equal(lunarWindow(new Date(2027, 0, 22, 23, 59)), false);
assert.equal(lunarWindow(new Date(2027, 0, 23)), true);
assert.equal(lunarWindow(new Date(2027, 1, 20, 23, 59)), true);
assert.equal(lunarWindow(new Date(2027, 1, 21)), false);
// 2028 (Jan 26): two weeks before would be Jan 12, so it starts after New Year packs up.
assert.equal(lunarWindow(new Date(2028, 0, 10)), false);
assert.equal(lunarWindow(new Date(2028, 0, 12)), true);
assert.equal(lunarCountdown(new Date(2027, 0, 30)).title, '7 days until Lunar New Year');
assert.equal(lunarCountdown(new Date(2027, 0, 30)).sub, 'Year of the Goat is coming');
assert.equal(lunarCountdown(new Date(2027, 1, 5)).title, 'Lunar New Year’s Eve');
assert.equal(lunarCountdown(new Date(2027, 1, 6)).title, 'Happy Lunar New Year!');
assert.equal(lunarCountdown(new Date(2027, 1, 10)).sub, 'Lantern Festival in 10 days');
assert.equal(lunarCountdown(new Date(2027, 1, 20)).title, 'Lantern Festival');
assert.equal(bigDayPassed('lunar', new Date(2027, 1, 7)), true);
for (let d = new Date(2027, 0, 23); d < new Date(2027, 1, 21); d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
  assert.ok(MOJI_ART[lunarCountdown(d).moji], d.toDateString());
  assert.equal(currentSeason(d), 'lunar', d.toDateString());
}
// Countdowns and chrome exist for the seasons that have them.
assert.equal(seasonCountdown('halloween'), null);
assert.ok(seasonCountdown('newyear', new Date(2026, 11, 28)));
assert.equal(seasonChrome('halloween'), null);
assert.equal(seasonChrome(null), null);
assert.ok(seasonChrome('newyear') && seasonChrome('lunar'));
assert.equal(seasonChrome('christmas', 'coral')!.top, '#B8233A');
// Settings lists every season.
assert.deepEqual(SEASONAL_THEMES.map((t) => t.id), [...SEASON_IDS]);
for (const t of SEASONAL_THEMES) assert.ok(MOJI_ART[t.moji], t.id);
console.log('new year + lunar ok');
