import { nowUtcMs, uuidv7 } from './id';
import type { RecurrenceRule, Space, Task, TaskList } from './types';
import { validateTaskInvariants } from './validation';

export interface BackupPayload {
	version: 3;
	exportedAt: number;
	spaces: Space[];
	lists: TaskList[];
	tasks: Task[];
	recurrenceRules: RecurrenceRule[];
}

export interface ImportBackupResult {
	spaces: number;
	lists: number;
	tasks: number;
}

function normalizeV2DateKey(rawKey: string): string | null {
	if (/^\d{4}-\d{2}-\d{2}$/.test(rawKey)) return rawKey;
	const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(rawKey);
	if (compact) return `${compact[1]}-${compact[2]}-${compact[3]}`;
	const ddmmyyyy = /^(\d{2})-(\d{2})-(\d{4})$/.exec(rawKey);
	if (ddmmyyyy) return `${ddmmyyyy[3]}-${ddmmyyyy[2]}-${ddmmyyyy[1]}`;
	return null;
}

function parseV2Time(rawTime: unknown): number | null {
	if (typeof rawTime !== 'string') return null;
	const m = /^(\d{1,2}):(\d{2})$/.exec(rawTime.trim());
	if (!m) return null;
	const hh = Number(m[1]);
	const mm = Number(m[2]);
	if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
	return hh * 60 + mm;
}

function extractV2Items(
	rawItems: unknown,
	container: { listId: string } | { scheduledDate: string },
	now: number,
	outTasks: Task[]
) {
	if (!Array.isArray(rawItems)) return;
	rawItems.forEach((entry, index) => {
		if (!entry || typeof entry !== 'object') return;
		const item = entry as Record<string, unknown>;
		const rawTitle =
			typeof item.text === 'string'
				? item.text
				: typeof item.title === 'string'
					? item.title
					: '';
		const title = rawTitle.trim();
		if (!title) return;

		const completed = Boolean(item.checked ?? item.completed);
		const notes = typeof item.notes === 'string' && item.notes.trim() ? item.notes : null;
		const color =
			typeof item.color === 'string' && item.color.trim() && item.color !== 'none'
				? item.color
				: null;
		const isDay = 'scheduledDate' in container;
		const startMinute = isDay ? parseV2Time(item.time) : null;
		const durationMinutes =
			typeof item.duration === 'number' && item.duration > 0
				? Math.round(item.duration)
				: startMinute !== null
					? 60
					: null;

		const rootId = uuidv7();
		const rootTask: Task = {
			id: rootId,
			parentId: null,
			title,
			notes,
			completed,
			completedAt: completed ? now : null,
			scheduledDate: isDay ? container.scheduledDate : null,
			startMinute,
			durationMinutes,
			color,
			reminderAt: null,
			listId: 'listId' in container ? container.listId : null,
			linkedListId: null,
			linkedSpaceId: null,
			recurrenceId: null,
			occurrenceDate: null,
			isSkipped: false,
			sortOrder: (index + 1) * 1000,
			updatedAt: now,
			deletedAt: null
		};
		validateTaskInvariants(rootTask, null);
		outTasks.push(rootTask);

		const rawSubs = Array.isArray(item.subTaskList)
			? item.subTaskList
			: Array.isArray(item.subtasks)
				? item.subtasks
				: [];

		rawSubs.forEach((subEntry, subIdx) => {
			if (!subEntry || typeof subEntry !== 'object') return;
			const sub = subEntry as Record<string, unknown>;
			const subTitle = (
				typeof sub.text === 'string'
					? sub.text
					: typeof sub.title === 'string'
						? sub.title
						: ''
			).trim();
			if (!subTitle) return;
			const subDone = Boolean(sub.checked ?? sub.completed);
			const subTask: Task = {
				id: uuidv7(),
				parentId: rootId,
				title: subTitle,
				notes: null,
				completed: subDone,
				completedAt: subDone ? now : null,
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
				sortOrder: (subIdx + 1) * 1000,
				updatedAt: now,
				deletedAt: null
			};
			validateTaskInvariants(subTask, rootTask);
			outTasks.push(subTask);
		});
	});
}

function parseV2Backup(raw: Record<string, unknown>): BackupPayload | null {
	const hasTodoList = raw.todoList && typeof raw.todoList === 'object';
	const rawCustomLists = Array.isArray(raw.cList)
		? raw.cList
		: Array.isArray(raw.customLists)
			? raw.customLists
			: null;

	if (!hasTodoList && !rawCustomLists) {
		return null;
	}

	const now = nowUtcMs();
	const lists: TaskList[] = [];
	const tasks: Task[] = [];

	if (rawCustomLists) {
		rawCustomLists.forEach((entry, idx) => {
			if (!entry || typeof entry !== 'object') return;
			const listObj = entry as Record<string, unknown>;
			const listName = (
				typeof listObj.listName === 'string'
					? listObj.listName
					: typeof listObj.title === 'string'
						? listObj.title
						: ''
			).trim();
			if (!listName) return;

			const listId = uuidv7();
			lists.push({
				id: listId,
				spaceId: null,
				title: listName,
				description: null,
				color: null,
				icon: null,
				dueDate: null,
				sortOrder: (idx + 1) * 1000,
				isArchived: false,
				updatedAt: now,
				deletedAt: null
			});

			const items = Array.isArray(listObj.list)
				? listObj.list
				: Array.isArray(listObj.tasks)
					? listObj.tasks
					: [];
			extractV2Items(items, { listId }, now, tasks);
		});
	}

	if (hasTodoList) {
		const todoList = raw.todoList as Record<string, unknown>;
		for (const [rawKey, dayItems] of Object.entries(todoList)) {
			const dateKey = normalizeV2DateKey(rawKey);
			if (!dateKey) continue;
			extractV2Items(dayItems, { scheduledDate: dateKey }, now, tasks);
		}
	}

	return {
		version: 3,
		exportedAt: now,
		spaces: [],
		lists,
		tasks,
		recurrenceRules: []
	};
}

export function parseBackupJson(rawText: string): BackupPayload {
	const parsed = JSON.parse(rawText) as unknown;
	if (!parsed || typeof parsed !== 'object') {
		throw new Error('JSON inválido.');
	}
	const obj = parsed as Record<string, unknown>;

	if (obj.version === 3 && Array.isArray(obj.lists) && Array.isArray(obj.tasks)) {
		const spaces = Array.isArray(obj.spaces) ? (obj.spaces as Space[]) : [];
		const lists = obj.lists as TaskList[];
		const tasks = obj.tasks as Task[];
		const recurrenceRules = Array.isArray(obj.recurrenceRules)
			? (obj.recurrenceRules as RecurrenceRule[])
			: [];

		const byId = new Map(tasks.map((t) => [t.id, t]));
		for (const task of tasks) {
			if (task.deletedAt !== null) continue;
			const parent = task.parentId ? (byId.get(task.parentId) ?? null) : null;
			validateTaskInvariants(task, parent);
		}

		return {
			version: 3,
			exportedAt: typeof obj.exportedAt === 'number' ? obj.exportedAt : nowUtcMs(),
			spaces,
			lists,
			tasks,
			recurrenceRules
		};
	}

	const v2 = parseV2Backup(obj);
	if (v2) return v2;

	throw new Error('Formato de respaldo no reconocido.');
}
