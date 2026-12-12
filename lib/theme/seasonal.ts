/**
 * Seasonal themes laid over the four color palettes: Halloween, Thanksgiving (US), Christmas,
 * New Year and Lunar New Year.
 *
 * - Each season has its own released flag and its own window (local time). Outside the window
 *   the season does not exist: no card, no Settings row, no decorations.
 *     Halloween       Oct 1 → Nov 1
 *     Thanksgiving    Nov 1 → the Monday after US Thanksgiving (4th Thursday of November)
 *     Christmas       that Monday → Dec 27 (Boxing Day is its last day)
 *     New Year        Dec 27 → Jan 11 (midnight, the first week of the year)
 *     Lunar New Year  two weeks before the day → the day after the Lantern Festival (day 15),
 *                     never starting before Jan 11. Dates from LUNAR_NEW_YEAR below.
 *   The windows never overlap, so at most one season is in the air at a time.
 * - The member opts in per season from its "… is here" card (Home / Activity) or Settings.
 * - Off = the normal app, untouched: same palette, same logo, no decorations.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

import type { MojiName } from '@/components/orbit/moji/art';
import type { AccentThemeId } from '@/constants/accent-themes';
import type { OrbitColorPalette } from '@/constants/orbit-theme';

export type SeasonId = 'halloween' | 'thanksgiving' | 'christmas' | 'newyear' | 'lunar';

/** Every season, in calendar order (Halloween in October → Lunar New Year in February). */
export const SEASON_IDS: readonly SeasonId[] = ['halloween', 'thanksgiving', 'christmas', 'newyear', 'lunar'];

/** Flip to true in the first update after App Review approves the classic build. */
export const HALLOWEEN_RELEASED = false;
/** Ship with the next update; the window keeps them hidden until their dates. */
export const THANKSGIVING_RELEASED = true;
export const CHRISTMAS_RELEASED = true;
export const NEW_YEAR_RELEASED = true;
export const LUNAR_NEW_YEAR_RELEASED = true;

const RELEASED: Record<SeasonId, boolean> = {
  halloween: HALLOWEEN_RELEASED,
  thanksgiving: THANKSGIVING_RELEASED,
  christmas: CHRISTMAS_RELEASED,
  newyear: NEW_YEAR_RELEASED,
  lunar: LUNAR_NEW_YEAR_RELEASED,
};

const KEY_V1 = '@orbit/seasonal_v1';
const KEY = '@orbit/seasonal_v2';

// ── Dates ────────────────────────────────────────────────────────────────────────────────
const day = (y: number, m: number, d: number) => new Date(y, m, d);
const startOfDay = (now: Date) => day(now.getFullYear(), now.getMonth(), now.getDate());

/** US Thanksgiving: the fourth Thursday of November. */
export function usThanksgiving(year: number): Date {
  const first = day(year, 10, 1).getDay(); // 0 Sun … 4 Thu
  const firstThursday = 1 + ((4 - first + 7) % 7);
  return day(year, 10, firstThursday + 21);
}

/** The Monday after Thanksgiving — Thanksgiving ends and Christmas begins. */
function harvestEnds(year: number): Date {
  const t = usThanksgiving(year);
  return day(year, 10, t.getDate() + 4);
}

/** Oct 1 00:00 up to (not including) Nov 1 00:00, local time. */
export function halloweenWindow(now: Date = new Date()): boolean {
  return now.getMonth() === 9;
}

export function thanksgivingWindow(now: Date = new Date()): boolean {
  const y = now.getFullYear();
  return now >= day(y, 10, 1) && now < harvestEnds(y);
}

/** The Monday after Thanksgiving up to (not including) Dec 27: Boxing Day is the last day. */
export function christmasWindow(now: Date = new Date()): boolean {
  const y = now.getFullYear();
  return now >= harvestEnds(y) && now < day(y, 11, 27);
}

