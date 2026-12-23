export type WeekViewMode = 'list' | 'blocks';
export type LayoutMode = 'week' | 'split' | 'lists';

export interface Space {
	id: string;
	title: string;
	color: string | null;
	icon: string | null;
	sortOrder: number;
	isArchived: boolean;
	updatedAt: number;
	deletedAt: number | null;
}

export interface TaskList {
	id: string;
	spaceId: string | null;
	title: string;
	description: string | null;
	color: string | null;
	icon: string | null;
	dueDate: string | null;
	sortOrder: number;
	isArchived: boolean;
	updatedAt: number;
	deletedAt: number | null;
}

export type TaskKind = 'task' | 'event';

export interface Task {
	id: string;
	kind: TaskKind;
	parentId: string | null;
	title: string;
	notes: string | null;
	completed: boolean;
	completedAt: number | null;
	scheduledDate: string | null;
	startMinute: number | null;
	durationMinutes: number | null;
	color: string | null;
	reminderAt: number | null;
	listId: string | null;
	linkedListId: string | null;
	linkedSpaceId: string | null;
	recurrenceId: string | null;
	occurrenceDate: string | null;
	isSkipped: boolean;
	sortOrder: number;
	updatedAt: number;
	deletedAt: number | null;
}

export interface RecurrenceRule {
	id: string;
	kind: TaskKind;
	title: string;
	notes: string | null;
	rrule: string;
	startDate: string;
	endDate: string | null;
	startMinute: number | null;
	durationMinutes: number | null;
	color: string | null;
	reminderOffsetMinutes: number | null;
	linkedListId: string | null;
	linkedSpaceId: string | null;
	subtaskTemplates: string[];
	updatedAt: number;
	deletedAt: number | null;
}

export type SyncEntityType = 'space' | 'list' | 'task' | 'recurrence_rule';
export type SyncOpAction = 'upsert' | 'delete';

export interface SyncOp {
	opId: string;
	entity: SyncEntityType;
	entityId: string;
	action: SyncOpAction;
	payloadJson: string;
	hlcTimestamp: string;
	deviceId: string;
	syncedAt: number | null;
}
