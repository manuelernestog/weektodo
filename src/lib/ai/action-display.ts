import { formatMinutes, formatTimeRange } from '$lib/domain/dates';
import { formatRecurrenceSummary } from '$lib/domain/recurrence';
import { t, type Locale } from '$lib/i18n';
import type { AiActionDiff, AiProposedAction } from './types';

function isLikelyId(value: string): boolean {
	return (
		/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) ||
		value.startsWith('virtual:')
	);
}

function resolveDisplayName(
	title: string | null,
	fallbackId: string,
	genericLabel: string
): string {
	if (title) return title;
	return isLikelyId(fallbackId) ? genericLabel : fallbackId;
}

export interface AiActionDisplayLookup {
	getTaskTitle: (id: string) => string | null;
	getListTitle: (id: string) => string | null;
	getSpaceTitle?: (id: string) => string | null;
	getListSpaceTitle?: (id: string) => string | null;
	locale: Locale;
	timeFormat: '24h' | '12h';
}

export function describeAiActionParts(
	action: AiProposedAction,
	lookup: AiActionDisplayLookup,
	diff?: AiActionDiff | null
): { title: string; subtitle: string | null } {
	const loc = lookup.locale;
	const fallbackTask = t('aiEntityTask', loc);
	const fallbackList = t('aiEntityList', loc);
	const fallbackSpace = t('aiEntitySpace', loc);

	const resolveLinkedName = (a: {
		linkedListId?: string | null;
		linkedListTitle?: string | null;
		linkedSpaceId?: string | null;
		linkedSpaceTitle?: string | null;
	}): string | null => {
		if (a.linkedListTitle) return a.linkedListTitle;
		if (a.linkedListId) {
			return resolveDisplayName(lookup.getListTitle(a.linkedListId), a.linkedListId, fallbackList);
		}
		if (a.linkedSpaceTitle) return a.linkedSpaceTitle;
		if (a.linkedSpaceId) {
			return resolveDisplayName(
				lookup.getSpaceTitle?.(a.linkedSpaceId) ?? null,
				a.linkedSpaceId,
				fallbackSpace
			);
		}
		return null;
	};

	const formatReminder = (a: {
		reminderMinute?: number | null;
		reminderOffsetMinutes?: number | null;
	}): string | null => {
		if (typeof a.reminderMinute === 'number') {
			return `🔔 ${formatMinutes(a.reminderMinute, lookup.timeFormat)}`;
		}
		if (typeof a.reminderOffsetMinutes === 'number') {
			return `🔔 -${a.reminderOffsetMinutes}m`;
		}
		return null;
	};

	const resolveSpaceName = (spaceId?: string | null, spaceTitle?: string | null): string | null => {
		if (spaceTitle) return spaceTitle;
		if (spaceId === null) return t('principalSpace', loc);
		if (spaceId) {
			return resolveDisplayName(lookup.getSpaceTitle?.(spaceId) ?? null, spaceId, fallbackSpace);
		}
		return null;
	};

	if (action.type === 'create_task') {
		const prefix = action.kind === 'event' ? t('aiActionCreateEvent', loc) : t('aiActionCreate', loc);
		const hasListTarget = Boolean(action.listId || action.listTitle);
		const parts: string[] = [];

		if (diff?.after) {
			if (hasListTarget) {
				const resolvedList =
					action.listTitle ??
					(action.listId ? lookup.getListTitle(action.listId) : null) ??
					diff.after;
				parts.push(
					resolvedList && resolvedList !== fallbackList
						? `${fallbackList}: ${resolvedList}`
						: fallbackList
				);
			} else {
				parts.push(diff.after);
			}
		} else if (action.scheduledDate) {
			parts.push(
				action.startMinute !== null && action.startMinute !== undefined
					? `${action.scheduledDate} ${formatTimeRange(action.startMinute, action.durationMinutes ?? 60, lookup.timeFormat)}`
					: action.scheduledDate
			);
		} else if (hasListTarget) {
			const listName =
				action.listTitle ??
				(action.listId
					? resolveDisplayName(lookup.getListTitle(action.listId), action.listId, fallbackList)
					: '');
			if (listName) parts.push(`${fallbackList}: ${listName}`);
		}

		const reminder = formatReminder(action);
		if (reminder) parts.push(reminder);
		if (action.rrule) {
			const until = action.recurrenceEndDate
				? ` ${t('aiActionUntil', loc)} ${action.recurrenceEndDate}`
				: '';
			parts.push(`${formatRecurrenceSummary(action.rrule, loc)}${until}`);
		}
		if (action.subtasks?.length) parts.push(`+${action.subtasks.length}`);
		const linked = resolveLinkedName(action);
		if (linked) parts.push(`→ ${linked}`);

		return {
			title: `${prefix}: "${action.title}"`,
			subtitle: parts.length > 0 ? parts.join(' · ') : null
		};
	}

	if (action.type === 'move_task') {
		const name = resolveDisplayName(lookup.getTaskTitle(action.taskId), action.taskId, fallbackTask);
		const hasListTarget = Boolean(action.listId || action.listTitle);
		if (diff?.before && diff?.after) {
			const resolvedList = hasListTarget
				? (action.listTitle ??
					(action.listId ? lookup.getListTitle(action.listId) : null) ??
					diff.after)
				: null;
			const afterText = hasListTarget
				? resolvedList && resolvedList !== fallbackList
					? `${fallbackList}: ${resolvedList}`
					: fallbackList
				: diff.after;
			return { title: `${t('aiActionMove', loc)}: "${name}"`, subtitle: `${diff.before} → ${afterText}` };
		}
		const dest = action.scheduledDate
			? action.startMinute !== undefined && action.startMinute !== null
				? `${action.scheduledDate} ${formatTimeRange(action.startMinute, action.durationMinutes ?? 60, lookup.timeFormat)}`
				: action.scheduledDate
			: action.listTitle
				? `${fallbackList}: ${action.listTitle}`
				: action.listId
					? `${fallbackList}: ${resolveDisplayName(lookup.getListTitle(action.listId), action.listId, fallbackList)}`
					: null;
		return { title: `${t('aiActionMove', loc)}: "${name}"`, subtitle: dest };
	}

	if (action.type === 'create_subtask') {
		const parentName = resolveDisplayName(
			lookup.getTaskTitle(action.parentTaskId),
			action.parentTaskId,
			fallbackTask
		);
		return {
			title: `${t('aiActionSubtask', loc)}: "${action.title}"`,
			subtitle: `${fallbackTask}: "${parentName}"`
		};
	}

	if (action.type === 'create_list') {
		const spaceName = resolveSpaceName(action.spaceId, action.spaceTitle);
		return {
			title: `${t('aiActionCreateList', loc)}: "${action.title}"`,
			subtitle: spaceName ? `${fallbackSpace}: ${spaceName}` : null
		};
	}

	if (action.type === 'update_list') {
		const name = resolveDisplayName(lookup.getListTitle(action.listId), action.listId, fallbackList);
		const nextSpace = resolveSpaceName(action.spaceId, action.spaceTitle);
		const prevSpace = nextSpace ? (lookup.getListSpaceTitle?.(action.listId) ?? null) : null;
		const isPureMove = Boolean(nextSpace && !action.title);
		const subtitle = nextSpace
			? prevSpace && prevSpace !== nextSpace
				? `${fallbackSpace}: ${prevSpace} → ${nextSpace}`
				: `${fallbackSpace}: ${nextSpace}`
			: null;
		return {
			title: isPureMove
				? `${t('aiActionMove', loc)}: "${name}"`
				: `${t('aiActionUpdateList', loc)}: "${name}"${action.title ? ` → "${action.title}"` : ''}`,
			subtitle
		};
	}

	return {
		title: describeAiAction(action, lookup),
		subtitle: diff?.before && diff?.after ? `${diff.before} → ${diff.after}` : (diff?.after ?? null)
	};
}