/** Dec 27 00:00 up to (not including) Jan 11 00:00. */
export function newYearWindow(now: Date = new Date()): boolean {
  const y = now.getFullYear();
  if (now.getMonth() === 0) return now < day(y, 0, 11);
  return now >= day(y, 11, 27);
}

/**
 * Lunar New Year's Day (first day of the first lunar month) and its zodiac animal.
 * The date moves between Jan 21 and Feb 20; it's published years ahead, so a table is safer
 * than computing new moons. Can fall a day apart in some time zones; we follow the China date.
 * Extend the table before 2038.
 */
export const LUNAR_NEW_YEAR: Record<number, { month: number; date: number; animal: ZodiacAnimal }> = {
  2027: { month: 1, date: 6, animal: 'Goat' },
  2028: { month: 0, date: 26, animal: 'Monkey' },
  2029: { month: 1, date: 13, animal: 'Rooster' },
  2030: { month: 1, date: 3, animal: 'Dog' },
  2031: { month: 0, date: 23, animal: 'Pig' },
  2032: { month: 1, date: 11, animal: 'Rat' },
  2033: { month: 0, date: 31, animal: 'Ox' },
  2034: { month: 1, date: 19, animal: 'Tiger' },
  2035: { month: 1, date: 8, animal: 'Rabbit' },
  2036: { month: 0, date: 28, animal: 'Dragon' },
  2037: { month: 1, date: 15, animal: 'Snake' },
};
export type ZodiacAnimal =
  | 'Rat' | 'Ox' | 'Tiger' | 'Rabbit' | 'Dragon' | 'Snake' | 'Horse' | 'Goat' | 'Monkey' | 'Rooster' | 'Dog' | 'Pig';

/** Lunar New Year's Day for a Gregorian year, or null when it isn't in the table. */
export function lunarNewYearDay(year: number): Date | null {
  const e = LUNAR_NEW_YEAR[year];
  return e ? day(year, e.month, e.date) : null;
}
export function lunarAnimal(year: number): ZodiacAnimal | null {
  return LUNAR_NEW_YEAR[year]?.animal ?? null;
}
/** Lantern Festival: the 15th day of the new year, which closes the celebrations. */
export function lanternFestival(year: number): Date | null {
  const d = lunarNewYearDay(year);
  return d ? day(year, d.getMonth(), d.getDate() + 14) : null;
}
const LUNAR_LEAD_DAYS = 14;

/** Two weeks before Lunar New Year (never before Jan 11) up to the day after the Lantern Festival. */
export function lunarWindow(now: Date = new Date()): boolean {
  const y = now.getFullYear();
  const lny = lunarNewYearDay(y);
  if (!lny) return false;
  const start = new Date(Math.max(day(y, lny.getMonth(), lny.getDate() - LUNAR_LEAD_DAYS).getTime(), day(y, 0, 11).getTime()));
  const end = day(y, lny.getMonth(), lny.getDate() + 15);
  return now >= start && now < end;
}

const WINDOW: Record<SeasonId, (now: Date) => boolean> = {
  halloween: halloweenWindow,
  thanksgiving: thanksgivingWindow,
  christmas: christmasWindow,
  newyear: newYearWindow,
  lunar: lunarWindow,
};

export function seasonAvailable(id: SeasonId, now: Date = new Date(), released = RELEASED[id]): boolean {
  return released && WINDOW[id](now);
}

export function halloweenAvailable(now: Date = new Date(), released = HALLOWEEN_RELEASED): boolean {
  return seasonAvailable('halloween', now, released);
}

/** The season in the air today, if any. */
export function currentSeason(now: Date = new Date()): SeasonId | null {
  return SEASON_IDS.find((id) => seasonAvailable(id, now)) ?? null;
}

