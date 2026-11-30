import {
	fetchAvailableModels,
	PROVIDER_DEFAULTS,
	requestAiAssistant,
	testAiConnection
} from '$lib/ai/client';
import {
	buildFullPlannerContext,
	executeAiContextQuery,
	findListIdByRef,
	findSpaceIdByRef,
	queryOverdueTasks
} from '$lib/ai/context';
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
			const cacheTitles = this.collectKnownTitles();
			const { contextJson, titles: dbTitles } = await buildFullPlannerContext();
			const res = await requestAiAssistant(
				this.config,
				prompt,
				history,
				contextJson,
				i18n.locale,
				executeAiContextQuery
			);
			const knownTitles = {
				...cacheTitles,
				...dbTitles,
				...res.resolvedTitles
			};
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
		): string | null =>
			findListIdByRef(
				plannerStore.allLists,
				rawListId,
				rawListTitle,
				createdListsByTitle,
				lastCreatedListId
			);

		const resolveTaskBeforeMutation = async (taskId: string) => {
			const cached = plannerStore.getTaskByIdFromCache(taskId);
			if (cached) return cached;
			if (taskId.startsWith('virtual:') || taskId.startsWith('virtualsub:')) return null;
			return commands.getTaskById(taskId);
		};

		const resolveLinkedBlockIds = (a: {
			linkedListId?: string | null;
			linkedListTitle?: string | null;
			linkedSpaceId?: string | null;
			linkedSpaceTitle?: string | null;
		}): { linkedListId?: string | null; linkedSpaceId?: string | null } => {
			if (a.linkedListId || a.linkedListTitle) {
				const id = resolveTargetListId(a.linkedListId, a.linkedListTitle);
				if (!id) {
					throw new Error(
						`No se encontró la lista vinculada "${a.linkedListTitle ?? a.linkedListId}".`
					);
				}
				return { linkedListId: id, linkedSpaceId: null };
			}
			if (a.linkedSpaceId || a.linkedSpaceTitle) {
				const id = findSpaceIdByRef(plannerStore.spaces, a.linkedSpaceId, a.linkedSpaceTitle);
				if (!id) {
					throw new Error(
						`No se encontró el espacio vinculado "${a.linkedSpaceTitle ?? a.linkedSpaceId}".`
					);
				}
				return { linkedListId: null, linkedSpaceId: id };
			}
			const patch: { linkedListId?: string | null; linkedSpaceId?: string | null } = {};
			if (a.linkedListId === null || a.linkedListTitle === null) patch.linkedListId = null;
			if (a.linkedSpaceId === null || a.linkedSpaceTitle === null) patch.linkedSpaceId = null;
			return patch;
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
					const linkedPatch = !resolvedListId ? resolveLinkedBlockIds(action) : {};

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
							linkedListId: linkedPatch.linkedListId ?? null,
							linkedSpaceId: linkedPatch.linkedSpaceId ?? null,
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
						if (
							action.notes ||
							action.color ||
							linkedPatch.linkedListId ||
							linkedPatch.linkedSpaceId
						) {
							await plannerStore.updateTask(createdId, {
								...(action.notes ? { notes: action.notes } : {}),
								...(action.color ? { color: action.color } : {}),
								...(linkedPatch.linkedListId !== undefined
									? { linkedListId: linkedPatch.linkedListId }
									: {}),
								...(linkedPatch.linkedSpaceId !== undefined
									? { linkedSpaceId: linkedPatch.linkedSpaceId }
									: {})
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
					const prev = await resolveTaskBeforeMutation(action.taskId);
					const linkedPatch = resolveLinkedBlockIds(action);
					const updated = await plannerStore.updateTask(
						action.taskId,
						{
							title: action.title,
							notes: action.notes,
							startMinute: action.startMinute,
							durationMinutes: action.durationMinutes,
							color: action.color,
							...linkedPatch
						},
						action.scope ?? 'single'
					);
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
								color: prev.color,
								linkedListId: prev.linkedListId,
								linkedSpaceId: prev.linkedSpaceId
							});
						});
					}
					continue;
				}

				if (action.type === 'complete_task') {
					const prev = await resolveTaskBeforeMutation(action.taskId);
					await plannerStore.toggleTask(action.taskId, action.completed);
					executed++;
					if (prev) {
						undoCallbacks.push(async () => {
							await commands.toggleTask(prev.id, prev.completed);
						});
					}
					continue;
				}

				if (action.type === 'move_task') {
					const prev = await resolveTaskBeforeMutation(action.taskId);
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
					if (prev) {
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
					if (action.scope === 'future' || action.scope === 'all') {
						await plannerStore.deleteRecurringOccurrence(targetId, action.scope);
					} else {
						await plannerStore.deleteTask(targetId);
						if (!targetId.startsWith('virtual:') && !targetId.startsWith('virtualsub:')) {
							undoCallbacks.push(async () => {
								await commands.restoreTask(targetId);
							});
						}
					}
					executed++;
					continue;
				}

				if (action.type === 'create_subtask') {
					const created = await plannerStore.createSubtask(action.parentTaskId, action.title);
					executed++;
					undoCallbacks.push(async () => {
						await commands.deleteTask(created.id);
					});
					continue;
				}

				if (action.type === 'rollover_overdue') {
					const overdueBefore = await queryOverdueTasks(todayDateKey());
					await plannerStore.rolloverOverdue();
					executed++;
					if (overdueBefore.tasks.length > 0) {
						undoCallbacks.push(async () => {
							for (const prevTask of overdueBefore.tasks) {
								await commands.moveTask(prevTask.id, {
									type: 'day',
									scheduledDate: prevTask.scheduledDate,
									startMinute: prevTask.startMinute,
									durationMinutes: prevTask.durationMinutes
								});
							}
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
