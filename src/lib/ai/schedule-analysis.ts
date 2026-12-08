import {
	formatFriendlyDateLabel,
	formatTimeRange,
	parseDateKey,
	type TimeFormat
} from '$lib/domain/dates';
import type { TaskKind } from '$lib/domain/types';
import { t, type Locale } from '$lib/i18n';
import type {
	AiActionDiff,
	AiBehaviorConfig,
	AiDaySummary,
	AiMemoryAppliedChange,
	AiMemorySection,
	AiMemoryUpdate,
	AiProposalSummary,
	AiProposedAction
} from './types';

export interface DayFreeSlot {
	startMinute: number;
	endMinute: number;
	durationMinutes: number;
	label: string;
}

export interface DayOverlap {
	taskAId: string;
	taskATitle: string;
	taskBId: string;
	taskBTitle: string;
	startMinute: number;
	endMinute: number;
	overlapMinutes: number;
}

export interface DayScheduleAnalysis {
	date: string;
	isActivePlanningDay: boolean;
	busyMinutes: number;
	freeMinutes: number;
	untimedCount: number;
	pendingCount: number;
	overDailyLimit: boolean;
	freeSlots: DayFreeSlot[];
	overlaps: DayOverlap[];
}

export interface TaskScheduleSnapshot {
	id: string;
	kind?: TaskKind;
	title: string;
	completed: boolean;
	scheduledDate: string | null;
	startMinute: number | null;
	durationMinutes: number | null;
	listId: string | null;
}

export interface ProposalOverlapDetail {
	actionIndex: number;
	date: string;
	collidingId: string;
	collidingTitle: string;
	collidingKind: TaskKind;
}

export function defaultAiBehavior(fallback?: {
	startHour?: number;
	endHour?: number;
	visibleDays?: number[];
}): AiBehaviorConfig {
	const rawStart = fallback?.startHour ?? 8;
	const planStartHour = Math.max(0, Math.min(22, Math.trunc(rawStart)));
	const rawEnd = fallback?.endHour ?? 20;
	const planEndHour = Math.max(planStartHour + 1, Math.min(23, Math.trunc(rawEnd)));
	const activeDays =
		fallback?.visibleDays && fallback.visibleDays.length > 0
			? Array.from(new Set(fallback.visibleDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)))
			: [1, 2, 3, 4, 5];

	return {
		planStartHour,
		planEndHour,
		activeDays: activeDays.length > 0 ? activeDays : [1, 2, 3, 4, 5],
		defaultDurationMinutes: 60,
		bufferMinutes: 10,
		maxDailyHours: 6,
		memoryEnabled: true
	};
}

export function normalizeAiBehavior(
	raw: unknown,
	fallback?: {
		startHour?: number;
		endHour?: number;
		visibleDays?: number[];
	}
): AiBehaviorConfig {
	const base = defaultAiBehavior(fallback);
	if (!raw || typeof raw !== 'object') return base;
	const obj = raw as Partial<AiBehaviorConfig>;

	const planStartHour =
		typeof obj.planStartHour === 'number' && Number.isFinite(obj.planStartHour)
			? Math.max(0, Math.min(22, Math.trunc(obj.planStartHour)))
			: base.planStartHour;
	const rawEnd =
		typeof obj.planEndHour === 'number' && Number.isFinite(obj.planEndHour)
			? Math.trunc(obj.planEndHour)
			: base.planEndHour;
	const planEndHour = Math.max(planStartHour + 1, Math.min(23, rawEnd));

	const activeDays = Array.isArray(obj.activeDays)
		? Array.from(
				new Set(obj.activeDays.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))
			)
		: base.activeDays;

	const defaultDurationMinutes =
		typeof obj.defaultDurationMinutes === 'number' && Number.isFinite(obj.defaultDurationMinutes)
			? Math.max(15, Math.min(240, Math.round(obj.defaultDurationMinutes)))
			: base.defaultDurationMinutes;

	const bufferMinutes =
		typeof obj.bufferMinutes === 'number' && Number.isFinite(obj.bufferMinutes)
			? Math.max(0, Math.min(60, Math.round(obj.bufferMinutes)))
			: base.bufferMinutes;

	const maxDailyHours =
		typeof obj.maxDailyHours === 'number' && Number.isFinite(obj.maxDailyHours)
			? Math.max(1, Math.min(16, Math.round(obj.maxDailyHours)))
			: base.maxDailyHours;

	return {
		planStartHour,
		planEndHour,
		activeDays: activeDays.length > 0 ? activeDays : base.activeDays,
		defaultDurationMinutes,
		bufferMinutes,
		maxDailyHours,
		memoryEnabled:
			typeof obj.memoryEnabled === 'boolean' ? obj.memoryEnabled : base.memoryEnabled
	};
}

