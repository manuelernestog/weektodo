import { describeAiActionParts } from '$lib/ai/client';
import { analyzeDaySchedule, getCurrentMinuteOfDay } from '$lib/ai/schedule-analysis';
import type { AiBehaviorConfig, AiChatMessage, AiProposedAction } from '$lib/ai/types';
import { formatFriendlyDateLabel, getWeekDays, todayDateKey } from '$lib/domain/dates';
import type { Task } from '$lib/domain/types';
import { i18n, t } from '$lib/i18n';
import { plannerStore } from '$lib/stores/planner.svelte';
import { uiStore } from '$lib/stores/ui.svelte';

export interface QuickSuggestion {
	label: string;
	prompt: string;
	highlight?: boolean;
}

export interface ActionGroup {
	key: string;
	dateLabel: string | null;
	items: { action: AiProposedAction; idx: number }[];
}

export function getActionCardDisplay(
	action: AiProposedAction,
	msg: AiChatMessage,
	idx: number
): { title: string; subtitle: string | null } {
	return describeAiActionParts(
		action,
		{
			getTaskTitle: (id: string) =>
				plannerStore.getTaskByIdFromCache(id)?.title ?? msg.resolvedTitles?.[id] ?? null,
			getListTitle: (id: string) =>
				plannerStore.getListTitleById(id) ?? msg.resolvedTitles?.[id] ?? null,
			getSpaceTitle: (id: string) =>
				plannerStore.getSpaceTitleById(id) ?? msg.resolvedTitles?.[id] ?? null,
			getListSpaceTitle: (listId: string) => {
				const list = plannerStore.allLists.find((l) => l.id === listId);
				if (!list) return null;
				if (list.spaceId === null) return t('principalSpace');
				return (
					plannerStore.getSpaceTitleById(list.spaceId) ??
					msg.resolvedTitles?.[list.spaceId] ??
					null
				);
			},
			locale: i18n.locale,
			timeFormat: uiStore.timeFormat
		},
		msg.actionDiffs?.[idx]
	);
}

export function groupMessageActions(msg: AiChatMessage): ActionGroup[] {
	const actions = msg.actions ?? [];
	if (actions.length === 0) return [];

	const datedCount = actions.filter((_, idx) => Boolean(msg.actionDiffs?.[idx]?.targetDate)).length;
	if (datedCount < 2) {
		return [
			{
				key: 'all',
				dateLabel: null,
				items: actions.map((action, idx) => ({ action, idx }))
			}
		];
	}

	const byDate = new Map<string, { action: AiProposedAction; idx: number }[]>();
	const other: { action: AiProposedAction; idx: number }[] = [];

	actions.forEach((action, idx) => {
		const targetDate = msg.actionDiffs?.[idx]?.targetDate;
		if (targetDate) {
			const bucket = byDate.get(targetDate);
			if (bucket) bucket.push({ action, idx });
			else byDate.set(targetDate, [{ action, idx }]);
		} else {
			other.push({ action, idx });
		}
	});

	const groups = Array.from(byDate.entries())
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([dateKey, items]) => ({
			key: dateKey,
			dateLabel: formatFriendlyDateLabel(dateKey, i18n.locale),
			items
		}));

	if (other.length > 0) {
		groups.push({
			key: 'other',
			dateLabel: t('aiOtherChanges'),
			items: other
		});
	}

	return groups;
}

export function computeQuickSuggestions(
	weekTasks: Task[],
	overdueCount: number,
	listsCount: number,
	behavior: AiBehaviorConfig
): QuickSuggestion[] {
	const today = todayDateKey();
	const nowMinute = getCurrentMinuteOfDay();
	const weekDays = getWeekDays(today, uiStore.weekStartsOn, i18n.locale, uiStore.visibleDays);

	const todayUntimedCount = weekTasks.filter(
		(task) =>
			task.parentId === null &&
			task.kind !== 'event' &&
			!task.completed &&
			!task.isSkipped &&
			task.scheduledDate === today &&
			task.startMinute === null
	).length;

	let weekOverlapCount = 0;
	let overloadedDayCount = 0;
	for (const day of weekDays) {
		const dayTasks = weekTasks
			.filter(
				(task) => task.parentId === null && !task.isSkipped && task.scheduledDate === day.dateKey
			)
			.map((task) => ({
				id: task.id,
				kind: task.kind,
				title: task.title,
				completed: task.completed,
				hasSpecificTime: task.startMinute !== null,
				time: null,
				startMinute: task.startMinute,
				durationMinutes: task.durationMinutes,
				reminderMinute: null,
				reminderTime: null,
				notes: task.notes,
				linkedListId: task.linkedListId,
				linkedListTitle: null,
				linkedSpaceId: task.linkedSpaceId,
				linkedSpaceTitle: null,
				isRecurring: Boolean(task.recurrenceId),
				subtasks: []
			}));
		const analysis = analyzeDaySchedule(
			{
				date: day.dateKey,
				label: day.weekdayLabel,
				isToday: day.isToday,
				taskCount: dayTasks.length,
				tasks: dayTasks
			},
			behavior,
			{ todayKey: today, nowMinute, timeFormat: uiStore.timeFormat }
		);
		weekOverlapCount += analysis.overlaps.length;
		if (analysis.overDailyLimit) overloadedDayCount++;
	}

	const items: QuickSuggestion[] = [];
	if (overdueCount > 0) {
		items.push({
			label: t('aiSuggestOverdue').replace('{count}', String(overdueCount)),
			prompt: t('aiSuggestOverduePrompt'),
			highlight: true
		});
	}
	if (todayUntimedCount > 0) {
		items.push({
			label: t('aiSuggestTodayUntimed').replace('{count}', String(todayUntimedCount)),
			prompt: t('aiSuggestTodayUntimedPrompt'),
			highlight: true
		});
	}
	if (weekOverlapCount > 0) {
		items.push({
			label: t('aiSuggestConflicts').replace('{count}', String(weekOverlapCount)),
			prompt: t('aiSuggestConflictsPrompt'),
			highlight: true
		});
	}
	if (overloadedDayCount > 0) {
		items.push({
			label: t('aiSuggestOverload').replace('{count}', String(overloadedDayCount)),
			prompt: t('aiSuggestOverloadPrompt'),
			highlight: true
		});
	}

	const evergreen: QuickSuggestion[] = [
		{ label: t('aiSuggestOrganizeWeek'), prompt: t('aiSuggestOrganizeWeekPrompt') },
		{ label: t('aiSuggestOptimizeWeek'), prompt: t('aiSuggestOptimizeWeekPrompt') },
		...(listsCount > 0
			? [{ label: t('aiSuggestPlanList'), prompt: t('aiSuggestPlanListPrompt') }]
			: []),
		{ label: t('aiPromptToday'), prompt: t('aiPromptToday') }
	];

	for (const candidate of evergreen) {
		if (items.length >= 4) break;
		if (!items.some((item) => item.prompt === candidate.prompt)) {
			items.push(candidate);
		}
	}

	return items.slice(0, 5);
}
