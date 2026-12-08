import { commands } from '$lib/commands';
import {
	addDays,
	formatMinutes,
	formatMonthYear,
	getDaysInRange,
	getWeekQueryBounds,
	parseDateKey,
	todayDateKey
} from '$lib/domain/dates';
import { computeReminderEpochMs } from '$lib/domain/notifications';
import { expandRecurrenceInRange, makeVirtualTaskId } from '$lib/domain/recurrence';
import type { RecurrenceRule, Space, Task, TaskList } from '$lib/domain/types';
import { i18n, t } from '$lib/i18n';
import { plannerStore } from '$lib/stores/planner.svelte';
import { uiStore } from '$lib/stores/ui.svelte';
import type {
	AiBehaviorConfig,
	AiContextQuery,
	AiDaySummary,
	AiDayTaskItem
} from './types';
import {
	analyzeScheduleRange,
	defaultAiBehavior,
	getCurrentMinuteOfDay
} from './schedule-analysis';

export type { AiDaySummary, AiDayTaskItem };

const MAX_QUERY_RANGE_DAYS = 62;
const VIRTUAL_SUB_PREFIX = 'virtualsub:';

export interface AiPreloadedMetadata {
	spaces?: Space[];
	allLists?: TaskList[];
	rules?: RecurrenceRule[];
}

function compactForJson(value: unknown): unknown {
	if (Array.isArray(value)) {
		return value.map(compactForJson);
	}
	if (value && typeof value === 'object') {
		const out: Record<string, unknown> = {};
		for (const [key, entry] of Object.entries(value)) {
			if (entry === null || entry === undefined) continue;
			if (key === 'subtasks' && Array.isArray(entry) && entry.length === 0) continue;
			out[key] = compactForJson(entry);
		}
		return out;
	}
	return value;
}

function stringifyCompactJson(value: unknown): string {
	return JSON.stringify(compactForJson(value));
}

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

