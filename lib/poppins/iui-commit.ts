/**
 * Single commit path for IUI acts — stage HOLD and notification Approve share this.
 * validateAct runs here so every writer shares one gate.
 * Successful writes return a reverse descriptor for the undo window.
 * Outward notify effects can be deferred via effectOutbox (Direct / Guided undo).
 */
import { resolveSelfName } from '@/lib/poppins/self-name';
import { notifyActCommitted } from '@/lib/ai/act-events';
import { resolvePoppinsChoreTitle } from '@/lib/poppins/catalog-match';
import { effectOutbox } from '@/lib/poppins/effect-outbox';
import type { IuiCommitReverse } from '@/lib/poppins/iui-reverse';
import { ActRejectedError, validateAct, type ActRejection } from '@/lib/poppins/validate-act';
import type { IuiBeat, IuiWriteKind } from '@/lib/poppins/ui-scenes';
import { emitTourEvent } from '@/lib/tour/tour-events';
import { householdDueTimeLocal } from '@/lib/rules/household-view';
import { formatLocalDate } from '@/lib/streaks/local-date';
import { buildLibraryAssignInput } from '@/lib/tasks/assign-from-library';
import { dueLabelForDate, occurrenceDateForDueLabel } from '@/lib/tasks/due-label';
import { dueAtForFrequency } from '@/lib/tasks/recurrence-defaults';
import { allLibraryTasks } from '@/lib/tasks/task-library';
import type {
  CreateEventInput,
  CreateGroceryInput,
  CreateItineraryInput,
  CreateTaskInput,
  HouseholdEvent,
  HouseholdMember,
  HouseholdSnapshot,
  HouseholdTask,
  Itinerary,
  GroceryItem,
} from '@/types/orbit';

/** "Daily" / "Weekdays" / "Weekly" said out loud → the library's frequency. */
function spokenFrequency(repeat: unknown): import('@/lib/tasks/task-library').Frequency | undefined {
  if (repeat === 'Daily') return 'daily';
  if (repeat === 'Weekdays') return 'weekdays';
  if (repeat === 'Weekly') return 'weekly';
  return undefined;
}

/** Every HOLD / tap commit's result, for whoever narrates it (the typing thread). */
export type CommitOutcome = { beatId: string; ok: boolean; note?: string; ask?: string };
const outcomeListeners = new Set<(outcome: CommitOutcome) => void>();
export function subscribeCommitOutcome(listener: (outcome: CommitOutcome) => void): () => void {
  outcomeListeners.add(listener);
  return () => {
    outcomeListeners.delete(listener);
  };
}
export function emitCommitOutcome(outcome: CommitOutcome): void {
  for (const listener of outcomeListeners) listener(outcome);
}

export type IuiCommitWrites = {
  household: HouseholdSnapshot;
  currentMember?: HouseholdMember | null;
  createTask: (
    input: CreateTaskInput,
    options?: {
      deferEffects?: boolean;
      onDeferredNotify?: (run: () => Promise<void>) => void;
    }
  ) => Promise<HouseholdTask | null>;
  createEvent: (input: CreateEventInput) => Promise<HouseholdEvent | null | unknown>;
  createItinerary: (input: CreateItineraryInput) => Promise<Itinerary | null | void>;
  addMissingGrocery: (input: CreateGroceryInput) => void | Promise<GroceryItem | void | unknown>;
  clearGroceryList?: () => void | Promise<void>;
  completeTask: (taskId: string) => Promise<unknown>;
  /** Open the photo step for a task that needs proof to finish. */
  openProof?: (taskId: string) => void;
  updateTask: (task: HouseholdTask) => Promise<unknown>;
  /** Soft delete (status Cancelled) — reversible, so Undo can restore the task exactly. */
  cancelTask?: (taskId: string, scope?: import('@/types/orbit').CancelTaskScope) => Promise<void>;
  deleteEvent?: (eventId: string) => Promise<void>;
  claimReward: (rewardId: string) => Promise<unknown>;
  advanceItineraryStop: (itineraryId: string, stopId: string) => Promise<unknown>;
  upsertSavedPlace?: (place: import('@/types/orbit').SavedPlace) => void;
  grantAllowance?: (
    input: Omit<import('@/types/orbit').CreateAllowanceInput, 'kind'>
  ) => Promise<import('@/types/orbit').AllowanceGrant | null>;
  onVoiceTaskCreated?: (task: HouseholdTask) => void;
  /** Undo window ms for deferred notify (other-person acts use ≥10s). */
  undoWindowMs?: number;
  /** Direct mode: do not invent assignee/due defaults from speech silence. */
  directMode?: boolean;
  /** WO11 — per-row progress while a group batch writes. */
  onGroupItemStatus?: (
    itemId: string,
    status: 'saving' | 'done' | 'failed',
    entityId?: string
  ) => void;
};

