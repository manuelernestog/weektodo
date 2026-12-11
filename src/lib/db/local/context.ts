import type { RecurrenceRule, Space, SyncEntityType, SyncOp, SyncOpAction, Task, TaskList } from '$lib/domain/types';

export interface LocalState {
	deviceId: string;
	spaces: Space[];
	lists: TaskList[];
	tasks: Task[];
	recurrenceRules: RecurrenceRule[];
	oplog: SyncOp[];
	meta?: Record<string, string>;
}

export interface LocalContext {
	getState(): LocalState;
	persist(): void;
	recordOp(
		entity: SyncEntityType,
		entityId: string,
		action: SyncOpAction,
		payload: unknown,
		ts: number
	): void;
	nextOrder(items: { sortOrder: number }[]): number;
}
