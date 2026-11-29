import {
	fetchAvailableModels,
	PROVIDER_DEFAULTS,
	requestAiAssistant,
	testAiConnection
} from '$lib/ai/client';
import type { AiChatMessage, AiConfig, AiProviderId } from '$lib/ai/types';
import { commands } from '$lib/commands';
import { formatMinutes, todayDateKey } from '$lib/domain/dates';
import { uuidv7 } from '$lib/domain/id';
import { i18n, t } from '$lib/i18n';
import { plannerStore } from './planner.svelte';
import { toastStore } from './toast.svelte';
import { uiStore } from './ui.svelte';

const STORAGE_KEY = 'weektodo_ai_config';

function defaultAiConfig(): AiConfig {
	return {
		provider: 'lmstudio',
		baseUrl: PROVIDER_DEFAULTS.lmstudio.baseUrl,
		apiKey: '',
		model: PROVIDER_DEFAULTS.lmstudio.model
	};
}

function readStoredConfig(): AiConfig {
	const base = defaultAiConfig();
	if (typeof localStorage === 'undefined') return base;
	const raw = localStorage.getItem(STORAGE_KEY);
	if (!raw) return base;
	try {
		const parsed = JSON.parse(raw) as Partial<AiConfig>;
		const provider: AiProviderId =
			parsed.provider && parsed.provider in PROVIDER_DEFAULTS
				? (parsed.provider as AiProviderId)
				: 'lmstudio';
		const def = PROVIDER_DEFAULTS[provider];
		return {
			provider,
			baseUrl: typeof parsed.baseUrl === 'string' && parsed.baseUrl ? parsed.baseUrl : def.baseUrl,
			apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
			model: typeof parsed.model === 'string' && parsed.model ? parsed.model : def.model
		};
	} catch {
		return base;
	}
}

class AiStore {
	config = $state<AiConfig>(readStoredConfig());
	messages = $state<AiChatMessage[]>([]);
	isLoading = $state<boolean>(false);
	error = $state<string | null>(null);
	availableModels = $state<string[]>([]);

	private persist() {
		if (typeof localStorage !== 'undefined') {
			localStorage.setItem(STORAGE_KEY, JSON.stringify(this.config));
		}
	}

	updateConfig(patch: Partial<AiConfig>) {
		this.config = { ...this.config, ...patch };
		this.persist();
	}

	setProvider(provider: AiProviderId) {
		const def = PROVIDER_DEFAULTS[provider];
		this.config = {
			provider,
			baseUrl: def.baseUrl,
			apiKey: provider === this.config.provider ? this.config.apiKey : '',
			model: def.model
		};
		this.availableModels = [];
		this.persist();
	}

	async detectModels(): Promise<string[]> {
		const models = await fetchAvailableModels(this.config);
		this.availableModels = models;
		if (
			models.length > 0 &&
			(!this.config.model.trim() || this.config.model === 'local-model')
		) {
			this.updateConfig({ model: models[0] });
		}
		return models;
	}

	async testConnection(): Promise<string> {
		return testAiConnection(this.config);
	}

	clearChat() {
		this.messages = [];
		this.error = null;
	}

	private collectKnownTitles(): Record<string, string> {
		const titles: Record<string, string> = {};
		for (const s of plannerStore.spaces) titles[s.id] = s.title;
		for (const l of plannerStore.allLists) titles[l.id] = l.title;
		for (const t of plannerStore.weekTasks) titles[t.id] = t.title;
		for (const t of plannerStore.listTasks) titles[t.id] = t.title;
		return titles;
	}

	private replaceIdsWithTitles(text: string, titles: Record<string, string>): string {
		let sanitized = text;
		for (const [id, title] of Object.entries(titles)) {
			if (id && title && sanitized.includes(id)) {
				sanitized = sanitized.replaceAll(id, title);
			}
		}
		return sanitized;
	}