export type CommitIuiResult =
  | {
      ok: true;
      reverse?: IuiCommitReverse;
      /** Replaces the title on the result mark that follows ("Sent to a parent to approve"). */
      note?: string;
    }
  | { ok: false; slot: string; reason: ActRejection; ask?: string };

/**
 * The write was refused for a reason retrying won't fix (no permission). The stage shows
 * the message as-is, without "Tap to try again".
 */
export class CommitRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CommitRefusedError';
  }
}

const HOMEWORK_REPEATS = new Set(['None', 'Daily', 'Weekly', 'Weekdays']);

/**
 * "I finished my math homework" — the person's own open homework in that subject; if they
 * named no subject and have exactly one open homework, that one.
 */
async function findSpokenHomework(
  p: IuiBeat['payload'],
  tasks: HouseholdTask[],
  selfName: string | undefined
): Promise<HouseholdTask | undefined> {
  const said = `${p.title ?? ''} ${p.sourceUtterance ?? ''}`;
  const [{ subjectOf }, { isHomeworkCategory, resolveHomeworkSubject }] = await Promise.all([
    import('@/lib/poppins/homework-parse'),
    import('@/lib/tasks/homework-subject'),
  ]);
  if (!/homework|reading|worksheet|project|essay|assignment|study|chapter/i.test(said) && !subjectOf(said)) {
    return undefined;
  }
  const open = tasks.filter(
    (task) =>
      task.status !== 'Completed' &&
      task.status !== 'Cancelled' &&
      isHomeworkCategory(task.category, task.title)
  );
  const isMine = (task: HouseholdTask) =>
    !selfName || (task.assignee ?? '').toLowerCase().includes(selfName.toLowerCase());
  const subject = subjectOf(said);
  const bySubject = (list: HouseholdTask[]) =>
    subject
      ? list.find((task) => (resolveHomeworkSubject(task) ?? '').toLowerCase() === subject.toLowerCase())
      : undefined;
  const mine = open.filter(isMine);
  const hit = bySubject(mine) ?? (mine.length === 1 ? mine[0] : undefined);
  if (hit) return hit;
  // Not theirs (an adult saying it): return the matching homework anyway, so the save
  // refuses with "Only Yuhi can mark it done" instead of a vague failure.
  return bySubject(open) ?? (open.length === 1 ? open[0] : undefined);
}

function asId(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const id = (value as { id?: unknown }).id;
  return typeof id === 'string' && id.trim() ? id : undefined;
}

export function isOtherPersonAssignee(
  assignee: string | undefined,
  currentMember?: Pick<HouseholdMember, 'name'> | null
): boolean {
  if (!assignee?.trim()) return false;
  const self = (currentMember?.name ?? '').trim().toLowerCase();
  if (!self) return true;
  return assignee.trim().toLowerCase() !== self && assignee.trim().toLowerCase() !== 'me';
}