export function isValidDateKey(value: unknown): value is string {
	return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function clampDateRange(startDate: string, endDate: string): { startDate: string; endDate: string } {
	let start = startDate;
	let end = endDate;
	if (end < start) {
		[start, end] = [end, start];
	}
	const startMs = parseDateKey(start).getTime();
	const endMs = parseDateKey(end).getTime();
	const diffDays = Math.round((endMs - startMs) / 86_400_000) + 1;
	if (diffDays > MAX_QUERY_RANGE_DAYS) {
		end = addDays(start, MAX_QUERY_RANGE_DAYS - 1);
	}
	return { startDate: start, endDate: end };
}

function makeVirtualSubId(ruleId: string, occurrenceDate: string, index: number): string {
	return `${VIRTUAL_SUB_PREFIX}${ruleId}:${occurrenceDate}:${index}`;
}

function recordTaskTitles(tasks: Task[], titles: Record<string, string>) {
	for (const task of tasks) {
		if (task.id && task.title) {
			titles[task.id] = task.title;
		}
	}
}

function buildTitleMaps(lists: TaskList[], spaces: Space[]) {
	return {
		listTitleById: new Map(lists.map((l) => [l.id, l.title])),
		spaceTitleById: new Map(spaces.map((s) => [s.id, s.title]))
	};
}

export function findListIdByRef(
	lists: TaskList[],
	rawId?: string | null,
	rawTitle?: string | null,
	createdByTitle?: Map<string, string>,
	fallbackCreatedId?: string | null
): string | null {
	if (rawId) {
		const byId = lists.find((l) => l.id === rawId);
		if (byId) return byId.id;
	}
	for (const candidate of [rawTitle, rawId]) {
		const key = candidate?.trim().toLowerCase();
		if (!key) continue;
		const createdMatch = createdByTitle?.get(key);
		if (createdMatch) return createdMatch;
		const existingMatch = lists.find((l) => l.title.trim().toLowerCase() === key);
		if (existingMatch) return existingMatch.id;
	}
	if (fallbackCreatedId && (rawTitle || rawId)) {
		return fallbackCreatedId;
	}
	return null;
}

export function findSpaceIdByRef(
	spaces: Space[],
	rawId?: string | null,
	rawTitle?: string | null,
	createdByTitle?: Map<string, string>
): string | null {
	if (rawId) {
		const byId = spaces.find((s) => s.id === rawId);
		if (byId) return byId.id;
	}
	for (const candidate of [rawTitle, rawId]) {
		const key = candidate?.trim().toLowerCase();
		if (!key) continue;
		const createdMatch = createdByTitle?.get(key);
		if (createdMatch) return createdMatch;
		const match = spaces.find((s) => s.title.trim().toLowerCase() === key);
		if (match) return match.id;
	}
	return null;
}

export function resolveReminderInput(params: {
	reminderMinute?: number | null;
	reminderOffsetMinutes?: number | null;
	scheduledDate?: string | null;
	startMinute?: number | null;
}): {
	reminderAt?: number | null;
	reminderOffsetMinutes?: number | null;
} {
	const { reminderMinute, reminderOffsetMinutes, scheduledDate, startMinute } = params;

	let resolvedMinute: number | null = null;
	let resolvedOffset: number | null = null;

	if (typeof reminderMinute === 'number' && Number.isFinite(reminderMinute)) {
		resolvedMinute = Math.max(0, Math.min(1439, Math.round(reminderMinute)));
		if (typeof startMinute === 'number') {
			resolvedOffset = Math.max(0, startMinute - resolvedMinute);
		}
	} else if (typeof reminderOffsetMinutes === 'number' && reminderOffsetMinutes >= 0) {
		resolvedOffset = Math.round(reminderOffsetMinutes);
		if (typeof startMinute === 'number') {
			resolvedMinute = Math.max(0, Math.min(1439, startMinute - resolvedOffset));
		}
	} else if (reminderMinute === null || reminderOffsetMinutes === null) {
		return { reminderAt: null, reminderOffsetMinutes: null };
	}

	if (resolvedMinute === null && resolvedOffset === null) {
		return {};
	}
	if (resolvedMinute !== null && !scheduledDate) {
		throw new Error(t('aiErrorReminderRequiresDay'));
	}
	return {
		reminderAt:
			resolvedMinute !== null && scheduledDate
				? computeReminderEpochMs(scheduledDate, resolvedMinute)
				: undefined,
		reminderOffsetMinutes: resolvedOffset
	};
}

function mapScheduledTaskItem(
	task: Task,
	subtasks: Task[],
	noHourLabel: string | null,
	listTitleById: Map<string, string>,
	spaceTitleById: Map<string, string>
): AiDayTaskItem {
	let reminderMinute: number | null = null;
	if (task.reminderAt !== null) {
		const d = new Date(task.reminderAt);
		reminderMinute = d.getHours() * 60 + d.getMinutes();
	}
	return {
		id: task.id,
		kind: task.kind,
		title: task.title,
		completed: task.completed,
		hasSpecificTime: task.startMinute !== null,
		time:
			task.startMinute !== null ? formatMinutes(task.startMinute, uiStore.timeFormat) : noHourLabel,
		startMinute: task.startMinute,
		durationMinutes: task.durationMinutes,
		reminderMinute,
		reminderTime:
			reminderMinute !== null ? formatMinutes(reminderMinute, uiStore.timeFormat) : null,
		notes: task.notes,
		linkedListId: task.linkedListId,
		linkedListTitle: task.linkedListId ? (listTitleById.get(task.linkedListId) ?? null) : null,
		linkedSpaceId: task.linkedSpaceId,
		linkedSpaceTitle: task.linkedSpaceId ? (spaceTitleById.get(task.linkedSpaceId) ?? null) : null,
		isRecurring: Boolean(task.recurrenceId),
		subtasks: subtasks.map((sub) => ({
			id: sub.id,
			title: sub.title,
			completed: sub.completed
		}))
	};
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
			if (bucket) {
				bucket.push(t);
			} else {
				subtasksByParent.set(t.parentId, [t]);
			}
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
			if (bucket) {
				bucket.push(t);
			} else {
				subtasksByParent.set(t.parentId, [t]);
			}
		}
	}

	const titles: Record<string, string> = {};
	recordTaskTitles(pendingRoots, titles);
	for (const list of subtasksByParent.values()) {
		recordTaskTitles(list, titles);
	}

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
			if (bucket) {
				bucket.push(t);
			} else {
				subtasksByParent.set(t.parentId, [t]);
			}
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
		if (t.completed) {
			entry.completed++;
		} else {
			entry.pending++;
		}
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