/** Days until the season's big day (0 on the day and after). */
export function daysUntil(id: SeasonId, now: Date = new Date()): number {
  const y = now.getFullYear();
  const target =
    id === 'halloween'
      ? day(y, 9, 31)
      : id === 'thanksgiving'
        ? usThanksgiving(y)
        : id === 'christmas'
          ? day(y, 11, 25)
          : id === 'newyear'
            ? now.getMonth() === 0
              ? day(y, 0, 1)
              : day(y + 1, 0, 1)
            : (lunarNewYearDay(y) ?? startOfDay(now));
  return Math.max(0, Math.round((target.getTime() - startOfDay(now).getTime()) / 86_400_000));
}

/** True once a New Year or Lunar New Year's big day has gone by (their themes stay up after). */
export function bigDayPassed(id: SeasonId, now: Date = new Date()): boolean {
  if (id === 'newyear') return now.getMonth() === 0 && now.getDate() > 1;
  if (id === 'lunar') {
    const d = lunarNewYearDay(now.getFullYear());
    return d ? startOfDay(now).getTime() > d.getTime() : false;
  }
  return false;
}

export function daysUntilHalloween(now: Date = new Date()): number {
  return daysUntil('halloween', now);
}

// ── Look ─────────────────────────────────────────────────────────────────────────────────
type Mascot = { moji: MojiName; name: string };

/** Each color gets its own little character, per season. */
export const SEASON_MASCOT: Record<SeasonId, Record<AccentThemeId, Mascot>> = {
  halloween: {
    sky: { moji: 'ghost', name: 'ghost' },
    citrus: { moji: 'pumpkin', name: 'pumpkin' },
    coral: { moji: 'imp', name: 'little devil' },
    berry: { moji: 'bat', name: 'bat' },
  },
  thanksgiving: {
    sky: { moji: 'feather', name: 'feather' },
    citrus: { moji: 'corn', name: 'corn' },
    coral: { moji: 'turkey', name: 'turkey' },
    berry: { moji: 'mapleLeaf', name: 'maple leaf' },
  },
  christmas: {
    sky: { moji: 'snowman', name: 'snowman' },
    citrus: { moji: 'gingerbread', name: 'gingerbread man' },
    coral: { moji: 'reindeer', name: 'Rudolph' },
    berry: { moji: 'elf', name: 'elf' },
  },
  newyear: {
    sky: { moji: 'midnightClock', name: 'midnight clock' },
    citrus: { moji: 'partyPopper', name: 'party popper' },
    coral: { moji: 'partyHat', name: 'party hat' },
    berry: { moji: 'discoBall', name: 'disco ball' },
  },
  lunar: {
    sky: { moji: 'koi', name: 'koi' },
    citrus: { moji: 'lantern', name: 'lantern' },
    coral: { moji: 'redEnvelope', name: 'red envelope' },
    berry: zodiacMascot(new Date().getFullYear()),
  },
};

/** The year's zodiac animal as a character, where we've drawn it; a lantern otherwise. */
export function zodiacMascot(year: number): Mascot {
  const animal = lunarAnimal(year);
  if (animal === 'Goat') return { moji: 'goat', name: 'goat' };
  return { moji: 'lantern', name: 'lantern' };
}

export const HALLOWEEN_MONSTER = SEASON_MASCOT.halloween;

/** Each season's accent per color, tuned to glow on its night background. */
const SEASON_ACCENT: Record<SeasonId, Record<AccentThemeId, string>> = {
  halloween: { sky: '#5BA8F0', citrus: '#FF9A2E', coral: '#FF6A3D', berry: '#A58BFF' },
  // Harvest: dusk blue, pumpkin gold, maple, cranberry.
  thanksgiving: { sky: '#7FB2D6', citrus: '#F2A33A', coral: '#E8703F', berry: '#D2557F' },
  // Pine night (sky, citrus): frost blue, star gold. Cranberry night (coral, berry): tinsel
  // gold and holly green, so the accent still pops on red.
  christmas: { sky: '#8FD3FF', citrus: '#F5C451', coral: '#F7C35F', berry: '#7EE0A6' },
  // Midnight: starlight blue, champagne, peach sparkler, lilac.
  newyear: { sky: '#9DB8FF', citrus: '#F2D27A', coral: '#F7B98A', berry: '#D7A6FF' },
  // Lacquer red night: jade, gold, tangerine, plum blossom. No reds: they'd vanish on red.
  lunar: { sky: '#7FD8B8', citrus: '#F5C451', coral: '#FFB070', berry: '#F7A8C8' },
};

