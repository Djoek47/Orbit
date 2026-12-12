import assert from 'node:assert/strict';

import { DEFAULT_REWARD_LOOK, rewardLook } from '@/lib/rewards/reward-look';

// A preset is matched by id, whatever it was renamed to.
assert.equal(rewardLook({ presetId: 'preset-dessert', title: 'Pudding night' }).moji, 'icecream');
assert.equal(rewardLook({ presetId: 'preset-screen-time' }).moji, 'tv');

// A family's own reward is matched on its words.
assert.equal(rewardLook({ title: 'Extra Roblox time' }).moji, 'gamepad');
assert.equal(rewardLook({ title: 'Pick the movie on Friday' }).moji, 'clapper');
assert.equal(rewardLook({ title: 'Trip to the trampoline park' }).moji, 'rocket');
assert.equal(rewardLook({ title: 'Stay up late' }).moji, 'moon');

// Nothing recognisable still gets a look, never a blank.
assert.deepEqual(rewardLook({ title: 'Zorblat' }), DEFAULT_REWARD_LOOK);
assert.deepEqual(rewardLook({}), DEFAULT_REWARD_LOOK);

// Every look has a colour.
for (const title of ['Dessert', 'New game', 'Anything']) {
  assert.match(rewardLook({ title }).color, /^#[0-9A-F]{6}$/i);
}

// Christmas: presets by id, and hand-typed rewards by their words (only titles sync).
assert.equal(rewardLook({ presetId: 'xmas-cocoa' }).moji, 'cocoa');
assert.equal(rewardLook({ presetId: 'xmas-sledding', title: 'Hill day' }).moji, 'sled');
assert.equal(rewardLook({ title: 'Bake Christmas cookies together' }).moji, 'gingerbread');
assert.equal(rewardLook({ title: 'Hot chocolate after school' }).moji, 'cocoa');
assert.equal(rewardLook({ title: 'Stay up for the New Year countdown' }).moji, 'fireworks');
assert.equal(rewardLook({ title: 'Open one present early' }).moji, 'gift');
// "elf" only as a word: a new shelf is still furniture, staying up late is still the moon.
assert.equal(rewardLook({ title: 'New shelf for my room' }).moji, 'sofa');
assert.equal(rewardLook({ title: 'Stay up late' }).moji, 'moon');

console.log('reward-look: ok');

// New Year and Lunar New Year shelves: every preset has a drawn look, by id and by title.
import { MOJI_ART } from '@/components/orbit/moji/art';
import { LUNAR_REWARD_PRESETS, NEW_YEAR_REWARD_PRESETS, SEASONAL_REWARD_LOOKS } from './seasonal-rewards';
for (const p of [...NEW_YEAR_REWARD_PRESETS, ...LUNAR_REWARD_PRESETS]) {
  const look = SEASONAL_REWARD_LOOKS[p.id];
  assert.ok(look && MOJI_ART[look.moji], p.id);
  assert.equal(rewardLook({ presetId: p.id, title: p.title }).moji, look.moji, p.id);
}
assert.equal(rewardLook({ title: 'A red envelope' }).moji, 'redEnvelope');
assert.equal(rewardLook({ title: 'Make dumplings together' }).moji, 'rice');
console.log('seasonal reward looks ok');
