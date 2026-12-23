import { formatMinutes, parseDateKey, addDays } from '$lib/domain/dates';
import { computeReminderEpochMs } from '$lib/domain/notifications';
import type { Space, Task, TaskList } from '$lib/domain/types';
import { t } from '$lib/i18n';
import { uiStore } from '$lib/stores/ui.svelte';
import type { AiDayTaskItem } from './types';

const MAX_QUERY_RANGE_DAYS = 62;
const VIRTUAL_SUB_PREFIX = 'virtualsub:';

export function compactForJson(value: unknown): unknown {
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

export function stringifyCompactJson(value: unknown): string {
	return JSON.stringify(compactForJson(value));
}

export function isValidDateKey(value: unknown): value is string {
	return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function clampDateRange(
	startDate: string,
	endDate: string
): { startDate: string; endDate: string } {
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

export function makeVirtualSubId(ruleId: string, occurrenceDate: string, index: number): string {
	return `${VIRTUAL_SUB_PREFIX}${ruleId}:${occurrenceDate}:${index}`;
}

export function recordTaskTitles(tasks: Task[], titles: Record<string, string>) {
	for (const task of tasks) {
		if (task.id && task.title) {
			titles[task.id] = task.title;
		}
	}
}

export function buildTitleMaps(lists: TaskList[], spaces: Space[]) {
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

export function mapScheduledTaskItem(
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