/** Christmas comes in two nights: pine green, or cranberry red for the warm colors. */
export function christmasNight(paletteId: AccentThemeId): 'pine' | 'cranberry' {
  return paletteId === 'coral' || paletteId === 'berry' ? 'cranberry' : 'pine';
}

/** The tab chrome (header and tab bar) wash for each Christmas night. */
export const CHRISTMAS_CHROME = {
  pine: { top: '#1F7A4E', mid: '#145A3B', line: '#E2B24A' },
  cranberry: { top: '#B8233A', mid: '#7C1225', line: '#E2B24A' },
} as const;

export type SeasonChrome = { top: string; mid: string; line: string };

/** New Year: midnight indigo with a champagne rule. Lunar New Year: lacquer red with gold. */
const SEASON_CHROME: Partial<Record<SeasonId, SeasonChrome>> = {
  newyear: { top: '#2B2D7A', mid: '#17194C', line: '#E8C878' },
  lunar: { top: '#C0262D', mid: '#7E1218', line: '#F0C45C' },
};

/** The header and tab bar wash for the season that's on, or null (Halloween, Thanksgiving, off). */
export function seasonChrome(active: SeasonId | null, paletteId: AccentThemeId = 'sky'): SeasonChrome | null {
  if (active === 'christmas') return CHRISTMAS_CHROME[christmasNight(paletteId)];
  return active ? (SEASON_CHROME[active] ?? null) : null;
}

/** Surfaces each season paints the app with (background, text, cards). */
export const SEASON_SURFACE: Record<
  SeasonId,
  {
    background: string;
    backgroundSoft: string;
    shell: string;
    border: string;
    text: string;
    textSoft: string;
    textMuted: string;
    textSubtle: string;
    textFaint: string;
    tabInactive: string;
    /** The season's card in Home / Activity / Settings. */
    card: string;
    cardEdge: string;
    cardSub: string;
    cardBody: string;
  }
> = {
  halloween: {
    background: '#140C24',
    backgroundSoft: '#1C1236',
    shell: '#0E081A',
    border: 'rgba(181, 150, 255, 0.16)',
    text: '#F5EEFF',
    textSoft: '#DCCFF5',
    textMuted: '#A797C9',
    textSubtle: '#76689A',
    textFaint: '#3F3460',
    tabInactive: '#66598A',
    card: '#3A2470',
    cardEdge: '#7B3FE4',
    cardSub: '#D6CBEF',
    cardBody: '#E4DAF8',
  },
  thanksgiving: {
    background: '#1C120B',
    backgroundSoft: '#271910',
    shell: '#140C07',
    border: 'rgba(242, 163, 58, 0.16)',
    text: '#FFF4E6',
    textSoft: '#F1DCC2',
    textMuted: '#C2A383',
    textSubtle: '#8E7258',
    textFaint: '#4D3A2A',
    tabInactive: '#866A50',
    card: '#5A2E17',
    cardEdge: '#C4682D',
    cardSub: '#F1D3B0',
    cardBody: '#F8E6D0',
  },
  christmas: {
    background: '#0A1C15',
    backgroundSoft: '#10271E',
    shell: '#06130E',
    border: 'rgba(245, 196, 81, 0.15)',
    text: '#F3FFF8',
    textSoft: '#D3EBDF',
    textMuted: '#93B5A5',
    textSubtle: '#628575',
    textFaint: '#2D4A3D',
    tabInactive: '#5C7D6E',
    card: '#14513A',
    cardEdge: '#C9A43D',
    cardSub: '#CDE8DA',
    cardBody: '#E6F5ED',
  },
  newyear: {
    background: '#0B0D22',
    backgroundSoft: '#13163A',
    shell: '#07081A',
    border: 'rgba(232, 200, 120, 0.16)',
    text: '#F7F4FF',
    textSoft: '#DCD7F2',
    textMuted: '#A39FC6',
    textSubtle: '#706C98',
    textFaint: '#36345E',
    tabInactive: '#6B6792',
    card: '#24256A',
    cardEdge: '#E8C878',
    cardSub: '#D9D5F4',
    cardBody: '#ECE9FB',
  },
  lunar: {
    background: '#2A0709',
    backgroundSoft: '#3A0C0F',
    shell: '#1E0507',
    border: 'rgba(240, 196, 92, 0.18)',
    text: '#FFF5EC',
    textSoft: '#F6D9C8',
    textMuted: '#CFA08E',
    textSubtle: '#97665A',
    textFaint: '#57302A',
    tabInactive: '#946358',
    card: '#8A1A1F',
    cardEdge: '#F0C45C',
    cardSub: '#F8D8C6',
    cardBody: '#FDEBDF',
  },
};

