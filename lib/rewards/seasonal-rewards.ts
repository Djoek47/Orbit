/**
 * Christmas rewards: a seasonal shelf in "Mint a reward" while the Christmas season is on
 * (the Monday after US Thanksgiving to January 7). Same shape as the year-round presets, so a
 * family picks one exactly like any other reward. Out of season the shelf is hidden, but
 * rewards already minted from it keep working and keep their look.
 */
import type { RewardLook } from '@/lib/rewards/reward-look';
import { REWARD_PRESETS, type RewardPreset } from '@/lib/rewards/reward-presets';
import { seasonAvailable } from '@/lib/theme/seasonal';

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
  { id: 'xmas-new-year', title: 'Stay up for the New Year countdown', defaultFrequency: 'monthly' },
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
  'xmas-new-year': { moji: 'fireworks', color: '#F2B940' },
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
  { test: /new year/i, look: CHRISTMAS_REWARD_LOOKS['xmas-new-year']! },
  { test: /christmas lights|lights drive/i, look: CHRISTMAS_REWARD_LOOKS['xmas-lights']! },
  { test: /christmas|xmas|noël|noel/i, look: CHRISTMAS_REWARD_LOOKS['xmas-movie']! },
];

/** The Christmas shelf, while the season is on; otherwise empty. */
export function seasonalRewardPresets(now: Date = new Date()): RewardPreset[] {
  return seasonAvailable('christmas', now) ? CHRISTMAS_REWARD_PRESETS : [];
}

/** Any preset by id, year-round or seasonal (seasonal ones resolve all year). */
export function findRewardPreset(id: string | null | undefined): RewardPreset | undefined {
  if (!id) return undefined;
  return REWARD_PRESETS.find((p) => p.id === id) ?? CHRISTMAS_REWARD_PRESETS.find((p) => p.id === id);
}
