import type {
	CreateListInput,
	CreateSpaceInput,
	CreateTaskInput,
	DbRepository
} from '$lib/db';
import type { Space, Task, TaskList } from '$lib/domain/types';

export interface CommandContext {
	repo: DbRepository;
}

export interface AppCommands {
	createSpace(input: CreateSpaceInput): Promise<Space>;
	createList(input: CreateListInput): Promise<TaskList>;
	createTask(input: CreateTaskInput): Promise<Task>;
	toggleTask(taskId: string, completed: boolean): Promise<Task>;
}

/**
 * Capa única de comandos (Tool-First).
 * Todas las mutaciones de UI, atajos, sincronización e IA futura pasarán por aquí.
 */
export function createCommandBus(ctx: CommandContext): AppCommands {
	return {
		createSpace: (input) => ctx.repo.createSpace(input),
		createList: (input) => ctx.repo.createTaskList(input),
		createTask: (input) => ctx.repo.createTask(input),
		toggleTask: (taskId, completed) => ctx.repo.toggleTaskCompleted(taskId, completed)
	};
}
