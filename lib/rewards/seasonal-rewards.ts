/**
 * Seasonal rewards: a shelf in "Mint a reward" while Christmas (the Monday after US
 * Thanksgiving to Boxing Day), New Year (Dec 27 to Jan 10) or Lunar New Year is on. Same shape
 * as the year-round presets, so a family picks one exactly like any other reward. Out of season
 * the shelf is hidden, but rewards already minted from it keep working and keep their look.
 */
import type { RewardLook } from '@/lib/rewards/reward-look';
import { REWARD_PRESETS, type RewardPreset } from '@/lib/rewards/reward-presets';
import type { MojiName } from '@/components/orbit/moji/art';
import { currentSeason, type SeasonId } from '@/lib/theme/seasonal';

export const CHRISTMAS_REWARD_PRESETS: RewardPreset[] = [
  { id: 'xmas-cocoa', title: 'Hot cocoa with marshmallows', defaultFrequency: 'daily' },
  { id: 'xmas-cookies', title: 'Bake Christmas cookies together', defaultFrequency: 'weekly' },
  { id: 'xmas-movie', title: 'Pick the Christmas movie', defaultFrequency: 'weekly' },
  { id: 'xmas-ornament', title: 'Hang a special ornament', defaultFrequency: 'weekly' },
  { id: 'xmas-lights', title: 'Christmas lights drive', defaultFrequency: 'weekly' },
  { id: 'xmas-snowman', title: 'Build a snowman together', defaultFrequency: 'weekly' },
  { id: 'xmas-gingerbread', title: 'Build a gingerbread house', defaultFrequency: 'monthly' },
  { id: 'xmas-sledding', title: 'Sledding trip', defaultFrequency: 'monthly' },
  { id: 'xmas-stocking', title: 'Pick a stocking stuffer', defaultFrequency: 'monthly' },
  { id: 'xmas-open-early', title: 'Open one present early', defaultFrequency: 'monthly' },
];

export const NEW_YEAR_REWARD_PRESETS: RewardPreset[] = [
  { id: 'ny-countdown', title: 'Stay up for the New Year countdown', defaultFrequency: 'monthly' },
  { id: 'ny-party', title: 'Throw a family New Year’s party', defaultFrequency: 'monthly' },
  { id: 'ny-sparkling', title: 'Sparkling juice toast at midnight', defaultFrequency: 'monthly' },
  { id: 'ny-dance', title: 'Living room dance party', defaultFrequency: 'weekly' },
  { id: 'ny-poppers', title: 'Pop the party poppers', defaultFrequency: 'weekly' },
  { id: 'ny-resolution', title: 'Pick a family resolution', defaultFrequency: 'monthly' },
  { id: 'ny-firstday', title: 'Plan the first day of the year', defaultFrequency: 'monthly' },
  { id: 'ny-breakfast', title: 'New Year’s Day pancake breakfast', defaultFrequency: 'monthly' },
];

export const LUNAR_REWARD_PRESETS: RewardPreset[] = [
  { id: 'lny-envelope', title: 'A red envelope', defaultFrequency: 'monthly' },
  { id: 'lny-dumplings', title: 'Make dumplings together', defaultFrequency: 'weekly' },
  { id: 'lny-lanterns', title: 'Make paper lanterns', defaultFrequency: 'weekly' },
  { id: 'lny-dragon-dance', title: 'Go see a lion or dragon dance', defaultFrequency: 'monthly' },
  { id: 'lny-noodles', title: 'Long-life noodles for dinner', defaultFrequency: 'weekly' },
  { id: 'lny-tangerines', title: 'Pick the lucky tangerines', defaultFrequency: 'weekly' },
  { id: 'lny-fireworks', title: 'Watch the fireworks', defaultFrequency: 'monthly' },
  { id: 'lny-lantern-festival', title: 'Lantern Festival night out', defaultFrequency: 'monthly' },
];

export const CHRISTMAS_REWARD_LOOKS: Record<string, RewardLook> = {
  'xmas-cocoa': { moji: 'cocoa', color: '#E5484D' },
  'xmas-cookies': { moji: 'gingerbread', color: '#D99A55' },
  'xmas-movie': { moji: 'xmasTree', color: '#4CAF6E' },
  'xmas-ornament': { moji: 'ornament', color: '#F2B940' },
  'xmas-lights': { moji: 'star', color: '#F5C451' },
  'xmas-snowman': { moji: 'snowman', color: '#8FD3FF' },
  'xmas-gingerbread': { moji: 'gingerbread', color: '#D99A55' },
  'xmas-sledding': { moji: 'sled', color: '#E5484D' },
  'xmas-stocking': { moji: 'stocking', color: '#E5484D' },
  'xmas-open-early': { moji: 'gift', color: '#9B7CF0' },
  // Kept for rewards minted from the old Christmas shelf.
  'xmas-new-year': { moji: 'fireworks', color: '#F2B940' },
};

export const NEW_YEAR_REWARD_LOOKS: Record<string, RewardLook> = {
  // Same title as the old Christmas preset: keeps its fireworks look on every device.
  'ny-countdown': { moji: 'fireworks', color: '#F2B940' },
  'ny-party': { moji: 'partyHat', color: '#D7A6FF' },
  'ny-sparkling': { moji: 'champagne', color: '#E8C878' },
  'ny-dance': { moji: 'discoBall', color: '#9DB8FF' },
  'ny-poppers': { moji: 'partyPopper', color: '#F7B98A' },
  'ny-resolution': { moji: 'target', color: '#7B8CFF' },
  'ny-firstday': { moji: 'sunrise', color: '#F7B98A' },
  'ny-breakfast': { moji: 'pancakes', color: '#E8C878' },
};