	buildPlannerContext(): string {
		const today = todayDateKey();
		const es = i18n.locale === 'es';
		const noHourLabel = es ? 'sin hora (tarea del día)' : 'no specific time (day task)';

		const rootWeekTasks = plannerStore.weekTasks.filter(
			(task) => task.parentId === null && !task.isSkipped
		);

		const weekDays = plannerStore.weekDays.map((d) => {
			const dayTasks = rootWeekTasks
				.filter((task) => task.scheduledDate === d.dateKey)
				.map((task) => ({
					id: task.id,
					title: task.title,
					completed: task.completed,
					hasSpecificTime: task.startMinute !== null,
					time:
						task.startMinute !== null
							? formatMinutes(task.startMinute, uiStore.timeFormat)
							: noHourLabel,
					startMinute: task.startMinute,
					durationMinutes: task.durationMinutes,
					notes: task.notes,
					isRecurring: Boolean(task.recurrenceId),
					subtasks: plannerStore
						.getSubtasksFor(task.id, plannerStore.weekTasks)
						.map((sub) => ({
							id: sub.id,
							title: sub.title,
							completed: sub.completed
						}))
				}));
			return {
				date: d.dateKey,
				label: `${d.weekdayLabel} ${d.dayNumber}`,
				isToday: d.isToday,
				taskCount: dayTasks.length,
				tasks: dayTasks
			};
		});

		const spaces = plannerStore.spaces.map((s) => ({ id: s.id, title: s.title }));
		const rootListTasks = plannerStore.listTasks.filter((task) => task.parentId === null);
		const lists = plannerStore.allLists.map((l) => {
			const tasks = rootListTasks
				.filter((task) => task.listId === l.id)
				.map((task) => ({
					id: task.id,
					title: task.title,
					completed: task.completed,
					durationMinutes: task.durationMinutes,
					notes: task.notes,
					subtasks: plannerStore
						.getSubtasksFor(task.id, plannerStore.listTasks)
						.map((sub) => ({
							id: sub.id,
							title: sub.title,
							completed: sub.completed
						}))
				}));
			return {
				id: l.id,
				title: l.title,
				spaceId: l.spaceId,
				taskCount: tasks.length,
				tasks
			};
		});

		return JSON.stringify({
			today,
			activeSpaceId: uiStore.activeSpaceId,
			weekDays,
			spaces,
			lists
		});
	}

	async sendMessage(rawPrompt: string): Promise<void> {
		const prompt = rawPrompt.trim();
		if (!prompt || this.isLoading) return;

		this.error = null;
		const history = this.messages.map((m) => ({
			role: m.role,
			content: m.content
		}));

		this.messages.push({
			id: uuidv7(),
			role: 'user',
			content: prompt
		});

		this.isLoading = true;
		try {
			const knownTitles = this.collectKnownTitles();
			const contextJson = this.buildPlannerContext();
			const res = await requestAiAssistant(this.config, prompt, history, contextJson, i18n.locale);
			this.messages.push({
				id: uuidv7(),
				role: 'assistant',
				content: this.replaceIdsWithTitles(res.reply, knownTitles),
				actions: res.actions,
				selectedIndices: res.actions.map((_, idx) => idx),
				resolvedTitles: knownTitles,
				applied: false,
				cancelled: false,
				applying: false,
				applySummary: null
			});
		} catch (err) {
			this.error = err instanceof Error ? err.message : String(err);
		} finally {
			this.isLoading = false;
		}
	}

	toggleActionSelection(messageId: string, index: number) {
		const msg = this.messages.find((m) => m.id === messageId);
		if (!msg || msg.applied || msg.cancelled || !msg.selectedIndices) return;
		const exists = msg.selectedIndices.includes(index);
		msg.selectedIndices = exists
			? msg.selectedIndices.filter((i) => i !== index)
			: [...msg.selectedIndices, index].sort((a, b) => a - b);
	}

	cancelMessageActions(messageId: string) {
		const msg = this.messages.find((m) => m.id === messageId);
		if (!msg || msg.applied || msg.applying || msg.cancelled) return;
		msg.cancelled = true;
		msg.selectedIndices = [];
	}