type SeasonSurface = (typeof SEASON_SURFACE)[SeasonId];

/** Christmas red: the cranberry night used by coral and berry. */
const CRANBERRY_SURFACE: SeasonSurface = {
  background: '#2A0A10',
  backgroundSoft: '#3A1018',
  shell: '#1E060B',
  border: 'rgba(242, 196, 120, 0.16)',
  text: '#FFF4F0',
  textSoft: '#F4D7D2',
  textMuted: '#C99B98',
  textSubtle: '#93666A',
  textFaint: '#55303A',
  tabInactive: '#8E6268',
  card: '#6E1626',
  cardEdge: '#E2B24A',
  cardSub: '#F6D3CE',
  cardBody: '#FCE7E3',
};

/** The surfaces a season paints for this color (Christmas has a red and a green night). */
export function seasonSurface(season: SeasonId, paletteId: AccentThemeId = 'sky'): SeasonSurface {
  if (season === 'christmas' && christmasNight(paletteId) === 'cranberry') return CRANBERRY_SURFACE;
  return SEASON_SURFACE[season];
}

/**
 * A season's night over any palette: its own surfaces and text, the color's accent made
 * seasonal. Everything not listed here (success, warning, Poppins cyan…) is untouched.
 */
export function seasonPalette<P extends OrbitColorPalette & { isDark: boolean }>(
  base: P,
  paletteId: AccentThemeId,
  season: SeasonId
): P {
  const accent = SEASON_ACCENT[season][paletteId] ?? base.primary;
  const s = seasonSurface(season, paletteId);
  return {
    ...base,
    background: s.background,
    backgroundSoft: s.backgroundSoft,
    shell: s.shell,
    card: 'rgba(255, 255, 255, 0.06)',
    cardStrong: 'rgba(255, 255, 255, 0.09)',
    cardMuted: 'rgba(255, 255, 255, 0.03)',
    border: s.border,
    borderStrong: `${accent}66`,
    text: s.text,
    textSoft: s.textSoft,
    textMuted: s.textMuted,
    textSubtle: s.textSubtle,
    textFaint: s.textFaint,
    tabInactive: s.tabInactive,
    ink: s.background,
    primary: accent,
    orbitBlue: accent,
    isDark: true,
  };
}

export function halloweenPalette<P extends OrbitColorPalette & { isDark: boolean }>(
  base: P,
  paletteId: AccentThemeId
): P {
  return seasonPalette(base, paletteId, 'halloween');
}

// ── Countdown ────────────────────────────────────────────────────────────────────────────