export function getMemoryTemplate(locale: Locale): string {
	return [
		defaultHeadingForSection('facts', locale),
		'- ',
		'',
		defaultHeadingForSection('preferences', locale),
		'- ',
		'',
		defaultHeadingForSection('rules', locale),
		'- '
	].join('\n');
}

export function getCurrentMinuteOfDay(now = new Date()): number {
	return now.getHours() * 60 + now.getMinutes();
}

function ceilTo5Min(minute: number): number {
	return Math.ceil(minute / 5) * 5;
}

interface TimedInterval {
	id: string;
	kind?: TaskKind;
	title: string;
	start: number;
	end: number;
}

function collectPendingTimedIntervals(tasks: {
	id: string;
	title: string;
	completed: boolean;
	startMinute: number | null;
	durationMinutes: number | null;
}[]): TimedInterval[] {
	return tasks
		.filter((t) => !t.completed && t.startMinute !== null)
		.map((t) => {
			const start = Math.max(0, Math.min(1439, t.startMinute as number));
			const dur = t.durationMinutes && t.durationMinutes > 0 ? t.durationMinutes : 60;
			const end = Math.min(1440, start + dur);
			return { id: t.id, title: t.title, start, end };
		})
		.sort((a, b) => a.start - b.start || a.end - b.end);
}

function findOverlaps(intervals: TimedInterval[]): DayOverlap[] {
	const overlaps: DayOverlap[] = [];
	for (let i = 0; i < intervals.length; i++) {
		const a = intervals[i];
		for (let j = i + 1; j < intervals.length; j++) {
			const b = intervals[j];
			if (b.start >= a.end) break;
			const overlapStart = Math.max(a.start, b.start);
			const overlapEnd = Math.min(a.end, b.end);
			if (overlapEnd > overlapStart) {
				overlaps.push({
					taskAId: a.id,
					taskATitle: a.title,
					taskBId: b.id,
					taskBTitle: b.title,
					startMinute: overlapStart,
					endMinute: overlapEnd,
					overlapMinutes: overlapEnd - overlapStart
				});
			}
		}
	}
	return overlaps;
}

function computeFreeSlots(
	intervals: TimedInterval[],
	windowStart: number,
	windowEnd: number,
	bufferMinutes: number,
	minSlotMinutes: number,
	timeFormat: TimeFormat
): DayFreeSlot[] {
	if (windowEnd <= windowStart) return [];

	const padded = intervals
		.map((iv) => ({
			start: Math.max(windowStart, iv.start - bufferMinutes),
			end: Math.min(windowEnd, iv.end + bufferMinutes)
		}))
		.filter((iv) => iv.end > iv.start)
		.sort((a, b) => a.start - b.start || a.end - b.end);

	const merged: { start: number; end: number }[] = [];
	for (const iv of padded) {
		const prev = merged[merged.length - 1];
		if (!prev || iv.start > prev.end) {
			merged.push({ ...iv });
		} else {
			prev.end = Math.max(prev.end, iv.end);
		}
	}

	const slots: DayFreeSlot[] = [];
	let cursor = windowStart;
	for (const busy of merged) {
		if (busy.start > cursor) {
			const dur = busy.start - cursor;
			if (dur >= minSlotMinutes) {
				slots.push({
					startMinute: cursor,
					endMinute: busy.start,
					durationMinutes: dur,
					label: formatTimeRange(cursor, dur, timeFormat)
				});
			}
		}
		cursor = Math.max(cursor, busy.end);
	}
	if (windowEnd > cursor) {
		const dur = windowEnd - cursor;
		if (dur >= minSlotMinutes) {
			slots.push({
				startMinute: cursor,
				endMinute: windowEnd,
				durationMinutes: dur,
				label: formatTimeRange(cursor, dur, timeFormat)
			});
		}
	}
	return slots;
}