export const LUNAR_REWARD_LOOKS: Record<string, RewardLook> = {
  'lny-envelope': { moji: 'redEnvelope', color: '#D7262E' },
  'lny-dumplings': { moji: 'rice', color: '#F0C45C' },
  'lny-lanterns': { moji: 'lantern', color: '#D7262E' },
  'lny-dragon-dance': { moji: 'goat', color: '#F0C45C' },
  'lny-noodles': { moji: 'noodles', color: '#F0A040' },
  'lny-tangerines': { moji: 'citrus', color: '#FF9A2E' },
  'lny-fireworks': { moji: 'fireworks', color: '#F0C45C' },
  'lny-lantern-festival': { moji: 'lantern', color: '#F0C45C' },
};

/** Every seasonal look by preset id, whichever season minted it. */
export const SEASONAL_REWARD_LOOKS: Record<string, RewardLook> = {
  ...CHRISTMAS_REWARD_LOOKS,
  ...NEW_YEAR_REWARD_LOOKS,
  ...LUNAR_REWARD_LOOKS,
};

/**
 * Words → a Christmas look, for rewards typed by hand and for other devices (only the title
 * syncs). Checked before the year-round words so "Christmas cookies" isn't just a treat.
 */
export const CHRISTMAS_REWARD_WORDS: { test: RegExp; look: RewardLook }[] = [
  { test: /cocoa|hot chocolate|marshmallow/i, look: CHRISTMAS_REWARD_LOOKS['xmas-cocoa']! },
  { test: /gingerbread|christmas cookie/i, look: CHRISTMAS_REWARD_LOOKS['xmas-gingerbread']! },
  { test: /ornament|bauble/i, look: CHRISTMAS_REWARD_LOOKS['xmas-ornament']! },
  { test: /snowman|snow day/i, look: CHRISTMAS_REWARD_LOOKS['xmas-snowman']! },
  { test: /sled|sledding|toboggan/i, look: CHRISTMAS_REWARD_LOOKS['xmas-sledding']! },
  { test: /stocking/i, look: CHRISTMAS_REWARD_LOOKS['xmas-stocking']! },
  { test: /\b(presents?|santa|elf|elves|reindeer|rudolph)\b/i, look: CHRISTMAS_REWARD_LOOKS['xmas-open-early']! },
  { test: /red envelope|hongbao|hong bao|lucky money/i, look: LUNAR_REWARD_LOOKS['lny-envelope']! },
  { test: /dumpling/i, look: LUNAR_REWARD_LOOKS['lny-dumplings']! },
  { test: /lantern/i, look: LUNAR_REWARD_LOOKS['lny-lanterns']! },
  { test: /tangerine|mandarin/i, look: LUNAR_REWARD_LOOKS['lny-tangerines']! },
  { test: /lunar new year|chinese new year|t[eế]t\b|seollal/i, look: LUNAR_REWARD_LOOKS['lny-envelope']! },
  { test: /party popper|confetti/i, look: NEW_YEAR_REWARD_LOOKS['ny-poppers']! },
  { test: /dance party|disco/i, look: NEW_YEAR_REWARD_LOOKS['ny-dance']! },
  { test: /resolution/i, look: NEW_YEAR_REWARD_LOOKS['ny-resolution']! },
  { test: /sparkling juice|toast at midnight/i, look: NEW_YEAR_REWARD_LOOKS['ny-sparkling']! },
  { test: /new year’s party|new year's party/i, look: NEW_YEAR_REWARD_LOOKS['ny-party']! },
  { test: /new year/i, look: CHRISTMAS_REWARD_LOOKS['xmas-new-year']! },
  { test: /christmas lights|lights drive/i, look: CHRISTMAS_REWARD_LOOKS['xmas-lights']! },
  { test: /christmas|xmas|noël|noel/i, look: CHRISTMAS_REWARD_LOOKS['xmas-movie']! },
];

const SHELVES: Partial<Record<SeasonId, { label: string; moji: MojiName; presets: RewardPreset[] }>> = {
  christmas: { label: 'Christmas specials', moji: 'xmasTree', presets: CHRISTMAS_REWARD_PRESETS },
  newyear: { label: 'New Year specials', moji: 'partyPopper', presets: NEW_YEAR_REWARD_PRESETS },
  lunar: { label: 'Lunar New Year specials', moji: 'lantern', presets: LUNAR_REWARD_PRESETS },
};

/** This season's shelf (label, icon and presets), or null when no season with a shelf is on. */
export function seasonalRewardShelf(now: Date = new Date()): { label: string; moji: MojiName; presets: RewardPreset[] } | null {
  const season = currentSeason(now);
  return (season && SHELVES[season]) || null;
}

/** The seasonal shelf's presets, while a season with a shelf is on; otherwise empty. */
export function seasonalRewardPresets(now: Date = new Date()): RewardPreset[] {
  return seasonalRewardShelf(now)?.presets ?? [];
}

/** Any preset by id, year-round or seasonal (seasonal ones resolve all year). */
export function findRewardPreset(id: string | null | undefined): RewardPreset | undefined {
  if (!id) return undefined;
  return [...REWARD_PRESETS, ...CHRISTMAS_REWARD_PRESETS, ...NEW_YEAR_REWARD_PRESETS, ...LUNAR_REWARD_PRESETS].find(
    (p) => p.id === id
  );
}