/** Sleeps until Christmas (or New Year after it), for the Home card. */
export function christmasCountdown(now: Date = new Date()): { title: string; sub: string; moji: MojiName; advent: number | null } {
  const y = now.getFullYear();
  const today = new Date(y, now.getMonth(), now.getDate()).getTime();
  const days = (m: number, d: number, yr = y) => Math.round((new Date(yr, m, d).getTime() - today) / 86_400_000);
  const toXmas = days(11, 25);
  if (toXmas > 1) {
    return {
      title: `${toXmas} sleeps until Christmas`,
      sub: toXmas > 24 ? 'The elves are getting ready' : 'Every chore counts for the nice list',
      moji: 'xmasTree',
      advent: now.getMonth() === 11 ? now.getDate() : null,
    };
  }
  if (toXmas === 1) return { title: 'Christmas Eve', sub: 'Rudolph is warming up his nose', moji: 'reindeer', advent: 24 };
  if (toXmas === 0) return { title: 'Merry Christmas!', sub: 'Have a wonderful day together', moji: 'gift', advent: null };
  // Boxing Day: Christmas's last day before New Year takes over.
  return { title: 'Boxing Day', sub: 'Leftovers, new toys and a tidy house', moji: 'cocoa', advent: null };
}

export type Countdown = { title: string; sub: string; moji: MojiName; advent: number | null };

/** New Year: days to midnight, then the first days of the year. */
export function newYearCountdown(now: Date = new Date()): Countdown {
  const y = now.getFullYear();
  const today = startOfDay(now).getTime();
  if (now.getMonth() === 0) {
    return { title: `Happy New Year ${y}!`, sub: 'Fresh start, fresh chore chart', moji: 'fireworks', advent: null };
  }
  const toNewYear = Math.round((day(y + 1, 0, 1).getTime() - today) / 86_400_000);
  if (toNewYear === 1) return { title: 'New Year’s Eve', sub: `Countdown to ${y + 1} tonight`, moji: 'partyPopper', advent: null };
  return { title: `${toNewYear} days until ${y + 1}`, sub: 'Finish the year strong', moji: 'midnightClock', advent: null };
}

/** Lunar New Year: days to the day (and its animal), the day itself, then to the Lantern Festival. */
export function lunarCountdown(now: Date = new Date()): Countdown {
  const y = now.getFullYear();
  const lny = lunarNewYearDay(y);
  const animal = lunarAnimal(y);
  const year = animal ? `Year of the ${animal}` : 'Lunar New Year';
  if (!lny) return { title: 'Lunar New Year', sub: year, moji: 'lantern', advent: null };
  const today = startOfDay(now).getTime();
  const toDay = Math.round((lny.getTime() - today) / 86_400_000);
  if (toDay > 1) return { title: `${toDay} days until Lunar New Year`, sub: `${year} is coming`, moji: 'lantern', advent: null };
  if (toDay === 1) return { title: 'Lunar New Year’s Eve', sub: 'Reunion dinner tonight', moji: 'redEnvelope', advent: null };
  if (toDay === 0) return { title: 'Happy Lunar New Year!', sub: `Welcome to the ${year}`, moji: 'fireworks', advent: null };
  const lantern = lanternFestival(y)!;
  const toLantern = Math.round((lantern.getTime() - today) / 86_400_000);
  if (toLantern > 0) {
    return { title: year, sub: toLantern === 1 ? 'Lantern Festival tomorrow' : `Lantern Festival in ${toLantern} days`, moji: 'lantern', advent: null };
  }
  return { title: 'Lantern Festival', sub: 'The last night of the new year', moji: 'lantern', advent: null };
}

/** The countdown for whichever season is on. Halloween and Thanksgiving use the season card only. */
export function seasonCountdown(season: SeasonId, now: Date = new Date()): Countdown | null {
  if (season === 'christmas') return christmasCountdown(now);
  if (season === 'newyear') return newYearCountdown(now);
  if (season === 'lunar') return lunarCountdown(now);
  return null;
}

// ── This phone's choice ──────────────────────────────────────────────────────────────────
type Stored = { on: Partial<Record<SeasonId, boolean>>; answered: Partial<Record<SeasonId, boolean>> };
let stored: Stored | null = null;
const listeners = new Set<() => void>();

