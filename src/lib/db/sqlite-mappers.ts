import type {
	RecurrenceRule,
	Space,
	SyncEntityType,
	SyncOp,
	SyncOpAction,
	Task,
	TaskList
} from '$lib/domain/types';

export interface SpaceRow {
	id: string;
	title: string;
	color: string | null;
	icon: string | null;
	sort_order: number;
	is_archived: number;
	updated_at: number;
	deleted_at: number | null;
}

export interface ListRow {
	id: string;
	space_id: string | null;
	title: string;
	description: string | null;
	color: string | null;
	icon: string | null;
	due_date: string | null;
	sort_order: number;
	is_archived: number;
	updated_at: number;
	deleted_at: number | null;
}

export interface TaskRow {
	id: string;
	kind: string | null;
	parent_id: string | null;
	title: string;
	notes: string | null;
	completed: number;
	completed_at: number | null;
	scheduled_date: string | null;
	start_minute: number | null;
	duration_minutes: number | null;
	color: string | null;
	reminder_at: number | null;
	list_id: string | null;
	linked_list_id: string | null;
	linked_space_id: string | null;
	recurrence_id: string | null;
	occurrence_date: string | null;
	is_skipped: number;
	sort_order: number;
	updated_at: number;
	deleted_at: number | null;
}

export interface RecurrenceRuleRow {
	id: string;
	kind: string | null;
	title: string;
	notes: string | null;
	rrule: string;
	start_date: string;
	end_date: string | null;
	start_minute: number | null;
	duration_minutes: number | null;
	color: string | null;
	reminder_offset_minutes: number | null;
	linked_list_id: string | null;
	linked_space_id: string | null;
	subtask_templates_json: string | null;
	updated_at: number;
	deleted_at: number | null;
}

export interface SyncOpRow {
	op_id: string;
	entity: SyncEntityType;
	entity_id: string;
	action: SyncOpAction;
	payload_json: string;
	hlc_timestamp: string;
	device_id: string;
	synced_at: number | null;
}

export function mapSpace(row: SpaceRow): Space {
	return {
		id: row.id,
		title: row.title,
		color: row.color,
		icon: row.icon,
		sortOrder: row.sort_order,
		isArchived: row.is_archived === 1,
		updatedAt: row.updated_at,
		deletedAt: row.deleted_at
	};
}

export function mapList(row: ListRow): TaskList {
	return {
		id: row.id,
		spaceId: row.space_id,
		title: row.title,
		description: row.description,
		color: row.color,
		icon: row.icon,
		dueDate: row.due_date,
		sortOrder: row.sort_order,
		isArchived: row.is_archived === 1,
		updatedAt: row.updated_at,
		deletedAt: row.deleted_at
	};
}

export function mapTask(row: TaskRow): Task {
	return {
		id: row.id,
		kind: row.kind === 'event' ? 'event' : 'task',
		parentId: row.parent_id,
		title: row.title,
		notes: row.notes,
		completed: row.completed === 1,
		completedAt: row.completed_at,
		scheduledDate: row.scheduled_date,
		startMinute: row.start_minute,
		durationMinutes: row.duration_minutes,
		color: row.color,
		reminderAt: row.reminder_at,
		listId: row.list_id,
		linkedListId: row.linked_list_id,
		linkedSpaceId: row.linked_space_id,
		recurrenceId: row.recurrence_id,
		occurrenceDate: row.occurrence_date,
		isSkipped: row.is_skipped === 1,
		sortOrder: row.sort_order,
		updatedAt: row.updated_at,
		deletedAt: row.deleted_at
	};
}

export function mapRecurrenceRule(row: RecurrenceRuleRow): RecurrenceRule {
	let subtaskTemplates: string[] = [];
	if (row.subtask_templates_json) {
		try {
			const parsed = JSON.parse(row.subtask_templates_json);
			if (Array.isArray(parsed)) {
				subtaskTemplates = parsed.filter((v): v is string => typeof v === 'string');
			}
		} catch {
			subtaskTemplates = [];
		}
	}
	return {
		id: row.id,
		kind: row.kind === 'event' ? 'event' : 'task',
		title: row.title,
		notes: row.notes,
		rrule: row.rrule,
		startDate: row.start_date,
		endDate: row.end_date,
		startMinute: row.start_minute,
		durationMinutes: row.duration_minutes,
		color: row.color,
		reminderOffsetMinutes: row.reminder_offset_minutes,
		linkedListId: row.linked_list_id,
		linkedSpaceId: row.linked_space_id,
		subtaskTemplates,
		updatedAt: row.updated_at,
		deletedAt: row.deleted_at
	};
}

export function mapSyncOp(row: SyncOpRow): SyncOp {
	return {
		opId: row.op_id,
		entity: row.entity,
		entityId: row.entity_id,
		action: row.action,
		payloadJson: row.payload_json,
		hlcTimestamp: row.hlc_timestamp,
		deviceId: row.device_id,
		syncedAt: row.synced_at
	};
}
