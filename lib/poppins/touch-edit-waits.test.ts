/**
 * A card the person edited by hand never saves on its own: not by the hold, not by direct
 * mode. Only Save (or "yes") does. Typing in the Poppins box while a card is up does the same.
 */
import assert from 'node:assert/strict';

import { poppinsUiOrchestrator } from '@/lib/poppins/ui-orchestrator';

let commits = 0;
poppinsUiOrchestrator.setCommitHandler(async () => {
  commits += 1;
  return { ok: true } as never;
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

(async () => {
  // Edited by hand → waits.
  poppinsUiOrchestrator.clear();
  poppinsUiOrchestrator.drive(
    [{ type: 'create_task_draft', title: 'Rake the leaves', assignee: 'Alex', due: 'Today' }],
    { replace: true }
  );
  poppinsUiOrchestrator.beginTouchEdit();
  poppinsUiOrchestrator.chooseFromTap({ title: 'Rake the front leaves' }, 'rename', 'rename');
  poppinsUiOrchestrator.unfreeze();
  assert.equal(poppinsUiOrchestrator.awaitingSave(), true);
  await sleep(9000);
  assert.equal(commits, 0, 'nothing saved on its own after an edit');
  assert.equal(poppinsUiOrchestrator.getState().holding, false);
  await poppinsUiOrchestrator.confirm({ fromTap: true });
  assert.equal(commits, 1, 'Save saves');

  // Typing in the Poppins box → waits too.
  commits = 0;
  poppinsUiOrchestrator.clear();
  poppinsUiOrchestrator.drive(
    [{ type: 'create_task_draft', title: 'Clean my car', assignee: 'Alex', due: 'Today' }],
    { replace: true }
  );
  poppinsUiOrchestrator.pauseForTyping();
  await sleep(9000);
  assert.equal(commits, 0, 'typing a correction stops the countdown');
  assert.equal(poppinsUiOrchestrator.awaitingSave(), true);

  poppinsUiOrchestrator.setCommitHandler(null);
  poppinsUiOrchestrator.clear();
  console.log('touch-edit-waits: ok');
  process.exit(0);
})();
