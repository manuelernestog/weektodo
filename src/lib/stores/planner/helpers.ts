import type { SearchTaskMatch } from '$lib/db';
import { addDays, todayDateKey } from '$lib/domain/dates';
import { computeReminderEpochMs } from '$lib/domain/notifications';
import { expandRecurrenceInRange, makeVirtualTaskId } from '$lib/domain/recurrence';
import type { RecurrenceRule, Task, TaskList } from '$lib/domain/types';
import { uiStore } from '../ui.svelte';
import type { VirtualSubtaskRef } from './types';

export const VIRTUAL_SUB_PREFIX = 'virtualsub:';
export const EMPTY_TASKS: Task[] = [];
export const EMPTY_LISTS: TaskList[] = [];

export function compareTasksByOrder(a: Task, b: Task): number {
	return a.sortOrder - b.sortOrder || a.id.localeCompare(b.id);
}

export function makeVirtualSubtaskId(
	ruleId: string,
	occurrenceDate: string,
	index: number
): string {
	return `${VIRTUAL_SUB_PREFIX}${ruleId}:${occurrenceDate}:${index}`;
}

export function parseVirtualSubtaskId(id: string): VirtualSubtaskRef | null {
	if (!id.startsWith(VIRTUAL_SUB_PREFIX)) return null;
	const rest = id.slice(VIRTUAL_SUB_PREFIX.length);
	const parts = rest.split(':');
	if (parts.length !== 3) return null;
	const index = Number(parts[2]);
	if (!Number.isInteger(index) || index < 0) return null;
	return { ruleId: parts[0], occurrenceDate: parts[1], index };
}

