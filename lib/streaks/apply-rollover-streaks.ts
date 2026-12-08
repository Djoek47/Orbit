/**
 * Which days to close on each member's streak, and how each went.
 *
 * At catch-up (app open, back to the foreground) every phone looks at the days since the
 * member's streak was last checked, classifies them from the household's tasks, and sends
 * them to the server (`streak_sync`). Days already checked are ignored there, so it doesn't
 * matter how many phones send the same day.
 */
import { classifyDay, type QualifyingOccurrence } from '@/lib/scoring/classify-day';
import { addLocalDays } from '@/lib/streaks/local-date';
import type { StreakDayReport } from '@/lib/streaks/natural-streak';
import { isExpiredStatus } from '@/lib/tasks/recurring';
import { taskMatchesAssignee } from '@/lib/tasks/split-assign';
import type { HouseholdMember, HouseholdTask } from '@/types/orbit';

function occurrenceStatus(task: HouseholdTask): QualifyingOccurrence['status'] {
  if (task.status === 'Completed') return 'completed';
  if (isExpiredStatus(task.status)) return 'expired';
  if (task.status === 'Overdue') return 'late';
  return 'pending';
}

/** How one member's day went: complete, missed, neutral (no daily jobs) or recess. */
export function classifyMemberDay(input: {
  member: Pick<HouseholdMember, 'name'>;
  tasks: HouseholdTask[];
  localDate: string;
  onRecess?: boolean;
}): StreakDayReport['dayClass'] {
  const { member, localDate } = input;
  const dayTasks = input.tasks.filter(
    (task) =>
      taskMatchesAssignee(task, member.name) &&
      (task.occurrenceDate === localDate ||
        (!task.occurrenceDate &&
          ((task.expiredAt && task.expiredAt.slice(0, 10) === localDate) ||
            (task.completedAt && task.completedAt.slice(0, 10) === localDate))))
  );
  return classifyDay({
    onRecess: input.onRecess,
    occurrences: dayTasks.map((task) => ({
      status: occurrenceStatus(task),
      frequency: task.repeat,
      repeat: task.repeat,
      tracking: task.tracking,
      category: task.category,
      onRecess: input.onRecess,
    })),
  });
}

/**
 * The finished days to send for a member: from the day after their streak was last checked
 * up to yesterday (at most 14). A member never checked before sends only yesterday, so the
 * first run never replays old history over the streak they already have.
 */
export function streakDaysToClose(input: {
  member: HouseholdMember;
  tasks: HouseholdTask[];
  yesterday: string;
  isOnRecess?: (localDate: string) => boolean;
}): StreakDayReport[] {
  const checked = input.member.streakState?.checkedThrough ?? null;
  if (checked && checked >= input.yesterday) return [];
  const earliest = addLocalDays(input.yesterday, -13);
  let day = checked ? addLocalDays(checked, 1) : input.yesterday;
  if (day < earliest) day = earliest;
  const days: StreakDayReport[] = [];
  while (day <= input.yesterday) {
    days.push({
      day,
      dayClass: classifyMemberDay({
        member: input.member,
        tasks: input.tasks,
        localDate: day,
        onRecess: input.isOnRecess?.(day),
      }),
    });
    day = addLocalDays(day, 1);
  }
  return days;
}