function formatMonthBounds(year: number, monthIndex: number): { startDate: string; endDate: string } {
	const lastDay = new Date(year, monthIndex + 1, 0, 12).getDate();
	const mm = String(monthIndex + 1).padStart(2, '0');
	return {
		startDate: `${year}-${mm}-01`,
		endDate: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`
	};
}

function collectSpaceTitles(spaces: Space[], titles: Record<string, string>) {
	for (const s of spaces) {
		titles[s.id] = s.title;
	}
}

export async function buildFullPlannerContext(behavior?: AiBehaviorConfig): Promise<{
	contextJson: string;
	titles: Record<string, string>;
	upcomingDays: AiDaySummary[];
	preloaded: Required<AiPreloadedMetadata>;
}> {
	const today = todayDateKey();
	const nowMinute = getCurrentMinuteOfDay();
	const effectiveBehavior = behavior ?? defaultAiBehavior();

	const currentWeekBounds = getWeekQueryBounds(today, uiStore.weekStartsOn);
	const windowStart = currentWeekBounds.startDate;
	const windowEnd = addDays(windowStart, 13);
	const viewingBounds = getWeekQueryBounds(plannerStore.anchorDate, uiStore.weekStartsOn);

	const [spaces, allLists, rules] = await Promise.all([
		commands.listSpaces(),
		commands.listAllLists(),
		commands.listRecurrenceRules()
	]);

	const viewingOutsideWindow =
		viewingBounds.endDate < windowStart || viewingBounds.startDate > windowEnd;

	const [allListTasks, upcomingSchedule, overdueCount, activeViewWeek] = await Promise.all([
		commands.listTasksForLists(allLists.map((l) => l.id)),
		queryScheduleRange(windowStart, windowEnd, {
			preloadedRules: rules,
			preloadedLists: allLists,
			preloadedSpaces: spaces
		}),
		commands.countOverdueTasks(today),
		viewingOutsideWindow
			? queryScheduleRange(viewingBounds.startDate, viewingBounds.endDate, {
					preloadedRules: rules,
					preloadedLists: allLists,
					preloadedSpaces: spaces
				})
			: Promise.resolve(null)
	]);

	const listsIndex = buildListsIndex(allLists, allListTasks);
	const titles: Record<string, string> = {
		...upcomingSchedule.titles,
		...listsIndex.titles
	};
	collectSpaceTitles(spaces, titles);

	const todayDate = parseDateKey(today);
	const currentYear = todayDate.getFullYear();
	const currentMonthIndex = todayDate.getMonth();
	const nextMonthDate = new Date(currentYear, currentMonthIndex + 1, 1, 12, 0, 0, 0);
	const currentMonthBounds = formatMonthBounds(currentYear, currentMonthIndex);
	const nextMonthBounds = formatMonthBounds(nextMonthDate.getFullYear(), nextMonthDate.getMonth());

	const upcomingAnalyzed = analyzeScheduleRange(upcomingSchedule.days, effectiveBehavior, {
		todayKey: today,
		nowMinute,
		timeFormat: uiStore.timeFormat
	});
	const activeViewAnalyzed = activeViewWeek
		? analyzeScheduleRange(activeViewWeek.days, effectiveBehavior, {
				todayKey: today,
				nowMinute,
				timeFormat: uiStore.timeFormat
			})
		: null;

	const payload: Record<string, unknown> = {
		today,
		currentTimeMinute: nowMinute,
		currentTime: formatMinutes(nowMinute, uiStore.timeFormat),
		weekStartsOn: uiStore.weekStartsOn,
		planningConfig: {
			planStartHour: effectiveBehavior.planStartHour,
			planEndHour: effectiveBehavior.planEndHour,
			activeDays: effectiveBehavior.activeDays,
			defaultDurationMinutes: effectiveBehavior.defaultDurationMinutes,
			bufferMinutes: effectiveBehavior.bufferMinutes,
			maxDailyHours: effectiveBehavior.maxDailyHours
		},
		calendar: {
			today,
			currentWeek: currentWeekBounds,
			nextWeek: {
				startDate: addDays(windowStart, 7),
				endDate: windowEnd
			},
			currentMonth: {
				label: formatMonthYear(currentYear, currentMonthIndex, i18n.locale),
				...currentMonthBounds
			},
			nextMonth: {
				label: formatMonthYear(nextMonthDate.getFullYear(), nextMonthDate.getMonth(), i18n.locale),
				...nextMonthBounds
			}
		},
		activeView: {
			viewingWeekStart: viewingBounds.startDate,
			viewingWeekEnd: viewingBounds.endDate,
			activeSpaceId: uiStore.activeSpaceId,
			layoutMode: uiStore.layoutMode
		},
		upcomingDays: {
			startDate: upcomingSchedule.startDate,
			endDate: upcomingSchedule.endDate,
			totals: upcomingAnalyzed.totals,
			days: upcomingAnalyzed.days
		},
		overdueCount,
		spaces: spaces.map((s) => ({ id: s.id, title: s.title })),
		lists: listsIndex.lists
	};

	if (activeViewWeek && activeViewAnalyzed) {
		Object.assign(titles, activeViewWeek.titles);
		payload.activeViewWeek = {
			startDate: activeViewWeek.startDate,
			endDate: activeViewWeek.endDate,
			totals: activeViewAnalyzed.totals,
			days: activeViewAnalyzed.days
		};
	}

	const knownDaysByDate = new Map<string, AiDaySummary>();
	for (const d of upcomingSchedule.days) knownDaysByDate.set(d.date, d);
	if (activeViewWeek) {
		for (const d of activeViewWeek.days) {
			if (!knownDaysByDate.has(d.date)) knownDaysByDate.set(d.date, d);
		}
	}

	return {
		contextJson: stringifyCompactJson(payload),
		titles,
		upcomingDays: Array.from(knownDaysByDate.values()),
		preloaded: { spaces, allLists, rules }
	};
}

export async function executeAiContextQuery(
	query: AiContextQuery,
	behavior?: AiBehaviorConfig,
	preloaded?: AiPreloadedMetadata
): Promise<{
	resultJson: string;
	titles: Record<string, string>;
	days?: AiDaySummary[];
}> {
	if (query.type === 'schedule_availability') {
		const today = todayDateKey();
		const nowMinute = getCurrentMinuteOfDay();
		const effectiveBehavior = behavior ?? defaultAiBehavior();
		const res = await queryScheduleRange(query.startDate, query.endDate, {
			preloadedRules: preloaded?.rules,
			preloadedLists: preloaded?.allLists,
			preloadedSpaces: preloaded?.spaces
		});
		const analyzed = analyzeScheduleRange(res.days, effectiveBehavior, {
			todayKey: today,
			nowMinute,
			timeFormat: uiStore.timeFormat,
			minSlotMinutes: query.minSlotMinutes,
			respectCurrentTime: query.respectCurrentTime
		});
		return {
			resultJson: stringifyCompactJson({
				queryType: 'schedule_availability',
				today,
				currentTimeMinute: nowMinute,
				currentTime: formatMinutes(nowMinute, uiStore.timeFormat),
				startDate: res.startDate,
				endDate: res.endDate,
				planningConfig: {
					planStartHour: effectiveBehavior.planStartHour,
					planEndHour: effectiveBehavior.planEndHour,
					activeDays: effectiveBehavior.activeDays,
					defaultDurationMinutes: effectiveBehavior.defaultDurationMinutes,
					bufferMinutes: effectiveBehavior.bufferMinutes,
					maxDailyHours: effectiveBehavior.maxDailyHours
				},
				totals: analyzed.totals,
				days: analyzed.days.map((d) => ({
					date: d.date,
					label: d.label,
					isToday: d.isToday,
					analysis: d.analysis,
					tasks: d.tasks
				}))
			}),
			titles: res.titles,
			days: res.days
		};
	}
	if (query.type === 'schedule_range') {
		const res = await queryScheduleRange(query.startDate, query.endDate, {
			preloadedRules: preloaded?.rules,
			preloadedLists: preloaded?.allLists,
			preloadedSpaces: preloaded?.spaces
		});
		const totalTasks = res.days.reduce((sum, d) => sum + d.taskCount, 0);
		if (res.days.length > 14) {
			const nonEmptyDays = res.days.filter((d) => d.taskCount > 0);
			return {
				resultJson: stringifyCompactJson({
					queryType: 'schedule_range',
					startDate: res.startDate,
					endDate: res.endDate,
					totalDaysChecked: res.days.length,
					totalTasks,
					daysWithTasks: nonEmptyDays,
					note: 'Any date inside startDate..endDate not listed in daysWithTasks has 0 scheduled tasks.'
				}),
				titles: res.titles,
				days: res.days
			};
		}
		return {
			resultJson: stringifyCompactJson({
				queryType: 'schedule_range',
				startDate: res.startDate,
				endDate: res.endDate,
				totalTasks,
				days: res.days
			}),
			titles: res.titles,
			days: res.days
		};
	}

	if (query.type === 'list_tasks') {
		const res = await queryListTasks({
			listId: query.listId,
			listTitle: query.listTitle,
			spaceId: query.spaceId,
			spaceTitle: query.spaceTitle,
			includeCompleted: query.includeCompleted,
			preloadedLists: preloaded?.allLists,
			preloadedSpaces: preloaded?.spaces
		});
		return {
			resultJson: stringifyCompactJson({
				queryType: 'list_tasks',
				includeCompleted: Boolean(query.includeCompleted),
				lists: res.lists
			}),
			titles: res.titles
		};
	}

	if (query.type === 'overdue_tasks') {
		const res = await queryOverdueTasks(todayDateKey(), preloaded?.allLists, preloaded?.spaces);
		return {
			resultJson: stringifyCompactJson({
				queryType: 'overdue_tasks',
				count: res.count,
				tasks: res.tasks
			}),
			titles: res.titles
		};
	}

	const searchRes = await commands.search(query.query, 30);
	const titles: Record<string, string> = {};
	for (const match of searchRes.tasks) {
		titles[match.task.id] = match.task.title;
		if (match.parentTask) {
			titles[match.parentTask.id] = match.parentTask.title;
		}
	}
	for (const l of searchRes.lists) {
		titles[l.id] = l.title;
	}

	return {
		resultJson: stringifyCompactJson({
			queryType: 'search_tasks',
			query: query.query,
			tasks: searchRes.tasks.map((m) => ({
				id: m.task.id,
				kind: m.task.kind,
				title: m.task.title,
				completed: m.task.completed,
				scheduledDate: m.task.scheduledDate,
				startMinute: m.task.startMinute,
				durationMinutes: m.task.durationMinutes,
				listId: m.task.listId,
				parentTaskTitle: m.parentTask?.title ?? null,
				notes: m.task.notes
			})),
			recurrenceRules: searchRes.recurrenceRules.map((r) => ({
				id: r.id,
				kind: r.kind,
				title: r.title,
				rrule: r.rrule,
				startDate: r.startDate,
				endDate: r.endDate,
				startMinute: r.startMinute,
				durationMinutes: r.durationMinutes
			})),
			lists: searchRes.lists.map((l) => ({
				id: l.id,
				title: l.title,
				spaceId: l.spaceId
			}))
		}),
		titles
	};
}
