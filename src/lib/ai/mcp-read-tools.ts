import {
	buildListsIndex,
	isValidDateKey,
	queryListTasks,
	queryOverdueTasks,
	queryScheduleRange
} from '$lib/ai/context';
import { analyzeScheduleRange, getCurrentMinuteOfDay } from '$lib/ai/schedule-analysis';
import { commands } from '$lib/commands';
import { formatMinutes, getWeekQueryBounds, todayDateKey } from '$lib/domain/dates';
import { t } from '$lib/i18n';
import { aiStore } from '$lib/stores/ai.svelte';
import { plannerStore } from '$lib/stores/planner.svelte';
import { uiStore } from '$lib/stores/ui.svelte';

export type McpDispatchResult =
	| { handled: true; result: unknown }
	| { handled: false };

export async function executeMcpReadTool(
	name: string,
	args: Record<string, unknown>
): Promise<McpDispatchResult> {
	if (name === 'get_planner_overview') {
		const today = todayDateKey();
		const hasRange = isValidDateKey(args.startDate);
		const anchor = isValidDateKey(args.anchorDate) ? args.anchorDate : today;
		const bounds = hasRange
			? {
					startDate: args.startDate as string,
					endDate: isValidDateKey(args.endDate)
						? (args.endDate as string)
						: (args.startDate as string)
				}
			: getWeekQueryBounds(anchor, uiStore.weekStartsOn);

		const [spaces, allLists, rules] = await Promise.all([
			commands.listSpaces(),
			commands.listAllLists(),
			commands.listRecurrenceRules()
		]);
		const [schedule, allListTasks, overdueCount] = await Promise.all([
			queryScheduleRange(bounds.startDate, bounds.endDate, {
				preloadedRules: rules,
				preloadedLists: allLists,
				preloadedSpaces: spaces
			}),
			commands.listTasksForLists(allLists.map((l) => l.id)),
			commands.countOverdueTasks(today)
		]);
		const { lists } = buildListsIndex(allLists, allListTasks);

		return {
			handled: true,
			result: {
				today,
				weekStartsOn: uiStore.weekStartsOn,
				activeViewAnchorDate: plannerStore.anchorDate,
				activeSpaceId: uiStore.activeSpaceId,
				range: { startDate: schedule.startDate, endDate: schedule.endDate },
				overdueCount,
				spaces: spaces.map((s) => ({ id: s.id, title: s.title })),
				lists,
				weekDays: schedule.days
			}
		};
	}

	if (name === 'get_list_tasks') {
		const res = await queryListTasks({
			listId: typeof args.listId === 'string' ? args.listId.trim() : null,
			listTitle: typeof args.listTitle === 'string' ? args.listTitle.trim() : null,
			spaceId: typeof args.spaceId === 'string' ? args.spaceId.trim() : null,
			spaceTitle: typeof args.spaceTitle === 'string' ? args.spaceTitle.trim() : null,
			includeCompleted: Boolean(args.includeCompleted)
		});
		return {
			handled: true,
			result: {
				includeCompleted: Boolean(args.includeCompleted),
				lists: res.lists
			}
		};
	}

	if (name === 'get_overdue_tasks') {
		const res = await queryOverdueTasks(todayDateKey());
		return {
			handled: true,
			result: {
				today: todayDateKey(),
				count: res.count,
				tasks: res.tasks
			}
		};
	}

	if (name === 'get_tasks_in_range') {
		if (!isValidDateKey(args.startDate)) {
			throw new Error(t('mcpErrorFieldRequired').replace('{field}', 'startDate (YYYY-MM-DD)'));
		}
		const endDate = isValidDateKey(args.endDate) ? args.endDate : args.startDate;
		const schedule = await queryScheduleRange(args.startDate, endDate);
		const includeOverdue = Boolean(args.includeOverdue);
		const overdue = includeOverdue ? await queryOverdueTasks(todayDateKey()) : null;
		return {
			handled: true,
			result: {
				today: todayDateKey(),
				startDate: schedule.startDate,
				endDate: schedule.endDate,
				days: schedule.days,
				...(overdue ? { overdueTasks: overdue.tasks } : {})
			}
		};
	}

	if (name === 'search_tasks') {
		const query = typeof args.query === 'string' ? args.query.trim() : '';
		if (!query) throw new Error(t('mcpErrorFieldRequired').replace('{field}', 'query'));
		const limit = typeof args.limit === 'number' && args.limit > 0 ? Math.round(args.limit) : 30;
		return {
			handled: true,
			result: await commands.search(query, limit)
		};
	}

	if (name === 'get_schedule_availability') {
		if (!isValidDateKey(args.startDate)) {
			throw new Error(t('mcpErrorFieldRequired').replace('{field}', 'startDate (YYYY-MM-DD)'));
		}
		await aiStore.init();
		const endDate = isValidDateKey(args.endDate) ? args.endDate : args.startDate;
		const today = todayDateKey();
		const nowMinute = getCurrentMinuteOfDay();
		const minSlotMinutes =
			typeof args.minSlotMinutes === 'number' && args.minSlotMinutes > 0
				? Math.round(args.minSlotMinutes)
				: undefined;
		const respectCurrentTime =
			typeof args.respectCurrentTime === 'boolean' ? args.respectCurrentTime : undefined;
		const schedule = await queryScheduleRange(args.startDate, endDate);
		const analyzed = analyzeScheduleRange(schedule.days, aiStore.behavior, {
			todayKey: today,
			nowMinute,
			timeFormat: uiStore.timeFormat,
			minSlotMinutes,
			respectCurrentTime
		});
		return {
			handled: true,
			result: {
				today,
				currentTimeMinute: nowMinute,
				currentTime: formatMinutes(nowMinute, uiStore.timeFormat),
				startDate: schedule.startDate,
				endDate: schedule.endDate,
				planningConfig: aiStore.behavior,
				totals: analyzed.totals,
				days: analyzed.days.map((d) => ({
					date: d.date,
					label: d.label,
					isToday: d.isToday,
					analysis: d.analysis,
					tasks: d.tasks
				}))
			}
		};
	}

	if (name === 'get_ai_memory') {
		await aiStore.init();
		return {
			handled: true,
			result: {
				enabled: aiStore.behavior.memoryEnabled,
				memoryMarkdown: aiStore.memoryMarkdown,
				behavior: aiStore.behavior
			}
		};
	}

	return { handled: false };
}