export function analyzeDaySchedule(
	day: AiDaySummary,
	behavior: AiBehaviorConfig,
	options: {
		todayKey: string;
		nowMinute: number;
		timeFormat: TimeFormat;
		minSlotMinutes?: number;
		respectCurrentTime?: boolean;
	}
): DayScheduleAnalysis {
	const dow = parseDateKey(day.date).getDay();
	const isActivePlanningDay = behavior.activeDays.includes(dow);
	const pendingTasks = day.tasks.filter((t) => !t.completed);
	const timedIntervals = collectPendingTimedIntervals(pendingTasks);

	const busyMinutes = timedIntervals.reduce((sum, iv) => sum + (iv.end - iv.start), 0);
	const untimedCount = pendingTasks.filter((t) => t.startMinute === null).length;

	let windowStart = behavior.planStartHour * 60;
	const windowEnd = behavior.planEndHour * 60;
	if (day.date === options.todayKey && options.respectCurrentTime !== false) {
		windowStart = Math.max(windowStart, ceilTo5Min(options.nowMinute));
	}

	const minSlot = Math.max(5, options.minSlotMinutes ?? 15);
	const freeSlots = isActivePlanningDay
		? computeFreeSlots(timedIntervals, windowStart, windowEnd, behavior.bufferMinutes, minSlot, options.timeFormat)
		: [];
	const freeMinutes = freeSlots.reduce((sum, slot) => sum + slot.durationMinutes, 0);
	const overlaps = findOverlaps(timedIntervals);
	const overDailyLimit = busyMinutes > behavior.maxDailyHours * 60;

	return {
		date: day.date,
		isActivePlanningDay,
		busyMinutes,
		freeMinutes,
		untimedCount,
		pendingCount: pendingTasks.length,
		overDailyLimit,
		freeSlots,
		overlaps
	};
}

export function analyzeScheduleRange(
	days: AiDaySummary[],
	behavior: AiBehaviorConfig,
	options: {
		todayKey: string;
		nowMinute: number;
		timeFormat: TimeFormat;
		minSlotMinutes?: number;
		respectCurrentTime?: boolean;
	}
): {
	days: (AiDaySummary & { analysis: DayScheduleAnalysis })[];
	totals: {
		totalBusyMinutes: number;
		totalFreeMinutes: number;
		totalUntimedCount: number;
		totalConflicts: number;
		overloadedDates: string[];
	};
} {
	const analyzedDays = days.map((day) => ({
		...day,
		analysis: analyzeDaySchedule(day, behavior, options)
	}));

	let totalBusyMinutes = 0;
	let totalFreeMinutes = 0;
	let totalUntimedCount = 0;
	let totalConflicts = 0;
	const overloadedDates: string[] = [];

	for (const d of analyzedDays) {
		totalBusyMinutes += d.analysis.busyMinutes;
		totalFreeMinutes += d.analysis.freeMinutes;
		totalUntimedCount += d.analysis.untimedCount;
		totalConflicts += d.analysis.overlaps.length;
		if (d.analysis.overDailyLimit) {
			overloadedDates.push(d.date);
		}
	}

	return {
		days: analyzedDays,
		totals: {
			totalBusyMinutes,
			totalFreeMinutes,
			totalUntimedCount,
			totalConflicts,
			overloadedDates
		}
	};
}

function formatDaySlotLabel(
	dateKey: string | null,
	startMinute: number | null,
	durationMinutes: number | null,
	locale: Locale,
	timeFormat: TimeFormat,
	includeDate = true
): string {
	const timePart =
		startMinute !== null
			? formatTimeRange(startMinute, durationMinutes ?? 60, timeFormat)
			: t('aiSlotNoTime', locale);
	if (!dateKey) return timePart;
	if (!includeDate) return timePart;
	return `${formatFriendlyDateLabel(dateKey, locale)} · ${timePart}`;
}

