import type { MaterializeRecurrenceOverrides } from '$lib/db';
import type { RecurrenceRule, Space, Task, TaskList } from '$lib/domain/types';

export interface VirtualSubtaskRef {
	ruleId: string;
	occurrenceDate: string;
	index: number;
}

export interface PlannerActionContext {
	runAction<T>(fn: () => Promise<T>, mutates?: boolean): Promise<T>;
	refreshSpaces(): Promise<void>;
	refreshWeek(): Promise<void>;
	refreshLists(spaceId?: string | null): Promise<void>;
	refreshLinkedTasks(): Promise<void>;
	refreshAllTaskViews(): Promise<void>;
	refreshArchive(): Promise<void>;
	setActiveSpace(spaceId: string | null): Promise<void>;
	ensureMaterialized(
		taskId: string,
		overrides?: MaterializeRecurrenceOverrides
	): Promise<Task | null>;
	resolveTask(id: string): Promise<Task | null>;
	resolveVirtualSubtask(virtualSub: VirtualSubtaskRef): Promise<Task | null>;
	getTaskByIdFromCache(id: string): Task | null;
	getSubtasksFromCache(parentId: string): Task[];
	getSubtasksFor(parentId: string, source: Task[]): Task[];
	getRootTasksForDay(dateKey: string): Task[];
	getRootTasksForList(listId: string): Task[];
	getRootTasksForLinkedList(listId: string): Task[];
	getRecurrenceRules(): RecurrenceRule[];
	getAllLists(): TaskList[];
	getLists(): TaskList[];
	getSpaces(): Space[];
	getArchivedLists(): TaskList[];
	getWeekTasks(): Task[];
	setArchiveData(spaces: Space[], lists: TaskList[]): void;
	setOffscreenTask(task: Task | null, subtasks?: Task[]): void;
	setPendingSelectedIdSwap(swap: { from: string; to: string } | null): void;
}
