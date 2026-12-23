import { nowUtcMs, uuidv7 } from './id';
import { buildRRule, parseRRule } from './recurrence';
import type { RecurrenceRule, Space, Task, TaskList } from './types';
import { validateTaskInvariants } from './validation';

export interface BackupPayload {
	version: 3;
	exportedAt: number;
	spaces: Space[];
	lists: TaskList[];
	tasks: Task[];
	recurrenceRules: RecurrenceRule[];
	aiBehaviorJson?: string | null;
	aiMemoryMarkdown?: string | null;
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

function parseV2IsoDate(raw: unknown): string | null {
	if (typeof raw !== 'string') return null;
	const trimmed = raw.trim();
	if (!trimmed) return null;
	const prefixMatch = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
	if (prefixMatch) return prefixMatch[1];
	return normalizeV2DateKey(trimmed);
}

function parseV2RRule(rawRule: unknown): string | null {
	if (typeof rawRule !== 'string') return null;
	const lines = rawRule
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter(Boolean);
	const rruleLine =
		lines.find((line) => /^RRULE:/i.test(line)) ??
		lines.find((line) => /\bFREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)\b/i.test(line));
	if (!rruleLine) return null;
	const cleaned = rruleLine.replace(/^RRULE:/i, '').trim();
	if (!/\bFREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)\b/i.test(cleaned)) return null;
	return buildRRule(parseRRule(cleaned));
}

function extractV2Subtasks(item: Record<string, unknown>): string[] {
	const rawSubs = Array.isArray(item.subTaskList)
		? item.subTaskList
		: Array.isArray(item.subtasks)
			? item.subtasks
			: [];
	const out: string[] = [];
	for (const subEntry of rawSubs) {
		if (!subEntry || typeof subEntry !== 'object') continue;
		const sub = subEntry as Record<string, unknown>;
		const subTitle = (
			typeof sub.text === 'string'
				? sub.text
				: typeof sub.title === 'string'
					? sub.title
					: ''
		).trim();
		if (subTitle) out.push(subTitle);
	}
	return out;
}