export function simulateProposedActions(params: {
	actions: AiProposedAction[];
	existingTasksById: Map<string, TaskScheduleSnapshot>;
	existingDays: AiDaySummary[];
	behavior: AiBehaviorConfig;
	todayKey: string;
	nowMinute: number;
	locale: Locale;
	timeFormat: TimeFormat;
}): {
	actionDiffs: Record<number, AiActionDiff>;
	actionWarnings: Record<number, string[]>;
	overlaps: ProposalOverlapDetail[];
	summary: AiProposalSummary;
} {
	const {
		actions,
		existingTasksById,
		existingDays,
		behavior,
		todayKey,
		nowMinute,
		locale,
		timeFormat
	} = params;

	const listFallback = t('aiEntityList', locale);
	const simTasks = new Map<string, TaskScheduleSnapshot>();
	for (const [id, snap] of existingTasksById) {
		simTasks.set(id, { ...snap });
	}
	for (const day of existingDays) {
		for (const item of day.tasks) {
			if (!simTasks.has(item.id)) {
				simTasks.set(item.id, {
					id: item.id,
					kind: item.kind,
					title: item.title,
					completed: item.completed,
					scheduledDate: day.date,
					startMinute: item.startMinute,
					durationMinutes: item.durationMinutes,
					listId: null
				});
			}
		}
	}

	const actionDiffs: Record<number, AiActionDiff> = {};
	const actionWarnings: Record<number, string[]> = {};
	const touchedByIndex: { index: number; id: string; date: string; start: number; end: number }[] = [];

	let createdCount = 0;
	let movedCount = 0;
	let updatedCount = 0;
	let deletedCount = 0;
	let totalScheduledMinutes = 0;

	actions.forEach((action, idx) => {
		if (action.type === 'create_task') {
			createdCount++;
			const hasListTarget = Boolean(action.listId || action.listTitle);
			const targetDate = !hasListTarget ? (action.scheduledDate ?? todayKey) : null;
			const startMinute = !hasListTarget ? (action.startMinute ?? null) : null;
			const durationMinutes =
				startMinute !== null ? (action.durationMinutes ?? 60) : (action.durationMinutes ?? null);
			const simId = `__sim_create_${idx}`;
			simTasks.set(simId, {
				id: simId,
				kind: action.kind === 'event' ? 'event' : 'task',
				title: action.title,
				completed: false,
				scheduledDate: targetDate,
				startMinute,
				durationMinutes,
				listId: hasListTarget ? (action.listId ?? action.listTitle ?? '__list') : null
			});
			actionDiffs[idx] = { kind: 'new', targetDate };
			if (targetDate && startMinute !== null) {
				const dur = durationMinutes ?? 60;
				totalScheduledMinutes += dur;
				touchedByIndex.push({
					index: idx,
					id: simId,
					date: targetDate,
					start: startMinute,
					end: Math.min(1440, startMinute + dur)
				});
			}
			return;
		}

		if (action.type === 'move_task') {
			movedCount++;
			const prev = simTasks.get(action.taskId);
			const hasListTarget = Boolean(action.listId || action.listTitle);
			const nextDate = hasListTarget ? null : (action.scheduledDate ?? prev?.scheduledDate ?? null);
			const nextStart = hasListTarget
				? null
				: action.startMinute !== undefined
					? action.startMinute
					: (prev?.startMinute ?? null);
			const nextDur = hasListTarget
				? null
				: action.durationMinutes !== undefined
					? action.durationMinutes
					: nextStart !== null
						? (prev?.durationMinutes ?? 60)
						: (prev?.durationMinutes ?? null);

			if (prev) {
				const sameDay = prev.scheduledDate !== null && prev.scheduledDate === nextDate;
				const before = prev.scheduledDate
					? formatDaySlotLabel(
							prev.scheduledDate,
							prev.startMinute,
							prev.durationMinutes,
							locale,
							timeFormat,
							!sameDay
						)
					: listFallback;
				const after = hasListTarget
					? (action.listTitle ?? listFallback)
					: formatDaySlotLabel(nextDate, nextStart, nextDur, locale, timeFormat, !sameDay);

				actionDiffs[idx] = {
					kind: 'moved',
					before,
					after,
					targetDate: nextDate
				};

				prev.scheduledDate = nextDate;
				prev.startMinute = nextStart;
				prev.durationMinutes = nextDur;
				if (hasListTarget) {
					prev.listId = action.listId ?? action.listTitle ?? '__list';
				} else {
					prev.listId = null;
				}
			} else {
				actionDiffs[idx] = { kind: 'moved', targetDate: nextDate };
			}

			if (nextDate && nextStart !== null) {
				const dur = nextDur ?? 60;
				totalScheduledMinutes += dur;
				touchedByIndex.push({
					index: idx,
					id: action.taskId,
					date: nextDate,
					start: nextStart,
					end: Math.min(1440, nextStart + dur)
				});
			}
			return;
		}

		if (action.type === 'update_task') {
			updatedCount++;
			const prev = simTasks.get(action.taskId);
			if (prev) {
				const prevStart = prev.startMinute;
				const prevDur = prev.durationMinutes;
				const nextStart = action.startMinute !== undefined ? action.startMinute : prevStart;
				const nextDur =
					action.durationMinutes !== undefined
						? action.durationMinutes
						: nextStart !== null
							? (prevDur ?? 60)
							: prevDur;

				const timeChanged = nextStart !== prevStart || nextDur !== prevDur;
				actionDiffs[idx] = {
					kind: 'updated',
					before: timeChanged
						? formatDaySlotLabel(prev.scheduledDate, prevStart, prevDur, locale, timeFormat, false)
						: null,
					after: timeChanged
						? formatDaySlotLabel(prev.scheduledDate, nextStart, nextDur, locale, timeFormat, false)
						: null,
					targetDate: prev.scheduledDate
				};

				if (action.title) prev.title = action.title;
				prev.startMinute = nextStart;
				prev.durationMinutes = nextDur;

				if (timeChanged && prev.scheduledDate && nextStart !== null) {
					const dur = nextDur ?? 60;
					touchedByIndex.push({
						index: idx,
						id: prev.id,
						date: prev.scheduledDate,
						start: nextStart,
						end: Math.min(1440, nextStart + dur)
					});
				}
			} else {
				actionDiffs[idx] = { kind: 'updated' };
			}
			return;
		}

		if (action.type === 'complete_task') {
			const prev = simTasks.get(action.taskId);
			if (prev) prev.completed = action.completed;
			actionDiffs[idx] = { kind: 'completed', targetDate: prev?.scheduledDate ?? null };
			return;
		}

		if (action.type === 'delete_task') {
			deletedCount++;
			const prev = simTasks.get(action.taskId);
			actionDiffs[idx] = { kind: 'deleted', targetDate: prev?.scheduledDate ?? null };
			simTasks.delete(action.taskId);
			return;
		}

		actionDiffs[idx] = { kind: 'other' };
	});

	// Group final pending timed intervals by date to check overlaps, buffer, & daily overload
	const timedByDate = new Map<string, TimedInterval[]>();
	for (const task of simTasks.values()) {
		if (task.completed || !task.scheduledDate || task.startMinute === null) continue;
		const start = Math.max(0, Math.min(1439, task.startMinute));
		const dur = task.durationMinutes && task.durationMinutes > 0 ? task.durationMinutes : 60;
		const end = Math.min(1440, start + dur);
		const arr = timedByDate.get(task.scheduledDate);
		const iv: TimedInterval = { id: task.id, kind: task.kind ?? 'task', title: task.title, start, end };
		if (arr) arr.push(iv);
		else timedByDate.set(task.scheduledDate, [iv]);
	}

	let conflictCount = 0;
	const overlaps: ProposalOverlapDetail[] = [];
	for (const item of touchedByIndex) {
		const warnings: string[] = [];
		const dayIntervals = timedByDate.get(item.date) ?? [];
		const colliding = dayIntervals.filter(
			(other) => other.id !== item.id && item.start < other.end && item.end > other.start
		);
		if (colliding.length > 0) {
			conflictCount++;
			for (const c of colliding) {
				overlaps.push({
					actionIndex: item.index,
					date: item.date,
					collidingId: c.id,
					collidingTitle: c.title,
					collidingKind: c.kind ?? 'task'
				});
			}
			const eventLabel = t('aiKindEventLabel', locale);
			const names = colliding
				.map((c) => (c.kind === 'event' ? `"${c.title}" (${eventLabel})` : `"${c.title}"`))
				.join(', ');
			warnings.push(t('aiWarnOverlap', locale).replace('{names}', names));
		} else if (behavior.bufferMinutes > 0) {
			const tooClose = dayIntervals.filter((other) => {
				if (other.id === item.id) return false;
				const gapAfterOther = item.start - other.end;
				const gapBeforeOther = other.start - item.end;
				return (
					(gapAfterOther >= 0 && gapAfterOther < behavior.bufferMinutes) ||
					(gapBeforeOther >= 0 && gapBeforeOther < behavior.bufferMinutes)
				);
			});
			if (tooClose.length > 0) {
				const names = tooClose.map((c) => `"${c.title}"`).join(', ');
				warnings.push(
					t('aiWarnBuffer', locale)
						.replace('{minutes}', String(behavior.bufferMinutes))
						.replace('{names}', names)
				);
			}
		}
		if (item.date === todayKey && item.start < nowMinute) {
			warnings.push(t('aiWarnPastTime', locale));
		}
		const dayBusy = dayIntervals.reduce((sum, iv) => sum + (iv.end - iv.start), 0);
		if (dayBusy > behavior.maxDailyHours * 60) {
			warnings.push(
				t('aiWarnDailyLimit', locale).replace('{hours}', String(behavior.maxDailyHours))
			);
		}
		if (warnings.length > 0) {
			actionWarnings[item.index] = warnings;
		}
	}

	return {
		actionDiffs,
		actionWarnings,
		overlaps,
		summary: {
			createdCount,
			movedCount,
			updatedCount,
			deletedCount,
			conflictCount,
			totalScheduledMinutes
		}
	};
}

