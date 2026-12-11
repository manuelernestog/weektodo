import { commands } from '$lib/commands';
import { getDaysInRange, todayDateKey } from '$lib/domain/dates';
import { computeReminderEpochMs } from '$lib/domain/notifications';
import { expandRecurrenceInRange, makeVirtualTaskId } from '$lib/domain/recurrence';
import type { RecurrenceRule, Space, Task, TaskList } from '$lib/domain/types';
import { i18n } from '$lib/i18n';
import {
	buildTitleMaps,
	clampDateRange,
	findListIdByRef,
	findSpaceIdByRef,
	makeVirtualSubId,
	mapScheduledTaskItem,
	recordTaskTitles
} from './context-utils';
import type { AiDaySummary, AiDayTaskItem } from './types';

export interface AiListSummary {
	id: string;
	title: string;
	spaceId: string | null;
	taskCount: number;
	tasks: {
		id: string;
		title: string;
		completed: boolean;
		durationMinutes: number | null;
		notes: string | null;
		subtasks: { id: string; title: string; completed: boolean }[];
	}[];
}

export interface AiListIndexItem {
	id: string;
	title: string;
	spaceId: string | null;
	pendingCount: number;
	completedCount: number;
}

export async function queryScheduleRange(
	rawStartDate: string,
	rawEndDate: string,
	options?: {
		preloadedRules?: RecurrenceRule[];
		preloadedLists?: TaskList[];
		preloadedSpaces?: Space[];
		noHourLabel?: string | null;
	}
): Promise<{
	startDate: string;
	endDate: string;
	days: AiDaySummary[];
	titles: Record<string, string>;
}> {
	const { startDate, endDate } = clampDateRange(rawStartDate, rawEndDate);
	const [realTasks, rules, allLists, spaces] = await Promise.all([
		commands.listWeekTasks(startDate, endDate),
		options?.preloadedRules ? Promise.resolve(options.preloadedRules) : commands.listRecurrenceRules(),
		options?.preloadedLists ? Promise.resolve(options.preloadedLists) : commands.listAllLists(),
		options?.preloadedSpaces ? Promise.resolve(options.preloadedSpaces) : commands.listSpaces()
	]);
	const { listTitleById, spaceTitleById } = buildTitleMaps(allLists, spaces);

	const materializedKeys = new Set<string>();
	const visibleRootIds = new Set<string>();
	const visibleReal: Task[] = [];

	for (const task of realTasks) {
		if (task.parentId === null) {
			if (task.recurrenceId && task.occurrenceDate) {
				materializedKeys.add(`${task.recurrenceId}:${task.occurrenceDate}`);
			}
			if (!task.isSkipped) {
				visibleRootIds.add(task.id);
				visibleReal.push(task);
			}
		}
	}
	for (const task of realTasks) {
		if (task.parentId !== null && visibleRootIds.has(task.parentId)) {
			visibleReal.push(task);
		}
	}

	const virtualTasks: Task[] = [];
	for (const rule of rules) {
		if (rule.deletedAt !== null) continue;
		const dates = expandRecurrenceInRange(rule, startDate, endDate);
		for (const dateKey of dates) {
			if (materializedKeys.has(`${rule.id}:${dateKey}`)) continue;
			const virtualId = makeVirtualTaskId(rule.id, dateKey);
			const reminderAt =
				rule.startMinute !== null && rule.reminderOffsetMinutes !== null
					? computeReminderEpochMs(dateKey, rule.startMinute - rule.reminderOffsetMinutes)
					: null;
			virtualTasks.push({
				id: virtualId,
				kind: rule.kind === 'event' ? 'event' : 'task',
				parentId: null,
				title: rule.title,
				notes: rule.notes,
				completed: false,
				completedAt: null,
				scheduledDate: dateKey,
				startMinute: rule.startMinute,
				durationMinutes: rule.durationMinutes,
				color: rule.color,
				reminderAt,
				listId: null,
				linkedListId: rule.linkedListId,
				linkedSpaceId: rule.linkedSpaceId,
				recurrenceId: rule.id,
				occurrenceDate: dateKey,
				isSkipped: false,
				sortOrder: 900_000,
				updatedAt: rule.updatedAt,
				deletedAt: null
			});

			rule.subtaskTemplates.forEach((subTitle, idx) => {
				virtualTasks.push({
					id: makeVirtualSubId(rule.id, dateKey, idx),
					kind: 'task',
					parentId: virtualId,
					title: subTitle,
					notes: null,
					completed: false,
					completedAt: null,
					scheduledDate: null,
					startMinute: null,
					durationMinutes: null,
					color: null,
					reminderAt: null,
					listId: null,
					linkedListId: null,
					linkedSpaceId: null,
					recurrenceId: null,
					occurrenceDate: null,
					isSkipped: false,
					sortOrder: (idx + 1) * 1000,
					updatedAt: rule.updatedAt,
					deletedAt: null
				});
			});
		}
	}

	const allTasks = [...visibleReal, ...virtualTasks];
	const titles: Record<string, string> = {};
	recordTaskTitles(allTasks, titles);

	const rootTasks = allTasks.filter((t) => t.parentId === null);
	const subtasksByParent = new Map<string, Task[]>();
	for (const t of allTasks) {
		if (t.parentId !== null) {
			const bucket = subtasksByParent.get(t.parentId);
			if (bucket) bucket.push(t);
			else subtasksByParent.set(t.parentId, [t]);
		}
	}

	const noHourLabel = options?.noHourLabel ?? null;
	const dayInfos = getDaysInRange(startDate, endDate, i18n.locale);
	const days: AiDaySummary[] = dayInfos.map((d) => {
		const dayTasks = rootTasks
			.filter((task) => task.scheduledDate === d.dateKey)
			.map((task) =>
				mapScheduledTaskItem(
					task,
					subtasksByParent.get(task.id) ?? [],
					noHourLabel,
					listTitleById,
					spaceTitleById
				)
			);
		return {
			date: d.dateKey,
			label: `${d.weekdayLabel} ${d.dayNumber}`,
			isToday: d.isToday,
			taskCount: dayTasks.length,
			tasks: dayTasks
		};
	});

	return { startDate, endDate, days, titles };
}

