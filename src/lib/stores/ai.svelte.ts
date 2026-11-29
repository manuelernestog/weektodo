import {
	fetchAvailableModels,
	PROVIDER_DEFAULTS,
	requestAiAssistant,
	testAiConnection
} from '$lib/ai/client';
import type { AiChatMessage, AiConfig, AiProviderId } from '$lib/ai/types';
import { commands } from '$lib/commands';
import { todayDateKey } from '$lib/domain/dates';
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

	buildPlannerContext(): string {
		const today = todayDateKey();
		const weekDays = plannerStore.weekDays.map((d) => ({
			date: d.dateKey,
			label: `${d.weekdayLabel} ${d.dayNumber}`,
			isToday: d.isToday
		}));

		const spaces = plannerStore.spaces.map((s) => ({ id: s.id, title: s.title }));
		const lists = plannerStore.allLists.map((l) => ({
			id: l.id,
			title: l.title,
			spaceId: l.spaceId
		}));

		const weekTasks = plannerStore.weekTasks
			.filter((t) => t.parentId === null && !t.isSkipped)
			.map((t) => ({
				id: t.id,
				title: t.title,
				completed: t.completed,
				scheduledDate: t.scheduledDate,
				startMinute: t.startMinute,
				durationMinutes: t.durationMinutes,
				notes: t.notes,
				isRecurring: Boolean(t.recurrenceId)
			}));

		const listTasks = plannerStore.listTasks
			.filter((t) => t.parentId === null)
			.map((t) => ({
				id: t.id,
				title: t.title,
				completed: t.completed,
				listId: t.listId,
				durationMinutes: t.durationMinutes,
				notes: t.notes
			}));

		return JSON.stringify({
			today,
			activeSpaceId: uiStore.activeSpaceId,
			weekDays,
			spaces,
			lists,
			weekTasks,
			listTasks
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
			const contextJson = this.buildPlannerContext();
			const res = await requestAiAssistant(this.config, prompt, history, contextJson, i18n.locale);
			this.messages.push({
				id: uuidv7(),
				role: 'assistant',
				content: res.reply,
				actions: res.actions,
				selectedIndices: res.actions.map((_, idx) => idx),
				applied: false,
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
		if (!msg || msg.applied || !msg.selectedIndices) return;
		const exists = msg.selectedIndices.includes(index);
		msg.selectedIndices = exists
			? msg.selectedIndices.filter((i) => i !== index)
			: [...msg.selectedIndices, index].sort((a, b) => a - b);
	}

	async applyMessageActions(messageId: string): Promise<void> {
		const msg = this.messages.find((m) => m.id === messageId);
		if (!msg || !msg.actions || msg.applied || msg.applying) return;
		const selected = msg.selectedIndices ?? [];
		if (selected.length === 0) return;

		msg.applying = true;
		this.error = null;

		const undoCallbacks: (() => Promise<void>)[] = [];
		let executed = 0;

		try {
			for (const idx of selected) {
				const action = msg.actions[idx];
				if (!action) continue;

				if (action.type === 'create_list') {
					const createdList = await plannerStore.createList(
						action.title,
						action.spaceId ?? uiStore.activeSpaceId
					);
					executed++;
					undoCallbacks.push(async () => {
						await commands.deleteList(createdList.id);
					});
					continue;
				}

				if (action.type === 'create_task') {
					let createdId: string;
					if (action.listId) {
						const created = await plannerStore.createTaskInList(action.listId, action.title);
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
					if (action.listId) {
						await plannerStore.moveTaskToList(action.taskId, action.listId);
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