function extractV2Items(
	rawItems: unknown,
	container: { listId: string } | { scheduledDate: string },
	now: number,
	outTasks: Task[],
	recurrenceIdMap?: Map<string, string>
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
		const notes =
			typeof item.notes === 'string' && item.notes.trim()
				? item.notes.trim()
				: typeof item.desc === 'string' && item.desc.trim()
					? item.desc.trim()
					: null;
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
		const mappedRecurrenceId =
			isDay && typeof item.repeatingEvent === 'string'
				? (recurrenceIdMap?.get(item.repeatingEvent) ?? null)
				: null;

		const rootId = uuidv7();
		const rootTask: Task = {
			id: rootId,
			kind: 'task',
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
			recurrenceId: mappedRecurrenceId,
			occurrenceDate: mappedRecurrenceId && isDay ? container.scheduledDate : null,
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
				kind: 'task',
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

function parseV2CustomListDefs(rawValue: unknown): Record<string, unknown>[] | null {
	if (Array.isArray(rawValue)) {
		return rawValue.filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object'));
	}
	if (typeof rawValue === 'string' && rawValue.trim()) {
		try {
			const parsed = JSON.parse(rawValue) as unknown;
			if (Array.isArray(parsed)) {
				return parsed.filter(
					(e): e is Record<string, unknown> => Boolean(e && typeof e === 'object')
				);
			}
		} catch {
			return null;
		}
	}
	return null;
}

function parseV2Backup(raw: Record<string, unknown>): BackupPayload | null {
	const hasWtdbTodoLists = raw.todoLists && typeof raw.todoLists === 'object' && !Array.isArray(raw.todoLists);
	const hasLegacyTodoList = raw.todoList && typeof raw.todoList === 'object' && !Array.isArray(raw.todoList);
	const customListDefs = parseV2CustomListDefs(raw.customTodoListIds);
	const rawCustomLists = Array.isArray(raw.cList)
		? raw.cList
		: Array.isArray(raw.customLists)
			? raw.customLists
			: null;

	if (!hasWtdbTodoLists && !hasLegacyTodoList && !customListDefs && !rawCustomLists) {
		return null;
	}

	const now = nowUtcMs();
	const lists: TaskList[] = [];
	const tasks: Task[] = [];
	const recurrenceRules: RecurrenceRule[] = [];
	const recurrenceIdMap = new Map<string, string>();
	const v2ListIdMap = new Map<string, string>();

	// WeekToDo v2 (.wtdb) recurrence rules
	if (raw.repeating_events && typeof raw.repeating_events === 'object' && !Array.isArray(raw.repeating_events)) {
		for (const [v2RuleId, rawRuleEntry] of Object.entries(
			raw.repeating_events as Record<string, unknown>
		)) {
			if (!rawRuleEntry || typeof rawRuleEntry !== 'object') continue;
			const entry = rawRuleEntry as Record<string, unknown>;
			const rrule = parseV2RRule(entry.repeating_rule);
			const data =
				entry.data && typeof entry.data === 'object'
					? (entry.data as Record<string, unknown>)
					: null;
			const rawTitle =
				typeof data?.text === 'string'
					? data.text
					: typeof data?.title === 'string'
						? data.title
						: '';
			const title = rawTitle.trim();
			const startDate =
				parseV2IsoDate(entry.start_date) ??
				(typeof data?.listId === 'string' ? normalizeV2DateKey(data.listId) : null);
			if (!rrule || !title || !startDate) continue;

			const endDate = parseV2IsoDate(entry.end_date);
			const startMinute = parseV2Time(data?.time);
			const durationMinutes =
				typeof data?.duration === 'number' && data.duration > 0
					? Math.round(data.duration)
					: startMinute !== null
						? 60
						: null;
			const notes =
				typeof data?.notes === 'string' && data.notes.trim()
					? data.notes.trim()
					: typeof data?.desc === 'string' && data.desc.trim()
						? data.desc.trim()
						: null;
			const color =
				typeof data?.color === 'string' && data.color.trim() && data.color !== 'none'
					? data.color
					: null;
			const ruleId = uuidv7();
			recurrenceRules.push({
				id: ruleId,
				kind: 'task',
				title,
				notes,
				rrule,
				startDate,
				endDate,
				startMinute,
				durationMinutes,
				color,
				reminderOffsetMinutes: null,
				linkedListId: null,
				linkedSpaceId: null,
				subtaskTemplates: data ? extractV2Subtasks(data) : [],
				updatedAt: now,
				deletedAt: null
			});
			recurrenceIdMap.set(v2RuleId, ruleId);
		}
	}

	// .wtdb custom lists (`customTodoListIds`)
	if (customListDefs) {
		customListDefs.forEach((def) => {
			const rawKey = typeof def.listId === 'string' ? def.listId.trim() : '';
			const listName = (
				typeof def.listName === 'string'
					? def.listName
					: typeof def.title === 'string'
						? def.title
						: rawKey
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
				sortOrder: (lists.length + 1) * 1000,
				isArchived: false,
				updatedAt: now,
				deletedAt: null
			});
			if (rawKey) {
				v2ListIdMap.set(rawKey, listId);
			}
		});
	}

	// Legacy alternate custom list format (`cList` / `customLists`)
	if (rawCustomLists) {
		rawCustomLists.forEach((entry) => {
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
				sortOrder: (lists.length + 1) * 1000,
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

	// .wtdb `todoLists` mixes YYYYMMDD date keys and custom list IDs
	if (hasWtdbTodoLists) {
		const todoLists = raw.todoLists as Record<string, unknown>;
		for (const [rawKey, items] of Object.entries(todoLists)) {
			const mappedListId = v2ListIdMap.get(rawKey);
			if (mappedListId) {
				extractV2Items(items, { listId: mappedListId }, now, tasks);
				continue;
			}
			const dateKey = normalizeV2DateKey(rawKey);
			if (dateKey) {
				extractV2Items(items, { scheduledDate: dateKey }, now, tasks, recurrenceIdMap);
				continue;
			}
			if (Array.isArray(items) && items.length > 0) {
				const listId = uuidv7();
				lists.push({
					id: listId,
					spaceId: null,
					title: rawKey.trim() || 'Lista v2',
					description: null,
					color: null,
					icon: null,
					dueDate: null,
					sortOrder: (lists.length + 1) * 1000,
					isArchived: false,
					updatedAt: now,
					deletedAt: null
				});
				v2ListIdMap.set(rawKey, listId);
				extractV2Items(items, { listId }, now, tasks);
			}
		}
	}

	if (hasLegacyTodoList) {
		const todoList = raw.todoList as Record<string, unknown>;
		for (const [rawKey, dayItems] of Object.entries(todoList)) {
			const dateKey = normalizeV2DateKey(rawKey);
			if (!dateKey) continue;
			extractV2Items(dayItems, { scheduledDate: dateKey }, now, tasks, recurrenceIdMap);
		}
	}

	return {
		version: 3,
		exportedAt: now,
		spaces: [],
		lists,
		tasks,
		recurrenceRules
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
			recurrenceRules,
			...(typeof obj.aiBehaviorJson === 'string' ? { aiBehaviorJson: obj.aiBehaviorJson } : {}),
			...(typeof obj.aiMemoryMarkdown === 'string'
				? { aiMemoryMarkdown: obj.aiMemoryMarkdown }
				: {})
		};
	}

	const v2 = parseV2Backup(obj);
	if (v2) return v2;

	throw new Error('Formato de respaldo no reconocido.');
}
