import { commands } from '$lib/commands';
import { todayDateKey } from '$lib/domain/dates';
import type { Locale } from '$lib/i18n';
import { plannerStore } from '$lib/stores/planner.svelte';

export interface TourSampleHandle {
	listId: string;
	taskIds: string[];
}

const SAMPLE_COPY: Record<Locale, { listTitle: string; listTask: string; dayTask: string }> = {
	es: {
		listTitle: 'Ideas',
		listTask: 'Revisar pendientes del mes',
		dayTask: 'Organizar prioridades de hoy'
	},
	en: {
		listTitle: 'Ideas',
		listTask: 'Review monthly backlog',
		dayTask: 'Organize today priorities'
	},
	de: {
		listTitle: 'Ideen',
		listTask: 'Monatliche Aufgaben prüfen',
		dayTask: 'Heutige Prioritäten ordnen'
	},
	fr: {
		listTitle: 'Idées',
		listTask: 'Revoir les tâches du mois',
		dayTask: "Organiser les priorités d'aujourd'hui"
	},
	it: {
		listTitle: 'Idee',
		listTask: 'Rivedere le attività del mese',
		dayTask: 'Organizzare le priorità di oggi'
	},
	pt: {
		listTitle: 'Ideias',
		listTask: 'Revisar pendências do mês',
		dayTask: 'Organizar prioridades de hoje'
	},
	ja: {
		listTitle: 'アイデア',
		listTask: '今月の未処理タスクを確認',
		dayTask: '今日の優先事項を整理'
	},
	ko: {
		listTitle: '아이디어',
		listTask: '이번 달 밀린 할 일 검토',
		dayTask: '오늘의 우선순위 정리'
	},
	ru: {
		listTitle: 'Идеи',
		listTask: 'Просмотреть задачи на месяц',
		dayTask: 'Расставить приоритеты на сегодня'
	},
	hi: {
		listTitle: 'विचार',
		listTask: 'मासिक बकाया कार्य देखें',
		dayTask: 'आज की प्राथमिकताएं तय करें'
	},
	tr: {
		listTitle: 'Fikirler',
		listTask: 'Aylık bekleyenleri gözden geçir',
		dayTask: 'Bugünün önceliklerini düzenle'
	},
	uk: {
		listTitle: 'Ідеї',
		listTask: 'Переглянути завдання на місяць',
		dayTask: 'Впорядкувати пріоритети на сьогодні'
	},
	zh: {
		listTitle: '灵感',
		listTask: '回顾本月待办事项',
		dayTask: '整理今日优先事项'
	}
};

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

	const copy = SAMPLE_COPY[locale] ?? SAMPLE_COPY.en;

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