export async function queryOverdueTasks(
	today = todayDateKey(),
	preloadedLists?: TaskList[],
	preloadedSpaces?: Space[]
): Promise<{
	count: number;
	tasks: (AiDayTaskItem & { scheduledDate: string })[];
	titles: Record<string, string>;
}> {
	const [raw, allLists, spaces] = await Promise.all([
		commands.listOverdueTasks(today),
		preloadedLists ? Promise.resolve(preloadedLists) : commands.listAllLists(),
		preloadedSpaces ? Promise.resolve(preloadedSpaces) : commands.listSpaces()
	]);
	const { listTitleById, spaceTitleById } = buildTitleMaps(allLists, spaces);
	const pendingRoots = raw.filter(
		(t) =>
			t.parentId === null &&
			t.kind !== 'event' &&
			!t.completed &&
			!t.isSkipped &&
			t.scheduledDate !== null
	);
	const pendingIds = new Set(pendingRoots.map((t) => t.id));
	const subtasksByParent = new Map<string, Task[]>();
	for (const t of raw) {
		if (t.parentId !== null && pendingIds.has(t.parentId)) {
			const bucket = subtasksByParent.get(t.parentId);
			if (bucket) bucket.push(t);
			else subtasksByParent.set(t.parentId, [t]);
		}
	}

	const titles: Record<string, string> = {};
	recordTaskTitles(pendingRoots, titles);
	for (const list of subtasksByParent.values()) recordTaskTitles(list, titles);

	const tasks = pendingRoots.map((task) => ({
		...mapScheduledTaskItem(
			task,
			subtasksByParent.get(task.id) ?? [],
			null,
			listTitleById,
			spaceTitleById
		),
		scheduledDate: task.scheduledDate as string
	}));

	return { count: tasks.length, tasks, titles };
}

