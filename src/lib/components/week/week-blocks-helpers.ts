import { computeBlockLayouts, type BlockLayout } from '$lib/domain/block-layout';
import type { WeekDayInfo } from '$lib/domain/dates';
import type { Task } from '$lib/domain/types';

export interface DayBlockData {
	rootTasks: Task[];
	completableCount: number;
	completedCount: number;
	untimed: Task[];
	timed: Task[];
	layouts: Map<string, BlockLayout>;
}

export function isBlockTaskVisible(
	task: Task,
	dateKey: string,
	hideCompleted: boolean,
	showCompletedByDay: Record<string, boolean>
): boolean {
	return (
		!hideCompleted ||
		Boolean(showCompletedByDay[dateKey]) ||
		task.kind === 'event' ||
		!task.completed
	);
}

export function buildDayBlockDataByDate(
	weekDays: WeekDayInfo[],
	getRootTasksForDay: (dateKey: string) => Task[],
	hideCompleted: boolean,
	showCompletedByDay: Record<string, boolean>
): Map<string, DayBlockData> {
	const map = new Map<string, DayBlockData>();
	for (const d of weekDays) {
		const rootTasks = getRootTasksForDay(d.dateKey);
		let completableCount = 0;
		let completedCount = 0;
		const untimed: Task[] = [];
		const timed: Task[] = [];
		for (const t of rootTasks) {
			if (t.kind !== 'event') {
				completableCount++;
				if (t.completed) completedCount++;
			}
			if (isBlockTaskVisible(t, d.dateKey, hideCompleted, showCompletedByDay)) {
				if (t.startMinute === null) {
					untimed.push(t);
				} else {
					timed.push(t);
				}
			}
		}
		map.set(d.dateKey, {
			rootTasks,
			completableCount,
			completedCount,
			untimed,
			timed,
			layouts: computeBlockLayouts(timed)
		});
	}
	return map;
}

export function computeEffectiveStartHour(
	weekTasks: Task[],
	blockStartHour: number,
	hideCompleted: boolean,
	showCompletedByDay: Record<string, boolean>
): number {
	let minHour = blockStartHour;
	for (const t of weekTasks) {
		if (
			t.parentId === null &&
			t.startMinute !== null &&
			t.scheduledDate &&
			isBlockTaskVisible(t, t.scheduledDate, hideCompleted, showCompletedByDay)
		) {
			minHour = Math.min(minHour, Math.floor(t.startMinute / 60));
		}
	}
	return Math.max(0, minHour);
}

export function computeEffectiveEndHour(
	weekTasks: Task[],
	blockEndHour: number,
	effectiveStartHour: number,
	hideCompleted: boolean,
	showCompletedByDay: Record<string, boolean>
): number {
	let maxHour = blockEndHour;
	for (const t of weekTasks) {
		if (
			t.parentId === null &&
			t.startMinute !== null &&
			t.scheduledDate &&
			isBlockTaskVisible(t, t.scheduledDate, hideCompleted, showCompletedByDay)
		) {
			const dur = t.durationMinutes && t.durationMinutes > 0 ? t.durationMinutes : 60;
			const endHour = Math.floor(Math.max(t.startMinute, t.startMinute + dur - 1) / 60);
			maxHour = Math.max(maxHour, endHour);
		}
	}
	return Math.min(23, Math.max(effectiveStartHour, maxHour));
}

export function resolveSlotStartMinute(
	event: MouseEvent | DragEvent,
	hour: number,
	compactBlocks: boolean
): number {
	if (compactBlocks) return hour * 60;
	const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
	const offsetY = event.clientY - rect.top;
	return offsetY >= rect.height / 2 ? hour * 60 + 30 : hour * 60;
}
