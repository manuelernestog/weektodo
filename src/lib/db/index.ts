import type { RecurrenceRule, Space, Task, TaskList } from '$lib/domain/types';

export interface CreateSpaceInput {
	title: string;
	color?: string | null;
	icon?: string | null;
}

export interface CreateListInput {
	spaceId?: string | null;
	title: string;
	description?: string | null;
	color?: string | null;
	icon?: string | null;
	dueDate?: string | null;
}

export interface CreateTaskInput {
	title: string;
	notes?: string | null;
	parentId?: string | null;
	listId?: string | null;
	scheduledDate?: string | null;
	startMinute?: number | null;
	durationMinutes?: number | null;
	color?: string | null;
	reminderAt?: number | null;
	linkedListId?: string | null;
	linkedSpaceId?: string | null;
}

export interface DbRepository {
	init(): Promise<void>;
	listSpaces(): Promise<Space[]>;
	createSpace(input: CreateSpaceInput): Promise<Space>;
	listTaskLists(spaceId?: string | null): Promise<TaskList[]>;
	createTaskList(input: CreateListInput): Promise<TaskList>;
	listTasksForWeek(startDate: string, endDate: string): Promise<Task[]>;
	listTasksForList(listId: string): Promise<Task[]>;
	createTask(input: CreateTaskInput): Promise<Task>;
	toggleTaskCompleted(taskId: string, completed: boolean): Promise<Task>;
	listActiveRecurrenceRules(): Promise<RecurrenceRule[]>;
}

const DB_URL = 'sqlite:weektodo.db';

let dbPromise: Promise<unknown> | null = null;

/**
 * Abre la conexión SQLite vía tauri-plugin-sql cuando se ejecuta dentro de Tauri.
 * En modo preview de navegador sin runtime Tauri devuelve null.
 */
export async function getSqliteDatabase(): Promise<unknown | null> {
	if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) {
		return null;
	}

	if (!dbPromise) {
		dbPromise = import('@tauri-apps/plugin-sql').then(({ default: Database }) =>
			Database.load(DB_URL)
		);
	}

	return dbPromise;
}
