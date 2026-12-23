import { commands } from '$lib/commands';
import {
	addDays,
	formatMinutes,
	formatMonthYear,
	getWeekQueryBounds,
	parseDateKey,
	todayDateKey
} from '$lib/domain/dates';
import type { RecurrenceRule, Space, TaskList } from '$lib/domain/types';
import { i18n } from '$lib/i18n';
import { plannerStore } from '$lib/stores/planner.svelte';
import { uiStore } from '$lib/stores/ui.svelte';
import {
	buildListsIndex,
	buildListsOverview,
	queryListTasks,
	queryOverdueTasks,
	queryScheduleRange,
	type AiListIndexItem,
	type AiListSummary
} from './context-queries';
import {
	findListIdByRef,
	findSpaceIdByRef,
	isValidDateKey,
	resolveReminderInput,
	stringifyCompactJson
} from './context-utils';
import {
	analyzeScheduleRange,
	defaultAiBehavior,
	getCurrentMinuteOfDay
} from './schedule-analysis';
import type {
	AiBehaviorConfig,
	AiContextQuery,
	AiDaySummary,
	AiDayTaskItem
} from './types';

export {
	buildListsIndex,
	buildListsOverview,
	findListIdByRef,
	findSpaceIdByRef,
	isValidDateKey,
	queryListTasks,
	queryOverdueTasks,
	queryScheduleRange,
	resolveReminderInput,
	type AiDaySummary,
	type AiDayTaskItem,
	type AiListIndexItem,
	type AiListSummary
};

export interface AiPreloadedMetadata {
	spaces?: Space[];
	allLists?: TaskList[];
	rules?: RecurrenceRule[];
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
			nextWeek: { startDate: addDays(windowStart, 7), endDate: windowEnd },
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
		if (match.parentTask) titles[match.parentTask.id] = match.parentTask.title;
	}
	for (const l of searchRes.lists) titles[l.id] = l.title;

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
