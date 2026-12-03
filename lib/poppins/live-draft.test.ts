import assert from 'node:assert/strict';

import { readLiveDraft } from '@/lib/poppins/live-draft';

const opts = { memberNames: ['Jack', 'Mia', 'Nero'], selfName: 'Nero' };
const read = (t: string) => readLiveDraft(t, opts);

// Fills in as the sentence grows; never "to" in the name mid-word.
const steps = [
  'add a task',
  'add a task for Jack',
  'add a task for Jack to',
  'add a task for Jack to rake',
  'add a task for Jack to rake the leaves',
  'add a task for Jack to rake the leaves tomorrow',
];
const seen = steps.map(read);
assert.equal(seen[0]?.kind, 'task');
assert.equal(seen[0]?.title, '');
assert.equal(seen[1]?.who, 'Jack');
assert.equal(seen[2]?.listening, true, 'ending on "to" is still listening');
assert.ok(!/\bto$/i.test(seen[2]?.title ?? ''), 'no dangling "to" in the name');
assert.equal(seen[4]?.title, 'Rake the leaves');
assert.equal(seen[5]?.when, 'Tomorrow');
assert.equal(seen[5]?.listening, false);

// Typing then deleting takes words back off the card.
assert.equal(read('add a task to clean my car')?.title, 'Clean my car');
assert.equal(read('add a task to clean')?.title.toLowerCase().startsWith('clean'), true);

// Small talk is not a card.
assert.equal(read('how are you today'), null);
assert.equal(read('hi'), null);
console.log('live-draft: ok');