function classifyHeadingSection(headingText: string, locale: Locale): AiMemorySection | null {
	const norm = headingText.trim().toLowerCase();
	const localizedFacts = t('aiMemorySectionFacts', locale).trim().toLowerCase();
	const localizedPrefs = t('aiMemorySectionPreferences', locale).trim().toLowerCase();
	const localizedRules = t('aiMemorySectionRules', locale).trim().toLowerCase();

	if (
		norm === localizedFacts ||
		norm.includes(localizedFacts) ||
		norm.includes('hecho') ||
		norm.includes('context') ||
		norm.includes('fact')
	) {
		return 'facts';
	}
	if (norm === localizedPrefs || norm.includes(localizedPrefs) || norm.includes('preferen')) {
		return 'preferences';
	}
	if (
		norm === localizedRules ||
		norm.includes(localizedRules) ||
		norm.includes('regla') ||
		norm.includes('rule') ||
		norm.includes('horario') ||
		norm.includes('hour') ||
		norm.includes('rutina') ||
		norm.includes('routine')
	) {
		return 'rules';
	}
	return null;
}

function defaultHeadingForSection(section: AiMemorySection, locale: Locale): string {
	if (section === 'facts') return `## ${t('aiMemorySectionFacts', locale)}`;
	if (section === 'preferences') return `## ${t('aiMemorySectionPreferences', locale)}`;
	return `## ${t('aiMemorySectionRules', locale)}`;
}