async function load(): Promise<Stored> {
  if (stored) return stored;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Stored>;
      stored = { on: parsed.on ?? {}, answered: parsed.answered ?? {} };
    } else {
      // Carry over the Halloween-only answer from the first build.
      const old = await AsyncStorage.getItem(KEY_V1);
      const v1 = old ? (JSON.parse(old) as { halloween?: boolean; answered?: boolean }) : null;
      stored = { on: { halloween: Boolean(v1?.halloween) }, answered: { halloween: Boolean(v1?.answered) } };
    }
  } catch {
    stored = { on: {}, answered: {} };
  }
  return stored;
}

export async function setSeason(id: SeasonId, on: boolean): Promise<void> {
  const current = stored ?? (await load());
  stored = { on: { ...current.on, [id]: on }, answered: { ...current.answered, [id]: true } };
  listeners.forEach((fn) => fn());
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(stored));
  } catch {
    /* best effort */
  }
}

/** Dismiss the season's card without turning it on. */
export async function dismissSeasonCard(id: SeasonId): Promise<void> {
  await setSeason(id, Boolean(stored?.on[id]));
}

export const setHalloween = (on: boolean) => setSeason('halloween', on);
export const dismissHalloweenCard = () => dismissSeasonCard('halloween');

export type SeasonalState = {
  /** The season in the air today (released and inside its window), or null. */
  season: SeasonId | null;
  /** A season exists today. */
  available: boolean;
  /** The season this phone has on right now, or null. */
  active: SeasonId | null;
  halloween: boolean;
  thanksgiving: boolean;
  christmas: boolean;
  newyear: boolean;
  lunar: boolean;
  /** The member already answered this season's card. */
  answered: boolean;
};

export function useSeasonal(now?: Date): SeasonalState {
  const [, bump] = useState(0);
  useEffect(() => {
    const fn = () => bump((n) => n + 1);
    listeners.add(fn);
    if (!stored) void load().then(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);
  const season = currentSeason(now);
  const active = season && stored?.on[season] ? season : null;
  return {
    season,
    available: season !== null,
    active,
    halloween: active === 'halloween',
    thanksgiving: active === 'thanksgiving',
    christmas: active === 'christmas',
    newyear: active === 'newyear',
    lunar: active === 'lunar',
    answered: Boolean(season && stored?.answered[season]),
  };
}

// ── All seasonal themes, for Settings → Your look ────────────────────────────────────────
export type SeasonalTheme = {
  id: SeasonId;
  name: string;
  moji: MojiName;
  blurb: string;
  ends: string;
  available: (now?: Date) => boolean;
};

export const SEASONAL_THEMES: SeasonalTheme[] = [
  {
    id: 'halloween',
    name: 'Halloween',
    moji: 'pumpkin',
    blurb: 'Bats, cobwebs and a little monster for your color',
    ends: 'Ends November 1',
    available: (now) => seasonAvailable('halloween', now),
  },
  {
    id: 'thanksgiving',
    name: 'Thanksgiving',
    moji: 'turkey',
    blurb: 'Falling leaves, harvest colors and a friend for your color',
    ends: 'Ends the Monday after Thanksgiving',
    available: (now) => seasonAvailable('thanksgiving', now),
  },
  {
    id: 'christmas',
    name: 'Christmas',
    moji: 'xmasTree',
    blurb: 'Snow, twinkling lights, Rudolph’s sleigh and an elf or two',
    ends: 'Ends after Boxing Day',
    available: (now) => seasonAvailable('christmas', now),
  },
  {
    id: 'newyear',
    name: 'New Year',
    moji: 'fireworks',
    blurb: 'Midnight blue, confetti, fireworks and a party hat on the house',
    ends: 'Ends January 10',
    available: (now) => seasonAvailable('newyear', now),
  },
  {
    id: 'lunar',
    name: 'Lunar New Year',
    moji: 'lantern',
    blurb: 'Red and gold, glowing lanterns and plum blossoms',
    ends: 'Ends after the Lantern Festival',
    available: (now) => seasonAvailable('lunar', now),
  },
];