/** Same window the outbox and the Undo button must use. */
export function undoWindowMsForAssignee(
  baseMs: number,
  assignee: string | undefined,
  currentMember?: Pick<HouseholdMember, 'name'> | null
): number {
  return isOtherPersonAssignee(assignee, currentMember) ? Math.max(baseMs, 10_000) : baseMs;
}

function slotFromModel(
  payload: IuiBeat['payload'],
  key: 'assignee' | 'due' | 'date' | 'time' | 'title'
): boolean {
  return payload.slotSource?.[key] === 'model';
}

export async function commitIuiBeat(
  beat: IuiBeat,
  writes: IuiCommitWrites
): Promise<CommitIuiResult> {
  const gate = validateAct(beat.payload, beat.scene);
  if (!gate.ok) {
    throw new ActRejectedError(gate);
  }

  const {
    household,
    currentMember,
    createTask,
    createEvent,
    createItinerary,
    addMissingGrocery,
    clearGroceryList,
    completeTask,
    updateTask,
    claimReward,
    advanceItineraryStop,
    onVoiceTaskCreated,
    undoWindowMs = 5000,
    directMode = false,
    onGroupItemStatus,
  } = writes;
  const p = beat.payload;
  const write = (p.write ?? 'none') as IuiWriteKind;
  const isHomeworkWrite = write === 'create_homework' || p.category === 'homework_education';
  let wrote = false;
  let reverse: IuiCommitReverse | undefined;
  let eventNote: string | undefined;
  let deferredNotify: (() => Promise<void>) | undefined;

  // WO11 §2.4 — batch grocery group (one HOLD; parallel writes).
  if (write === 'add_grocery' && p.items && p.items.length > 0) {
    const active = p.items.filter((item) => !item.dropped && item.label.trim());
    const batch: IuiCommitReverse[] = [];
    let anyOk = false;
    await Promise.all(
      active.map(async (item) => {
        onGroupItemStatus?.(item.id, 'saving');
        try {
          const created = await addMissingGrocery({
            name: item.label,
            category: item.aisle || (p.shoppingLane === 'clothing' ? 'Clothing' : undefined),
            categoryId: p.shoppingLane === 'clothing' ? 'clothing' : undefined,
          });
          const entityId = asId(created);
          anyOk = true;
          if (entityId) {
            batch.push({
              write: 'add_grocery',
              entityId,
              beatId: beat.id,
              itemId: item.id,
              label: item.label,
            });
            onGroupItemStatus?.(item.id, 'done', entityId);
          } else {
            onGroupItemStatus?.(item.id, 'done');
          }
        } catch (error) {
          console.warn('IUI batch add_grocery failed', item.label, error);
          onGroupItemStatus?.(item.id, 'failed');
        }
      })
    );
    if (!anyOk) {
      return { ok: false, slot: 'groceryName', reason: 'missing', ask: "Couldn't save — retry" };
    }
    wrote = true;
    if (batch.length) {
      reverse = {
        write: 'add_grocery',
        entityId: batch[batch.length - 1]!.entityId,
        beatId: beat.id,
        batch,
      };
    }
    await notifyActCommitted(beat.id, write, beat.payload.actMode);
    emitTourEvent('poppins_act_committed', { beatId: beat.id, write });
    return { ok: true, reverse };
  }

  // WO11 §2.4 — batch task group (serial — shared household state).
  if (
    (write === 'create_task' || write === 'create_homework') &&
    p.items &&
    p.items.length > 0
  ) {
    const active = p.items.filter((item) => !item.dropped && item.label.trim());
    const batch: IuiCommitReverse[] = [];
    for (const item of active) {
      onGroupItemStatus?.(item.id, 'saving');
      try {
        const rowBeat: IuiBeat = {
          ...beat,
          payload: {
            ...p,
            title: item.label,
            assignee: item.assignee ?? p.assignee,
            due: item.due ?? p.due,
            libraryTaskId: item.libraryTaskId ?? p.libraryTaskId,
            category: item.category ?? p.category,
            write,
            items: undefined,
          },
        };
        const rowResult = await commitIuiBeat(rowBeat, {
          ...writes,
          onGroupItemStatus: undefined,
        });
        if (rowResult.ok && rowResult.reverse) {
          batch.push({ ...rowResult.reverse, itemId: item.id, label: item.label });
          onGroupItemStatus?.(item.id, 'done', rowResult.reverse.entityId);
        } else if (rowResult.ok) {
          onGroupItemStatus?.(item.id, 'done');
        } else {
          onGroupItemStatus?.(item.id, 'failed');
        }
      } catch (error) {
        console.warn('IUI batch create_task failed', item.label, error);
        onGroupItemStatus?.(item.id, 'failed');
      }
    }
    if (!batch.length) {
      return { ok: false, slot: 'title', reason: 'missing', ask: "Couldn't save — retry" };
    }
    reverse = {
      write,
      entityId: batch[batch.length - 1]!.entityId,
      beatId: beat.id,
      batch,
    };
    // Child commits already notified; one tour ping for the group.
    emitTourEvent('poppins_act_committed', { beatId: beat.id, write });
    return { ok: true, reverse };
  }

  if ((write === 'create_task' || write === 'create_homework') && (p.title || p.libraryTaskId)) {
    try {
      const resolved = resolvePoppinsChoreTitle(String(p.title ?? ''), {
        existingTasks: household.tasks.map((task) => ({
          title: task.title,
          status: task.status,
        })),
      });
      // A name the person gave (typed or "call it …") is kept as said — never swapped for a
      // catalog title.
      const namedByPerson = p.namedByPerson === true || (isHomeworkWrite && p.homeworkParsed === true);
      if (namedByPerson) {
        resolved.title = String(p.title ?? '');
        resolved.libraryTaskId = undefined;
      }
      // Homework never borrows a library chore (its title, and its repeat, were not said).
      const libraryId = isHomeworkWrite
        ? undefined
        : namedByPerson
          ? p.libraryTaskId
          : p.libraryTaskId || resolved.libraryTaskId;
      const library = libraryId
        ? allLibraryTasks().find((item) => item.id === libraryId)
        : undefined;

      // Direct: missing assignee/due from speech is unfilled — ask, don't invent.
      if (directMode) {
        if (!p.assignee?.trim() || slotFromModel(p, 'assignee')) {
          return {
            ok: false,
            slot: 'assignee',
            reason: 'missing',
            ask: 'Who should do this?',
          };
        }
        if (!p.due?.trim() || slotFromModel(p, 'due')) {
          return {
            ok: false,
            slot: 'due',
            reason: 'missing',
            ask: 'When is it due?',
          };
        }
      }

      const assignee =
        resolveSelfName(
          directMode ? String(p.assignee).trim() : p.assignee,
          currentMember?.name
        ) ||
        currentMember?.name ||
        household.members[0]?.name ||
        'Me';
      const dueChip = directMode ? String(p.due).trim() : p.due ?? 'Today';
      const occurrenceDate = occurrenceDateForDueLabel(dueChip);
      const dueLabel = dueLabelForDate(occurrenceDate);
      const [y, m, d] = occurrenceDate.split('-').map(Number);
      const occurrence = new Date(y, (m ?? 1) - 1, d ?? 1);
      const dueAt = dueAtForFrequency(
        'none',
        occurrence,
        householdDueTimeLocal(household, occurrence)
      )?.toISOString();
      const title = resolved.title || p.title;
      let created = null;
      const createOpts = {
        deferEffects: true as const,
        onDeferredNotify: (run: () => Promise<void>) => {
          deferredNotify = run;
        },
      };
      if (library) {
        created = await createTask(
          {
            ...buildLibraryAssignInput(
              library,
              assignee,
              // What the person said ("every day") wins over the catalog's usual rhythm.
              spokenFrequency(p.repeat) ?? library.defaultFrequency,
              occurrence,
              householdDueTimeLocal(household, occurrence)
            ),
            due: dueLabel,
            occurrenceDate,
            dueAt,
            proofRequired: isHomeworkWrite ? true : undefined,
          },
          createOpts
        );
      } else if (title && isHomeworkWrite) {
        const { resolveHomeworkSubject, formatHomeworkDescription } = await import(
          '@/lib/tasks/homework-subject'
        );
        const subject =
          p.homeworkSubject?.trim() ||
          resolveHomeworkSubject({ title, category: 'homework_education', description: '' }) ||
          undefined;
        created = await createTask(
          {
            title,
            category: 'homework_education',
            description: formatHomeworkDescription(subject),
            homeworkSubject: subject,
            assignee,
            due: dueLabel,
            dueAt,
            xp: 15,
            repeat: HOMEWORK_REPEATS.has(String(p.repeat)) ? (p.repeat as HouseholdTask['repeat']) : 'None',
            difficulty: 'medium',
            weight: 1,
            occurrenceDate,
            proofRequired: p.proofRequired === true,
          },
          createOpts
        );
      } else if (title) {
        created = await createTask(
          {
            title,
            category: p.category ?? p.selectedChipId ?? resolved.category ?? 'home_maintenance',
            assignee,
            due: dueLabel,
            dueAt,
            xp: 10,
            repeat: p.repeat === 'Daily' || p.repeat === 'Weekly' || p.repeat === 'Weekdays' ? p.repeat : 'None',
            difficulty: 'medium',
            weight: 1,
            occurrenceDate,
            proofRequired: p.proofRequired === true,
          },
          createOpts
        );
      }
      if (created) {
        wrote = true;
        reverse = { write, entityId: created.id, beatId: beat.id };
        onVoiceTaskCreated?.(created);
        if (deferredNotify) {
          const window = undoWindowMsForAssignee(undoWindowMs, assignee, currentMember);
          effectOutbox.enqueue(
            {
              id: `notify-${beat.id}`,
              beatId: beat.id,
              run: deferredNotify,
            },
            window
          );
        }
      }
    } catch (error) {
      console.warn('IUI create_task failed', error);
      throw error;
    }
  }

  if (write === 'create_event' && p.title) {
    const allDay = p.allDay === true || /\ball[\s-]?day\b/i.test(p.sourceUtterance ?? '');
    // Ask, don't guess: a calendar entry without a day (or a time, unless all-day) is not saved.
    if (!p.date?.trim() || (directMode && slotFromModel(p, 'date'))) {
      return { ok: false, slot: 'date', reason: 'missing', ask: 'What day?' };
    }
    if (!allDay && (!p.time?.trim() || (directMode && slotFromModel(p, 'time')))) {
      return { ok: false, slot: 'time', reason: 'missing', ask: 'What time?' };
    }
    const { buildStartsAtIso, formatStoredDateLabel } = await import('@/lib/calendar/event-date');
    const { formatTime12 } = await import('@/lib/poppins/when-parse');
    const dateKey = String(p.date);
    const time = allDay ? '' : String(p.time);
    const byName = (name?: string) =>
      name ? household.members.find((m) => m.name.trim().toLowerCase() === name.trim().toLowerCase()) : undefined;
    const responsible = byName(p.assignee) ?? currentMember ?? undefined;
    const attendees = [
      ...(p.withWho ?? []).map((name) => byName(name)?.id),
      byName(p.tellWho)?.id,
      responsible?.id,
    ].filter((id): id is string => Boolean(id));
    const created = await createEvent({
      title: p.title,
      date: formatStoredDateLabel(dateKey),
      dateKey,
      startsAt: buildStartsAtIso(dateKey, allDay ? '12:00' : formatTime12(time)),
      time: allDay ? 'All day' : formatTime12(time),
      location: p.location || '',
      responsible: responsible?.name ?? p.assignee ?? '',
      responsibleMemberId: responsible?.id ?? null,
      attendeeMemberIds: attendees.length > 1 ? Array.from(new Set(attendees)) : undefined,
      category: 'Appointment',
      remindMe: p.remind !== false && !allDay,
    });
    // The store answers null when this person may not add to the family calendar. Never
    // let that read as "All set".
    if (!created) {
      throw new CommitRefusedError(
        "You can't add to the family calendar yet. Ask a parent to turn on Calendar for you."
      );
    }
    const entityId = asId(created);
    wrote = true;
    if (entityId) reverse = { write, entityId };
    if ((created as { approvalStatus?: string }).approvalStatus === 'pending') {
      eventNote = `${p.title} · sent to a parent to approve`;
    }
    // "Add travel": a travel block ending when the event starts.
    if (p.addTravel && !allDay && entityId) {
      const { addMinutesToTime } = await import('@/lib/poppins/when-parse');
      const leave = addMinutesToTime(time, -30);
      await createEvent({
        title: `Travel to ${p.title}`,
        date: formatStoredDateLabel(dateKey),
        dateKey,
        startsAt: buildStartsAtIso(dateKey, formatTime12(leave)),
        time: formatTime12(leave),
        location: p.location || '',
        responsible: responsible?.name ?? '',
        responsibleMemberId: responsible?.id ?? null,
        category: 'Routine',
      }).catch(() => undefined);
    }
  }

  if (write === 'add_grocery' && p.groceryName) {
    const created = await addMissingGrocery({
      name: p.groceryName,
      category: p.aisle || (p.shoppingLane === 'clothing' ? 'Clothing' : undefined),
      categoryId: p.shoppingLane === 'clothing' ? 'clothing' : undefined,
    });
    const entityId = asId(created);
    wrote = true;
    if (entityId) reverse = { write, entityId };
  }

  if (write === 'clear_grocery') {
    const grocerySnapshot = (household.groceries ?? []).map((item) => ({
      name: item.name,
      category: item.category,
      categoryId: item.categoryId,
      quantity: item.quantity != null ? String(item.quantity) : undefined,
    }));
    await clearGroceryList?.();
    wrote = true;
    reverse = {
      write,
      entityId: 'grocery-list',
      beatId: beat.id,
      grocerySnapshot,
    };
  }

  if (write === 'complete_task') {
    const prior =
      (p.taskId ? household.tasks.find((item) => item.id === p.taskId) : undefined) ??
      household.tasks.find(
        (item) =>
          p.title &&
          item.status !== 'Completed' &&
          item.title.toLowerCase().includes(p.title.toLowerCase())
      ) ??
      (await findSpokenHomework(p, household.tasks, currentMember?.name));
    if (prior) {
      const result = (await completeTask(prior.id)) as { needsProof?: boolean } | null | undefined;
      if (result == null) {
        // Only the person it's assigned to can finish it (and never twice).
        throw new CommitRefusedError(
          currentMember && !prior.assignee?.toLowerCase().includes(currentMember.name.toLowerCase())
            ? `Only ${prior.assignee} can mark “${prior.title}” done.`
            : `“${prior.title}” couldn't be marked done.`
        );
      }
      wrote = true;
      reverse = { write, entityId: prior.id, taskSnapshot: { ...prior } };
      if (result.needsProof) {
        writes.openProof?.(prior.id);
        eventNote = `${prior.title} · take a photo to finish`;
      }
    }
  }

  if (write === 'update_task' && p.taskId) {
    const task = household.tasks.find((item) => item.id === p.taskId);
    if (!task) throw new CommitRefusedError('That task is gone — it may have been finished or removed.');
    const next: HouseholdTask = { ...task };
    if (p.change === 'rename' && p.changeTo?.trim()) next.title = p.changeTo.trim();
    if (p.change === 'reassign' && p.changeTo?.trim()) {
      const wanted = (resolveSelfName(p.changeTo.trim(), currentMember?.name) ?? '').toLowerCase();
      const member = household.members.find((m) => m.name.toLowerCase() === wanted);
      if (!member) throw new CommitRefusedError(`${p.changeTo} isn't in this household.`);
      next.assignee = member.name;
      next.assignees = undefined;
      next.shares = undefined;
    }
    if (p.change === 'move' && p.changeTo?.trim()) {
      const occurrenceDate = occurrenceDateForDueLabel(p.changeTo.trim());
      const [y, m, d] = occurrenceDate.split('-').map(Number);
      const day = new Date(y!, (m ?? 1) - 1, d ?? 1);
      const dueAt = dueAtForFrequency('none', day, householdDueTimeLocal(household, day))?.toISOString();
      next.occurrenceDate = occurrenceDate;
      next.due = dueLabelForDate(occurrenceDate);
      if (dueAt) next.dueAt = dueAt;
      if (task.status === 'Overdue' || task.status === 'Expired' || task.status === 'Missed') {
        next.status = 'Pending' as HouseholdTask['status'];
      }
    }
    if (!p.change) {
      // A model update without a named change: title / assignee as given.
      next.title = p.title || task.title;
      next.assignee = resolveSelfName(p.assignee, currentMember?.name) || task.assignee;
    }
    await updateTask(next);
    wrote = true;
    reverse = { write, entityId: task.id, taskSnapshot: { ...task } };
    eventNote =
      p.change === 'move'
        ? `Now due ${next.due}`
        : p.change === 'reassign'
          ? `Now ${next.assignee}'s`
          : p.change === 'rename'
            ? `Renamed ${next.title}`
            : undefined;
  }

  if (write === 'delete_task' && p.taskId) {
    const task = household.tasks.find((item) => item.id === p.taskId);
    if (!task) throw new CommitRefusedError('That task is already gone.');
    if (writes.cancelTask) {
      // Only this occurrence: a repeating chore keeps its other days.
      await writes.cancelTask(task.id, 'this');
    } else {
      await updateTask({ ...task, status: 'Cancelled' as HouseholdTask['status'] });
    }
    wrote = true;
    reverse = { write, entityId: task.id, taskSnapshot: { ...task } };
    eventNote = task.repeat && task.repeat !== 'None' ? `Removed ${task.due || 'this one'} · the rest stay` : 'Deleted';
  }

  if (write === 'delete_event' && p.eventId) {
    const event = household.events.find((item) => item.id === p.eventId);
    if (!event) throw new CommitRefusedError('That event is already gone.');
    if (!writes.deleteEvent) throw new CommitRefusedError("Events can't be removed from here yet.");
    await writes.deleteEvent(event.id);
    wrote = true;
    reverse = { write, entityId: event.id, eventSnapshot: { ...event } };
    eventNote = 'Removed from the calendar';
  }

  if (write === 'claim_reward' && p.rewardName) {
    const reward = household.rewards?.find(
      (item) => item.title.toLowerCase() === p.rewardName!.toLowerCase()
    );
    if (reward) {
      await claimReward(reward.id);
      wrote = true;
      // No reliable unclaim — omit reverse so Undo is not offered (audit IUI P1).
    }
  }

  if (write === 'upsert_place' && (p.placeName || p.title)) {
    const name = String(p.placeName ?? p.title ?? 'Place').trim();
    const kindRaw = String(p.placeKind ?? 'custom').toLowerCase();
    const allowed = new Set([
      'home',
      'work',
      'school',
      'shop',
      'practice',
      'family',
      'cafe',
      'pickup',
      'clothing',
      'custom',
    ]);
    const kind = (allowed.has(kindRaw) ? kindRaw : 'custom') as import('@/types/orbit').SavedPlaceKind;
    const address = String(p.placeAddress ?? p.location ?? '').trim();
    const id = `place-${Date.now().toString(36)}`;
    const place = {
      id,
      name,
      kind,
      address: address || name,
      placeQuery: address || name,
    };
    writes.upsertSavedPlace?.(place);
    wrote = true;
    reverse = { write, entityId: id };
  }

  if (write === 'grant_allowance' && p.allowanceMemberName && p.allowanceAmountLabel) {
    const member =
      household.members.find((m) => m.id === p.allowanceMemberId) ??
      household.members.find(
        (m) => m.name.toLowerCase() === p.allowanceMemberName!.trim().toLowerCase()
      );
    if (member && writes.grantAllowance) {
      const grant = await writes.grantAllowance({
        memberId: member.id,
        memberName: member.name,
        amountLabel: p.allowanceAmountLabel,
        amountXp: p.allowanceAmountXp,
        note: p.allowanceNote,
      });
      if (grant) {
        wrote = true;
        reverse = { write, entityId: grant.id };
      }
    }
  }

  if (write === 'create_itinerary_stop') {
    const { mapStopKindToStore } = await import('@/lib/itinerary/itinerary-intent');
    const { formatTime12 } = await import('@/lib/poppins/when-parse');
    const stops = (p.stops ?? []).map((stop, index) => {
      const kindRaw = String(stop.kind ?? stop.category ?? 'other');
      const kind = mapStopKindToStore(
        kindRaw as
          | 'shop'
          | 'school'
          | 'work'
          | 'gym'
          | 'appointment'
          | 'other'
          | 'practice'
          | 'pickup'
          | 'home'
      );
      return {
        label: stop.label,
        kind,
        sortOrder: index,
        address: stop.address,
        placeQuery: stop.placeQuery ?? stop.label,
        // Stored the way the Plan tab shows times.
        time: stop.time && /^\d{2}:\d{2}$/.test(stop.time) ? formatTime12(stop.time) : stop.time,
        savedPlaceId: stop.savedPlaceId,
        notes: stop.note && !stop.note.includes('saved place') ? stop.note : undefined,
      };
    });
    const fallbackLabel = p.itineraryTitle ?? 'Trip';
    const created = await createItinerary({
      title: p.itineraryTitle ?? stops[0]?.label ?? fallbackLabel,
      date: p.date ? String(p.date) : formatLocalDate(new Date()),
      suggestedByPoppins: true,
      stops: stops.length
        ? stops
        : [
            {
              label: fallbackLabel,
              kind: 'shop' as const,
              sortOrder: 0,
            },
          ],
    });
    const entityId = asId(created);
    wrote = true;
    // No deleteItinerary in store yet — omit reverse so Undo is honest (audit IUI P1).
    void entityId;
  }

  if (write === 'advance_itinerary' && p.itineraryId) {
    const trip = household.itineraries?.find((item) => item.id === p.itineraryId);
    const next = trip?.stops.find((s) => s.status === 'active') ?? trip?.stops[0];
    if (next) {
      await advanceItineraryStop(p.itineraryId, next.id);
      wrote = true;
      // No rewindItineraryStop in store yet — omit reverse.
    }
  }

  if (wrote) {
    await notifyActCommitted(
      beat.id,
      write === 'none' ? undefined : write,
      beat.payload.actMode
    );
    emitTourEvent('poppins_act_committed', { beatId: beat.id, write });
    emitTourEvent('poppins_spoke', { beatId: beat.id, write, phase: 'committed' });
    return eventNote ? { ok: true, reverse, note: eventNote } : { ok: true, reverse };
  }

  // Write beat that did not land — never settle as "All set" (audit IUI P1).
  if (write !== 'none') {
    return {
      ok: false,
      slot: write,
      reason: 'missing',
      ask: "I couldn't do that — check the name and try again.",
    };
  }
  return { ok: true, reverse };
}