function normalizeBulletText(line: string): string {
	return line
		.replace(/^\s*[-*•]\s*/, '')
		.trim()
		.toLowerCase();
}

export function applyMemoryUpdatesToMarkdown(
	currentMarkdown: string,
	updates: AiMemoryUpdate[],
	locale: Locale
): { nextMarkdown: string; applied: AiMemoryAppliedChange[] } {
	if (updates.length === 0) {
		return { nextMarkdown: currentMarkdown, applied: [] };
	}

	const lines = currentMarkdown.trim() ? currentMarkdown.split(/\r?\n/) : [];
	const applied: AiMemoryAppliedChange[] = [];

	const findSectionBounds = (section: AiMemorySection): { headerIdx: number; endIdx: number } | null => {
		let headerIdx = -1;
		for (let i = 0; i < lines.length; i++) {
			const m = /^#{1,3}\s+(.+)$/.exec(lines[i]);
			if (!m) continue;
			if (classifyHeadingSection(m[1], locale) === section) {
				headerIdx = i;
				break;
			}
		}
		if (headerIdx === -1) return null;
		let endIdx = lines.length;
		for (let i = headerIdx + 1; i < lines.length; i++) {
			if (/^#{1,3}\s+/.test(lines[i])) {
				endIdx = i;
				break;
			}
		}
		return { headerIdx, endIdx };
	};

	const ensureSectionBounds = (section: AiMemorySection): { headerIdx: number; endIdx: number } => {
		const existing = findSectionBounds(section);
		if (existing) return existing;
		if (lines.length > 0 && lines[lines.length - 1].trim() !== '') {
			lines.push('');
		}
		const headerIdx = lines.length;
		lines.push(defaultHeadingForSection(section, locale));
		return { headerIdx, endIdx: lines.length };
	};

	const insertBulletInSection = (section: AiMemorySection, text: string): boolean => {
		const cleanText = text.replace(/^\s*[-*•]\s*/, '').trim();
		if (!cleanText) return false;
		const normTarget = cleanText.toLowerCase();
		const { headerIdx, endIdx } = ensureSectionBounds(section);

		// Remove empty placeholder "- " lines inside the section and check duplicates
		for (let i = headerIdx + 1; i < endIdx; i++) {
			const trimmed = lines[i].trim();
			if (trimmed === '-' || trimmed === '*' || trimmed === '•') {
				lines.splice(i, 1);
				i--;
				continue;
			}
			if (normalizeBulletText(lines[i]) === normTarget) {
				return false;
			}
		}

		const updatedBounds = findSectionBounds(section)!;
		let insertAt = updatedBounds.endIdx;
		while (insertAt > updatedBounds.headerIdx + 1 && lines[insertAt - 1].trim() === '') {
			insertAt--;
		}
		lines.splice(insertAt, 0, `- ${cleanText}`);
		return true;
	};

	for (const upd of updates) {
		if (upd.op === 'add') {
			const clean = upd.text.replace(/^\s*[-*•]\s*/, '').trim();
			if (insertBulletInSection(upd.section, clean)) {
				applied.push({ op: 'add', section: upd.section, text: clean });
			}
			continue;
		}

		if (upd.op === 'replace') {
			const needle = upd.match.trim().toLowerCase();
			const cleanNew = upd.text.replace(/^\s*[-*•]\s*/, '').trim();
			if (!cleanNew) continue;
			let matchedIdx = -1;
			if (needle) {
				for (let i = 0; i < lines.length; i++) {
					if (/^#{1,3}\s+/.test(lines[i])) continue;
					if (normalizeBulletText(lines[i]).includes(needle)) {
						matchedIdx = i;
						break;
					}
				}
			}
			if (matchedIdx !== -1) {
				const newLine = `- ${cleanNew}`;
				if (lines[matchedIdx].trim() !== newLine) {
					lines[matchedIdx] = newLine;
					applied.push({ op: 'replace', section: upd.section, text: cleanNew });
				}
			} else {
				const targetSection = upd.section ?? 'preferences';
				if (insertBulletInSection(targetSection, cleanNew)) {
					applied.push({ op: 'add', section: targetSection, text: cleanNew });
				}
			}
			continue;
		}

		if (upd.op === 'remove') {
			const needle = upd.match.trim().toLowerCase();
			if (!needle) continue;
			let removedText: string | null = null;
			for (let i = lines.length - 1; i >= 0; i--) {
				if (/^#{1,3}\s+/.test(lines[i])) continue;
				const norm = normalizeBulletText(lines[i]);
				if (norm && norm.includes(needle)) {
					removedText = lines[i].replace(/^\s*[-*•]\s*/, '').trim();
					lines.splice(i, 1);
				}
			}
			if (removedText) {
				applied.push({ op: 'remove', text: removedText });
			}
		}
	}

	const nextMarkdown = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
	return { nextMarkdown, applied };
}