export function buildWeekTasksWithVirtuals(
	realTasks: Task[],
	rules: RecurrenceRule[],
	startDate: string,
	endDate: string
): Task[] {
	// Track materialized occurrences (including skipped) so virtual projection omits them
	const materializedKeys = new Set<string>();
	const visibleRootIds = new Set<string>();
	const visibleReal: Task[] = [];

	for (const t of realTasks) {
		if (t.parentId === null) {
			if (t.recurrenceId && t.occurrenceDate) {
				materializedKeys.add(`${t.recurrenceId}:${t.occurrenceDate}`);
			}
			if (!t.isSkipped) {
				visibleRootIds.add(t.id);
				visibleReal.push(t);
			}
		}
	}
	for (const t of realTasks) {
		if (t.parentId !== null && visibleRootIds.has(t.parentId)) {
			visibleReal.push(t);
		}
	}

	const virtualTasks: Task[] = [];
	for (const rule of rules) {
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
					id: makeVirtualSubtaskId(rule.id, dateKey, idx),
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

	return [...visibleReal, ...virtualTasks];
}

export function indexRootTasksByDay(weekTasks: Task[]): Map<string, Task[]> {
	const map = new Map<string, Task[]>();
	for (const t of weekTasks) {
		if (t.parentId !== null || t.scheduledDate === null) continue;
		let bucket = map.get(t.scheduledDate);
		if (!bucket) {
			bucket = [];
			map.set(t.scheduledDate, bucket);
		}
		bucket.push(t);
	}
	for (const bucket of map.values()) bucket.sort(compareTasksByOrder);
	return map;
}

export function indexRootTasksByList(listTasks: Task[]): Map<string, Task[]> {
	const map = new Map<string, Task[]>();
	for (const t of listTasks) {
		if (t.parentId !== null || t.listId === null) continue;
		let bucket = map.get(t.listId);
		if (!bucket) {
			bucket = [];
			map.set(t.listId, bucket);
		}
		bucket.push(t);
	}
	for (const bucket of map.values()) bucket.sort(compareTasksByOrder);
	return map;
}

export function indexSubtasksByParent(sources: Task[][]): Map<string, Task[]> {
	const map = new Map<string, Task[]>();
	for (const source of sources) {
		if (source.length === 0) continue;
		const added = new Map<string, Task[]>();
		for (const t of source) {
			if (t.parentId === null || map.has(t.parentId)) continue;
			let bucket = added.get(t.parentId);
			if (!bucket) {
				bucket = [];
				added.set(t.parentId, bucket);
			}
			bucket.push(t);
		}
		for (const [parentId, bucket] of added) {
			bucket.sort(compareTasksByOrder);
			map.set(parentId, bucket);
		}
	}
	return map;
}

export function indexMergedLinked(
	listTasks: Task[],
	linkedTasks: Task[]
): { rootsByList: Map<string, Task[]>; subtasksByParent: Map<string, Task[]> } {
	const rootsByList = new Map<string, Task[]>();
	const subtasksByParent = new Map<string, Task[]>();
	const pool: Iterable<Task> =
		linkedTasks.length === 0
			? listTasks
			: (() => {
					const map = new Map<string, Task>();
					for (const t of listTasks) map.set(t.id, t);
					for (const t of linkedTasks) map.set(t.id, t);
					return map.values();
				})();
	for (const t of pool) {
		if (t.parentId === null) {
			if (t.listId === null) continue;
			let bucket = rootsByList.get(t.listId);
			if (!bucket) {
				bucket = [];
				rootsByList.set(t.listId, bucket);
			}
			bucket.push(t);
		} else {
			let bucket = subtasksByParent.get(t.parentId);
			if (!bucket) {
				bucket = [];
				subtasksByParent.set(t.parentId, bucket);
			}
			bucket.push(t);
		}
	}
	for (const bucket of rootsByList.values()) bucket.sort(compareTasksByOrder);
	for (const bucket of subtasksByParent.values()) bucket.sort(compareTasksByOrder);
	return { rootsByList, subtasksByParent };
}

export interface SearchNavDeps {
	allLists: TaskList[];
	weekTasks: Task[];
	goToDate(dateKey: string): Promise<void>;
	setActiveSpace(spaceId: string | null): Promise<void>;
}

export async function navigateSearchTaskResult(
	deps: SearchNavDeps,
	match: SearchTaskMatch
): Promise<void> {
	const rootTask = match.parentTask ?? match.task;
	if (rootTask.scheduledDate) {
		if (uiStore.layoutMode === 'lists') uiStore.setLayoutMode('split');
		uiStore.setMobileTab('week');
		await deps.goToDate(rootTask.scheduledDate);
		uiStore.openTaskDetail(rootTask.id);
		return;
	}
	if (rootTask.listId) {
		const list = deps.allLists.find((l) => l.id === rootTask.listId);
		if (uiStore.layoutMode === 'week') uiStore.setLayoutMode('split');
		uiStore.setMobileTab('lists');
		await deps.setActiveSpace(list?.spaceId ?? null);
		uiStore.openTaskDetail(rootTask.id);
	}
}

export async function navigateSearchRuleResult(
	deps: SearchNavDeps,
	rule: RecurrenceRule
): Promise<void> {
	const today = todayDateKey();
	const upcoming = expandRecurrenceInRange(rule, today, addDays(today, 366));
	const targetDate = upcoming[0] ?? rule.endDate ?? rule.startDate;
	if (uiStore.layoutMode === 'lists') uiStore.setLayoutMode('split');
	uiStore.setMobileTab('week');
	await deps.goToDate(targetDate);
	const existing = deps.weekTasks.find(
		(t) =>
			t.parentId === null &&
			t.recurrenceId === rule.id &&
			(t.occurrenceDate === targetDate || t.scheduledDate === targetDate)
	);
	uiStore.openTaskDetail(existing ? existing.id : makeVirtualTaskId(rule.id, targetDate));
}

export async function navigateSearchListResult(
	deps: Pick<SearchNavDeps, 'setActiveSpace'>,
	list: TaskList
): Promise<void> {
	if (uiStore.layoutMode === 'week') uiStore.setLayoutMode('split');
	uiStore.setMobileTab('lists');
	await deps.setActiveSpace(list.spaceId);
}
