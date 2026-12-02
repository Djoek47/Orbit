import assert from 'node:assert/strict';

import { taskChangeAction } from '@/lib/ai/tool-task-match';
import { resolveSelfName } from '@/lib/poppins/self-name';

assert.equal(resolveSelfName('me', 'Nero'), 'Nero');
assert.equal(resolveSelfName('Myself', 'Nero'), 'Nero');
assert.equal(resolveSelfName('Jack', 'Nero'), 'Jack');
assert.equal(resolveSelfName('me', undefined), 'me');

// Naming a person is a hand-over, even when a day is said too.
const tasks = [{ id: 't1', title: 'Wash the dishes', assignee: 'Jack', due: 'Today' }];
assert.equal(taskChangeAction('update_task', { taskId: 't1', assignee: 'me', due: 'Friday' }, tasks).change, 'reassign');
assert.equal(taskChangeAction('update_task', { taskId: 't1', due: 'Friday' }, tasks).change, 'move');
console.log('self-name: ok');