	async applyMessageActions(messageId: string): Promise<void> {
		const msg = this.messages.find((m) => m.id === messageId);
		if (!msg || !msg.actions || msg.applied || msg.cancelled || msg.applying) return;
		const selected = msg.selectedIndices ?? [];
		if (selected.length === 0) return;

		msg.applying = true;
		this.error = null;

		const undoCallbacks: (() => Promise<void>)[] = [];
		const createdListsByTitle = new Map<string, string>();
		let lastCreatedListId: string | null = null;
		let executed = 0;

		const resolveTargetListId = (
			rawListId?: string | null,
			rawListTitle?: string | null
		): string | null => {
			if (rawListId) {
				const byId = plannerStore.allLists.find((l) => l.id === rawListId);
				if (byId) return byId.id;
			}
			for (const candidate of [rawListTitle, rawListId]) {
				const key = candidate?.trim().toLowerCase();
				if (!key) continue;
				const createdMatch = createdListsByTitle.get(key);
				if (createdMatch) return createdMatch;
				const existingMatch = plannerStore.allLists.find(
					(l) => l.title.trim().toLowerCase() === key
				);
				if (existingMatch) return existingMatch.id;
			}
			if (lastCreatedListId && (rawListTitle || rawListId)) {
				return lastCreatedListId;
			}
			return null;
		};

		try {
			for (const idx of selected) {
				const action = msg.actions[idx];
				if (!action) continue;

				if (action.type === 'create_list') {
					const createdList = await plannerStore.createList(
						action.title,
						action.spaceId ?? uiStore.activeSpaceId
					);
					createdListsByTitle.set(createdList.title.trim().toLowerCase(), createdList.id);
					lastCreatedListId = createdList.id;
					executed++;
					undoCallbacks.push(async () => {
						await commands.deleteList(createdList.id);
					});
					continue;
				}

				if (action.type === 'create_task') {
					const hasListTarget = Boolean(action.listId || action.listTitle);
					const resolvedListId = hasListTarget
						? resolveTargetListId(action.listId, action.listTitle)
						: null;
					if (hasListTarget && !resolvedListId) {
						throw new Error(
							`No se encontró la lista destino "${action.listTitle ?? action.listId}".`
						);
					}

					if (action.rrule && !resolvedListId) {
						const startDate = action.scheduledDate ?? todayDateKey();
						const durationMinutes =
							action.durationMinutes ??
							(action.startMinute !== null && action.startMinute !== undefined ? 60 : null);
						const createdRule = await commands.createRecurrenceRule({
							title: action.title,
							notes: action.notes ?? null,
							rrule: action.rrule,
							startDate,
							endDate: action.recurrenceEndDate ?? null,
							startMinute: action.startMinute ?? null,
							durationMinutes,
							color: action.color ?? null,
							reminderOffsetMinutes: null,
							linkedListId: null,
							linkedSpaceId: null,
							subtaskTemplates: action.subtasks ?? []
						});
						await plannerStore.refreshAllTaskViews();
						executed++;
						undoCallbacks.push(async () => {
							await commands.deleteRecurrenceRule(createdRule.id);
						});
						continue;
					}

					let createdId: string;
					if (resolvedListId) {
						const created = await plannerStore.createTaskInList(resolvedListId, action.title);
						createdId = created.id;
						if (action.notes || action.color || action.durationMinutes) {
							await plannerStore.updateTask(createdId, {
								notes: action.notes ?? null,
								color: action.color ?? null,
								durationMinutes: action.durationMinutes ?? null
							});
						}
					} else {
						const targetDate = action.scheduledDate ?? todayDateKey();
						if (action.startMinute !== null && action.startMinute !== undefined) {
							const created = await plannerStore.createTimedBlock(
								targetDate,
								action.startMinute,
								action.title,
								action.durationMinutes ?? 60
							);
							createdId = created.id;
						} else {
							const created = await plannerStore.createTaskInDay(targetDate, action.title);
							createdId = created.id;
							if (action.durationMinutes) {
								await plannerStore.updateTask(createdId, {
									durationMinutes: action.durationMinutes
								});
							}
						}
						if (action.notes || action.color) {
							await plannerStore.updateTask(createdId, {
								notes: action.notes ?? null,
								color: action.color ?? null
							});
						}
					}
					if (action.subtasks && action.subtasks.length > 0) {
						for (const subTitle of action.subtasks) {
							await plannerStore.createSubtask(createdId, subTitle);
						}
					}
					executed++;
					undoCallbacks.push(async () => {
						await commands.deleteTask(createdId);
					});
					continue;
				}

				if (action.type === 'update_task') {
					const prev = plannerStore.getTaskByIdFromCache(action.taskId);
					const updated = await plannerStore.updateTask(action.taskId, {
						title: action.title,
						notes: action.notes,
						startMinute: action.startMinute,
						durationMinutes: action.durationMinutes,
						color: action.color
					});
					if (action.rrule !== undefined) {
						await plannerStore.setTaskRecurrence(
							updated.id,
							action.rrule,
							action.recurrenceEndDate ?? null
						);
					}
					executed++;
					if (prev) {
						undoCallbacks.push(async () => {
							await commands.updateTask(updated.id, {
								title: prev.title,
								notes: prev.notes,
								startMinute: prev.startMinute,
								durationMinutes: prev.durationMinutes,
								color: prev.color
							});
						});
					}
					continue;
				}

				if (action.type === 'complete_task') {
					const prev = plannerStore.getTaskByIdFromCache(action.taskId);
					await plannerStore.toggleTask(action.taskId, action.completed);
					executed++;
					if (prev && !prev.id.startsWith('virtual:')) {
						undoCallbacks.push(async () => {
							await commands.toggleTask(prev.id, prev.completed);
						});
					}
					continue;
				}

				if (action.type === 'move_task') {
					const prev = plannerStore.getTaskByIdFromCache(action.taskId);
					const hasListTarget = Boolean(action.listId || action.listTitle);
					if (hasListTarget) {
						const resolvedListId = resolveTargetListId(action.listId, action.listTitle);
						if (!resolvedListId) {
							throw new Error(
								`No se encontró la lista destino "${action.listTitle ?? action.listId}".`
							);
						}
						await plannerStore.moveTaskToList(action.taskId, resolvedListId);
					} else if (action.scheduledDate) {
						await plannerStore.moveTaskToDay(
							action.taskId,
							action.scheduledDate,
							action.startMinute,
							action.durationMinutes
						);
					}
					executed++;
					if (prev && !prev.id.startsWith('virtual:')) {
						undoCallbacks.push(async () => {
							if (prev.scheduledDate) {
								await commands.moveTask(prev.id, {
									type: 'day',
									scheduledDate: prev.scheduledDate,
									startMinute: prev.startMinute,
									durationMinutes: prev.durationMinutes
								});
							} else if (prev.listId) {
								await commands.moveTask(prev.id, {
									type: 'list',
									listId: prev.listId
								});
							}
						});
					}
					continue;
				}

				if (action.type === 'delete_task') {
					const targetId = action.taskId;
					await plannerStore.deleteTask(targetId);
					executed++;
					if (!targetId.startsWith('virtual:')) {
						undoCallbacks.push(async () => {
							await commands.restoreTask(targetId);
						});
					}
				}
			}

			msg.applied = true;
			msg.applySummary = t('aiApplied').replace('{count}', String(executed));

			if (undoCallbacks.length > 0) {
				toastStore.show(msg.applySummary, {
					undoLabel: t('undo'),
					onUndo: async () => {
						for (let i = undoCallbacks.length - 1; i >= 0; i--) {
							await undoCallbacks[i]();
						}
						await Promise.all([plannerStore.refreshSpaces(), plannerStore.refreshAllTaskViews()]);
					}
				});
			}
		} catch (err) {
			this.error = err instanceof Error ? err.message : String(err);
		} finally {
			msg.applying = false;
		}
	}
}

export const aiStore = new AiStore();