export function describeAiAction(
	action: AiProposedAction,
	lookup: AiActionDisplayLookup
): string {
	const loc = lookup.locale;
	const fallbackTask = t('aiEntityTask', loc);
	const fallbackList = t('aiEntityList', loc);
	const fallbackSpace = t('aiEntitySpace', loc);

	const formatLinkedBadge = (a: {
		linkedListId?: string | null;
		linkedListTitle?: string | null;
		linkedSpaceId?: string | null;
		linkedSpaceTitle?: string | null;
	}): string => {
		if (a.linkedListTitle) return ` [→ ${a.linkedListTitle}]`;
		if (a.linkedListId) {
			return ` [→ ${resolveDisplayName(lookup.getListTitle(a.linkedListId), a.linkedListId, fallbackList)}]`;
		}
		if (a.linkedSpaceTitle) return ` [→ ${a.linkedSpaceTitle}]`;
		if (a.linkedSpaceId) {
			return ` [→ ${resolveDisplayName(lookup.getSpaceTitle?.(a.linkedSpaceId) ?? null, a.linkedSpaceId, fallbackSpace)}]`;
		}
		return '';
	};

	const formatScope = (scope?: 'single' | 'future' | 'all'): string => {
		if (scope === 'future') return ` (${t('aiActionScopeFuture', loc)})`;
		if (scope === 'all') return ` (${t('aiActionScopeAll', loc)})`;
		return '';
	};

	const formatReminderBadge = (a: {
		reminderMinute?: number | null;
		reminderOffsetMinutes?: number | null;
	}): string => {
		if (typeof a.reminderMinute === 'number') {
			return ` [🔔 ${formatMinutes(a.reminderMinute, lookup.timeFormat)}]`;
		}
		if (typeof a.reminderOffsetMinutes === 'number') {
			return ` [🔔 -${a.reminderOffsetMinutes}m]`;
		}
		return '';
	};

	if (action.type === 'create_task') {
		const where = action.scheduledDate
			? action.startMinute !== null && action.startMinute !== undefined
				? `${action.scheduledDate} ${formatTimeRange(action.startMinute, action.durationMinutes ?? 60, lookup.timeFormat)}`
				: action.scheduledDate
			: action.listTitle
				? action.listTitle
				: action.listId
					? resolveDisplayName(lookup.getListTitle(action.listId), action.listId, fallbackList)
					: '';
		const prefix =
			action.kind === 'event' ? t('aiActionCreateEvent', loc) : t('aiActionCreate', loc);
		const subs = action.subtasks?.length ? ` (+${action.subtasks.length})` : '';
		const linked = formatLinkedBadge(action);
		const reminder = formatReminderBadge(action);
		const recur = action.rrule
			? ` [${formatRecurrenceSummary(action.rrule, loc)}${action.recurrenceEndDate ? ` ${t('aiActionUntil', loc)} ${action.recurrenceEndDate}` : ''}]`
			: '';
		return `${prefix}: "${action.title}"${subs}${where ? ` → ${where}` : ''}${linked}${reminder}${recur}`;
	}
	if (action.type === 'update_task') {
		const name = resolveDisplayName(
			lookup.getTaskTitle(action.taskId),
			action.taskId,
			fallbackTask
		);
		const details: string[] = [];
		if (action.title) details.push(`"${action.title}"`);
		if (action.startMinute !== undefined && action.startMinute !== null) {
			details.push(formatMinutes(action.startMinute, lookup.timeFormat));
		}
		if (action.durationMinutes) details.push(`${action.durationMinutes}m`);
		if (typeof action.reminderMinute === 'number') {
			details.push(`🔔 ${formatMinutes(action.reminderMinute, lookup.timeFormat)}`);
		} else if (typeof action.reminderOffsetMinutes === 'number') {
			details.push(`🔔 -${action.reminderOffsetMinutes}m`);
		} else if (action.reminderMinute === null || action.reminderOffsetMinutes === null) {
			details.push(t('aiActionNoReminder', loc));
		}
		const linked = formatLinkedBadge(action);
		if (linked) details.push(linked.trim().slice(1, -1));
		if (typeof action.rrule === 'string') {
			details.push(formatRecurrenceSummary(action.rrule, loc));
		} else if (action.rrule === null) {
			details.push(t('aiActionNoRepeat', loc));
		}
		return `${t('aiActionUpdate', loc)}: "${name}"${details.length ? ` (${details.join(', ')})` : ''}${formatScope(action.scope)}`;
	}
	if (action.type === 'complete_task') {
		const name = resolveDisplayName(
			lookup.getTaskTitle(action.taskId),
			action.taskId,
			fallbackTask
		);
		return action.completed
			? `${t('aiActionComplete', loc)}: "${name}"`
			: `${t('aiActionReopen', loc)}: "${name}"`;
	}
	if (action.type === 'move_task') {
		const name = resolveDisplayName(
			lookup.getTaskTitle(action.taskId),
			action.taskId,
			fallbackTask
		);
		const dest = action.scheduledDate
			? action.startMinute !== undefined && action.startMinute !== null
				? `${action.scheduledDate} ${formatTimeRange(action.startMinute, action.durationMinutes ?? 60, lookup.timeFormat)}`
				: action.scheduledDate
			: action.listTitle
				? action.listTitle
				: action.listId
					? resolveDisplayName(lookup.getListTitle(action.listId), action.listId, fallbackList)
					: '';
		return `${t('aiActionMove', loc)}: "${name}" → ${dest}`;
	}
	if (action.type === 'delete_task') {
		const name = resolveDisplayName(
			lookup.getTaskTitle(action.taskId),
			action.taskId,
			fallbackTask
		);
		return `${t('aiActionDelete', loc)}: "${name}"${formatScope(action.scope)}`;
	}
	if (action.type === 'create_subtask') {
		const parentName = resolveDisplayName(
			lookup.getTaskTitle(action.parentTaskId),
			action.parentTaskId,
			fallbackTask
		);
		return `${t('aiActionSubtask', loc)}: "${action.title}" → "${parentName}"`;
	}
	if (action.type === 'rollover_overdue') {
		return t('aiActionRolloverOverdue', loc);
	}
	if (action.type === 'create_space') {
		return `${t('aiActionCreateSpace', loc)}: "${action.title}"`;
	}
	if (action.type === 'update_list') {
		const name = resolveDisplayName(
			lookup.getListTitle(action.listId),
			action.listId,
			fallbackList
		);
		const details: string[] = [];
		if (action.title) details.push(`"${action.title}"`);
		if (action.spaceTitle) {
			details.push(`→ ${action.spaceTitle}`);
		} else if (action.spaceId === null) {
			details.push(`→ ${t('principalSpace', loc)}`);
		} else if (action.spaceId) {
			details.push(
				`→ ${resolveDisplayName(lookup.getSpaceTitle?.(action.spaceId) ?? null, action.spaceId, fallbackSpace)}`
			);
		}
		return `${t('aiActionUpdateList', loc)}: "${name}"${details.length ? ` (${details.join(', ')})` : ''}`;
	}
	if (action.type === 'delete_list') {
		const name = resolveDisplayName(
			lookup.getListTitle(action.listId),
			action.listId,
			fallbackList
		);
		return `${t('aiActionDeleteList', loc)}: "${name}"`;
	}
	const targetSpace = action.spaceTitle
		? ` → ${action.spaceTitle}`
		: action.spaceId
			? ` → ${resolveDisplayName(lookup.getSpaceTitle?.(action.spaceId) ?? null, action.spaceId, fallbackSpace)}`
			: '';
	return `${t('aiActionCreateList', loc)}: "${action.title}"${targetSpace}`;
}