export function buildListsOverview(
	allLists: TaskList[],
	allListTasks: Task[],
	includeCompleted = true
): { lists: AiListSummary[]; titles: Record<string, string> } {
	const titles: Record<string, string> = {};
	for (const l of allLists) titles[l.id] = l.title;
	recordTaskTitles(allListTasks, titles);

	const rootListTasks = allListTasks.filter(
		(t) => t.parentId === null && (includeCompleted || !t.completed)
	);
	const subtasksByParent = new Map<string, Task[]>();
	for (const t of allListTasks) {
		if (t.parentId !== null) {
			const bucket = subtasksByParent.get(t.parentId);
			if (bucket) bucket.push(t);
			else subtasksByParent.set(t.parentId, [t]);
		}
	}

	const lists: AiListSummary[] = allLists.map((l) => {
		const tasks = rootListTasks
			.filter((t) => t.listId === l.id)
			.map((t) => ({
				id: t.id,
				title: t.title,
				completed: t.completed,
				durationMinutes: t.durationMinutes,
				notes: t.notes,
				subtasks: (subtasksByParent.get(t.id) ?? []).map((sub) => ({
					id: sub.id,
					title: sub.title,
					completed: sub.completed
				}))
			}));
		return {
			id: l.id,
			title: l.title,
			spaceId: l.spaceId,
			taskCount: tasks.length,
			tasks
		};
	});

	return { lists, titles };
}

export function buildListsIndex(
	allLists: TaskList[],
	allListTasks: Task[]
): { lists: AiListIndexItem[]; titles: Record<string, string> } {
	const titles: Record<string, string> = {};
	for (const l of allLists) titles[l.id] = l.title;

	const counts = new Map<string, { pending: number; completed: number }>();
	for (const t of allListTasks) {
		if (t.parentId !== null || !t.listId) continue;
		let entry = counts.get(t.listId);
		if (!entry) {
			entry = { pending: 0, completed: 0 };
			counts.set(t.listId, entry);
		}
		if (t.completed) entry.completed++;
		else entry.pending++;
	}

	const lists: AiListIndexItem[] = allLists.map((l) => {
		const c = counts.get(l.id) ?? { pending: 0, completed: 0 };
		return {
			id: l.id,
			title: l.title,
			spaceId: l.spaceId,
			pendingCount: c.pending,
			completedCount: c.completed
		};
	});

	return { lists, titles };
}

export async function queryListTasks(options: {
	listId?: string | null;
	listTitle?: string | null;
	spaceId?: string | null;
	spaceTitle?: string | null;
	includeCompleted?: boolean;
	preloadedLists?: TaskList[];
	preloadedSpaces?: Space[];
}): Promise<{
	lists: AiListSummary[];
	titles: Record<string, string>;
}> {
	const [allLists, spaces] = await Promise.all([
		options.preloadedLists ? Promise.resolve(options.preloadedLists) : commands.listAllLists(),
		options.preloadedSpaces ? Promise.resolve(options.preloadedSpaces) : commands.listSpaces()
	]);
	let targetLists = allLists;

	if (options.listId || options.listTitle) {
		const resolvedListId = findListIdByRef(allLists, options.listId, options.listTitle);
		targetLists = resolvedListId ? allLists.filter((l) => l.id === resolvedListId) : [];
	} else if (options.spaceId || options.spaceTitle) {
		const resolvedSpaceId = findSpaceIdByRef(spaces, options.spaceId, options.spaceTitle);
		targetLists = resolvedSpaceId ? allLists.filter((l) => l.spaceId === resolvedSpaceId) : [];
	}

	const tasks =
		targetLists.length > 0 ? await commands.listTasksForLists(targetLists.map((l) => l.id)) : [];
	return buildListsOverview(targetLists, tasks, Boolean(options.includeCompleted));
}
