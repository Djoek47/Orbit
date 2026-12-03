/**
 * How people actually talk, and the card each sentence must make.
 *
 * Every change to how Poppins reads speech has to keep this whole set passing. Add a line
 * here whenever a real sentence produces the wrong card — that is how the reader gets
 * better without breaking what already works.
 */
import assert from 'node:assert/strict';

import { parseCompoundHouseholdIntent } from '@/lib/poppins/clause-segment';
import { isUnfinished, splitCorrection } from '@/lib/poppins/speech-reading';

const opts = { memberNames: ['Nero', 'Jack', 'Mia'], selfName: 'Nero' } as never;

type Want = { type?: string; title?: string | RegExp; who?: string; due?: string } | null;

const CORPUS: Array<[string, Want]> = [
  // Trailing off — never a card from half a sentence.
  ['add the task to', null],
  ['can you', null],
  ['so um', null],
  // Command words never end up in the name.
  ['add the task to rake the leaves', { title: 'Rake the leaves' }],
  ['add a task to rake the leaves for Jack', { title: 'Rake the leaves', who: 'Jack' }],
  ['add a task to to clean the garage', { title: 'Clean the garage' }],
  ['create a new task fold the laundry for Mia', { title: 'Fold the laundry', who: 'Mia' }],
  ['add a task called feed the cat for Mia on Friday', { title: 'Feed the cat', who: 'Mia', due: 'Friday' }],
  ['okay so add uh mow the lawn', { title: 'Mow the lawn' }],
  // Rambling.
  [
    'so um basically I need you to add a task for Jack to uh take out the trash tomorrow',
    { title: 'Take out the trash', who: 'Jack', due: 'Tomorrow' },
  ],
  ['Jack needs to vacuum the living room tonight', { title: 'Vacuum the living room', who: 'Jack', due: 'Today' }],
  ['remind Jack to walk the dog', { title: 'Walk the dog', who: 'Jack' }],
  // A chore said on its own is its name — the person's words, not the library's.
  ['rake the leaves', { title: 'Rake the leaves' }],
  ['clean my car', { title: 'Clean my car' }],
  ['can you add clean my car', { type: 'create_task_draft', title: 'Clean my car' }],
  // Me = the person talking.
  ['assign a task to me', { title: '', who: 'Nero' }],
  ['assign the dishes to me tomorrow', { title: /dishes/i, who: 'Nero', due: 'Tomorrow' }],
  // Hand-overs.
  ['give Jack the dishes', { title: /dishes/i, who: 'Jack' }],
  // Self-corrections replace what came before.
  ['add task wash the windows no actually make it Saturday', { title: 'Wash the windows', due: 'Saturday' }],
  ['add a task for Jack to sweep the porch I mean Mia', { title: 'Sweep the porch', who: 'Mia' }],
  // A request with nothing to act on yet asks, it doesn't invent.
  ['add the task', { title: '' }],
  ['add a task for Jack', { title: '', who: 'Jack' }],
];

let failures = 0;
for (const [said, want] of CORPUS) {
  const acts = parseCompoundHouseholdIntent(said, opts);
  const task = acts.find((a) => /^(?:create_task|create_task_draft|assign_task)$/.test(String(a.type)));
  const got = acts[0];
  try {
    if (want === null) {
      assert.equal(acts.length, 0, `no card for "${said}", got ${JSON.stringify(acts)}`);
      continue;
    }
    const a = want.type ? got : task;
    assert.ok(a, `a card for "${said}", got ${JSON.stringify(acts)}`);
    if (want.type) assert.equal(a!.type, want.type, said);
    const title = String(a!.title ?? '');
    if (want.title instanceof RegExp) assert.match(title, want.title, said);
    else if (want.title !== undefined) assert.equal(title, want.title, `title for "${said}"`);
    if (want.who !== undefined) assert.equal(a!.assignee, want.who, `who for "${said}"`);
    if (want.due !== undefined) assert.equal(a!.due, want.due, `when for "${said}"`);
  } catch (error) {
    failures += 1;
    console.error('✗', (error as Error).message);
  }
}

assert.deepEqual(splitCorrection('wash the windows, no actually make it Saturday'), {
  said: 'wash the windows',
  correction: 'make it Saturday',
});
assert.equal(isUnfinished('add a task'), true);
assert.equal(isUnfinished('add a task to rake the leaves'), false);

assert.equal(failures, 0, `${failures} sentence(s) read wrong`);
console.log(`speech-corpus: ${CORPUS.length} sentences ok`);
