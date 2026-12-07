import { commands } from '$lib/commands';
import { todayDateKey } from '$lib/domain/dates';
import type { Locale } from '$lib/i18n';
import { plannerStore } from '$lib/stores/planner.svelte';

export interface TourSampleHandle {
	listId: string;
	taskIds: string[];
}

/**
 * Creates minimal temporary items for the Quick Guide when the workspace is empty,
 * returning their IDs so they can be removed cleanly once the guide closes.
 */
export async function ensureTourSampleData(locale: Locale): Promise<{
	sample: TourSampleHandle | null;
	focusTaskId: string | null;
}> {
	const existingTask =
		plannerStore.weekTasks.find((t) => t.parentId === null) ??
		plannerStore.listTasks.find((t) => t.parentId === null) ??
		null;

	if (plannerStore.lists.length > 0 || plannerStore.weekTasks.length > 0) {
		return { sample: null, focusTaskId: existingTask?.id ?? null };
	}

	const copy =
		locale === 'es'
			? {
					listTitle: 'Ideas',
					listTask: 'Revisar pendientes del mes',
					dayTask: 'Organizar prioridades de hoy'
				}
			: {
					listTitle: 'Ideas',
					listTask: 'Review monthly backlog',
					dayTask: 'Organize today priorities'
				};

	const today = todayDateKey();
	const list = await plannerStore.createList(copy.listTitle, null);
	const listTask = await plannerStore.createTaskInList(list.id, copy.listTask);
	const dayTask = await plannerStore.createTaskInDay(today, copy.dayTask, 'task');

	return {
		sample: {
			listId: list.id,
			taskIds: [dayTask.id, listTask.id]
		},
		focusTaskId: dayTask.id
	};
}

export async function cleanupTourSampleData(sample: TourSampleHandle | null): Promise<void> {
	if (!sample) return;
	for (const taskId of sample.taskIds) {
		try {
			await commands.deleteTask(taskId);
		} catch {
			// Ignore if user already deleted or moved the sample task during the guide
		}
	}
	try {
		await commands.deleteList(sample.listId);
	} catch {
		// Ignore if user already removed the sample list
	}
	await Promise.all([plannerStore.refreshAllTaskViews(), plannerStore.refreshLists()]);
}
