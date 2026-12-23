import {
	describeAiAction,
	fetchAvailableModels,
	PROVIDER_DEFAULTS,
	requestAiAssistant,
	testAiConnection
} from '$lib/ai/client';
import {
	buildFullPlannerContext,
	executeAiContextQuery
} from '$lib/ai/context';
import { executeAiProposedActions } from '$lib/ai/executor';
import {
	analyzeDaySchedule,
	applyMemoryUpdatesToMarkdown,
	defaultAiBehavior,
	getCurrentMinuteOfDay,
	normalizeAiBehavior,
	simulateProposedActions,
	type TaskScheduleSnapshot
} from '$lib/ai/schedule-analysis';
import type {
	AiBehaviorConfig,
	AiChatMessage,
	AiConfig,
	AiContextQuery,
	AiDaySummary,
	AiMemoryChangeRecord,
	AiProviderId
} from '$lib/ai/types';
import { commands } from '$lib/commands';
import { todayDateKey } from '$lib/domain/dates';
import { uuidv7 } from '$lib/domain/id';
import { i18n, t } from '$lib/i18n';
import { plannerStore } from './planner.svelte';
import { toastStore } from './toast.svelte';
import { uiStore } from './ui.svelte';

const STORAGE_KEY = 'weektodo_ai_config';
const AI_BEHAVIOR_META_KEY = 'ai_behavior_json';
const AI_MEMORY_META_KEY = 'ai_memory_md';

type AiProviderProfile = Pick<AiConfig, 'baseUrl' | 'apiKey' | 'model'>;

interface StoredAiState {
	provider?: AiProviderId;
	baseUrl?: string;
	apiKey?: string;
	model?: string;
	configured?: boolean;
	profiles?: Partial<Record<AiProviderId, Partial<AiProviderProfile>>>;
}

function defaultAiConfig(provider: AiProviderId = 'lmstudio'): AiConfig {
	const def = PROVIDER_DEFAULTS[provider];
	return {
		provider,
		baseUrl: def.baseUrl,
		apiKey: '',
		model: def.model
	};
}

function sanitizeProfile(
	provider: AiProviderId,
	raw?: Partial<AiProviderProfile> | null
): AiProviderProfile {
	const def = PROVIDER_DEFAULTS[provider];
	return {
		baseUrl: typeof raw?.baseUrl === 'string' && raw.baseUrl ? raw.baseUrl : def.baseUrl,
		apiKey: typeof raw?.apiKey === 'string' ? raw.apiKey : '',
		model: typeof raw?.model === 'string' && raw.model ? raw.model : def.model
	};
}

function readStoredState(): {
	config: AiConfig;
	configured: boolean;
	profiles: Partial<Record<AiProviderId, AiProviderProfile>>;
} {
	const base = defaultAiConfig();
	if (typeof localStorage === 'undefined') {
		return { config: base, configured: false, profiles: {} };
	}
	const raw = localStorage.getItem(STORAGE_KEY);
	if (!raw) return { config: base, configured: false, profiles: {} };
	try {
		const parsed = JSON.parse(raw) as StoredAiState;
		const provider: AiProviderId =
			parsed.provider && parsed.provider in PROVIDER_DEFAULTS
				? (parsed.provider as AiProviderId)
				: 'lmstudio';
		const profiles: Partial<Record<AiProviderId, AiProviderProfile>> = {};
		if (parsed.profiles && typeof parsed.profiles === 'object') {
			for (const [key, val] of Object.entries(parsed.profiles)) {
				if (key in PROVIDER_DEFAULTS && val && typeof val === 'object') {
					const provId = key as AiProviderId;
					profiles[provId] = sanitizeProfile(provId, val);
				}
			}
		}
		const activeProfile = sanitizeProfile(provider, parsed);
		profiles[provider] = activeProfile;
		const def = PROVIDER_DEFAULTS[provider];
		const inferredConfigured =
			typeof parsed.configured === 'boolean'
				? parsed.configured
				: Boolean(
						activeProfile.apiKey.trim() ||
							provider !== 'lmstudio' ||
							activeProfile.model !== def.model ||
							activeProfile.baseUrl !== def.baseUrl
					);
		return {
			config: { provider, ...activeProfile },
			configured: inferredConfigured,
			profiles
		};
	} catch {
		return { config: base, configured: false, profiles: {} };
	}
}

const initialStoredState = readStoredState();

class AiStore {
	private profiles: Partial<Record<AiProviderId, AiProviderProfile>> = initialStoredState.profiles;
	config = $state<AiConfig>(initialStoredState.config);
	configured = $state<boolean>(initialStoredState.configured);
	behavior = $state<AiBehaviorConfig>(defaultAiBehavior());
	memoryMarkdown = $state<string>('');
	metaLoaded = $state<boolean>(false);
	messages = $state<AiChatMessage[]>([]);
	isLoading = $state<boolean>(false);
	loadingStatus = $state<string | null>(null);
	error = $state<string | null>(null);
	availableModels = $state<string[]>([]);
	settingsTab = $state<'connection' | 'behavior' | 'memory' | 'mcp'>('connection');
	private initPromise: Promise<void> | null = null;

	async init(force = false): Promise<void> {
		if (this.metaLoaded && !force) return;
		if (this.initPromise && !force) return this.initPromise;

		const run = (async () => {
			try {
				const [rawBehavior, rawMemory] = await Promise.all([
					commands.getMeta(AI_BEHAVIOR_META_KEY),
					commands.getMeta(AI_MEMORY_META_KEY)
				]);
				if (rawBehavior) {
					try {
						this.behavior = normalizeAiBehavior(JSON.parse(rawBehavior));
					} catch {
						this.behavior = defaultAiBehavior();
					}
				} else {
					this.behavior = defaultAiBehavior();
				}
				this.memoryMarkdown = rawMemory ?? '';
				this.metaLoaded = true;
			} catch {
				// Keep defaults if repository isn't ready yet
			} finally {
				this.initPromise = null;
			}
		})();

		this.initPromise = run;
		return run;
	}

	async updateBehavior(patch: Partial<AiBehaviorConfig>): Promise<void> {
		this.behavior = normalizeAiBehavior({ ...this.behavior, ...patch });
		this.metaLoaded = true;
		await commands.setMeta(AI_BEHAVIOR_META_KEY, JSON.stringify(this.behavior));
	}

	async resetBehavior(): Promise<void> {
		this.behavior = defaultAiBehavior();
		this.metaLoaded = true;
		await commands.setMeta(AI_BEHAVIOR_META_KEY, JSON.stringify(this.behavior));
	}

	async setMemoryMarkdown(markdown: string): Promise<void> {
		this.memoryMarkdown = markdown;
		this.metaLoaded = true;
		await commands.setMeta(AI_MEMORY_META_KEY, markdown);
	}

	async undoMemoryChange(messageId: string): Promise<void> {
		const msg = this.messages.find((m) => m.id === messageId);
		if (!msg?.memoryChange || msg.memoryChange.undone) return;
		await this.setMemoryMarkdown(msg.memoryChange.previousMarkdown);
		msg.memoryChange.undone = true;
	}

	private persist() {
		this.profiles[this.config.provider] = {
			baseUrl: this.config.baseUrl,
			apiKey: this.config.apiKey,
			model: this.config.model
		};
		if (typeof localStorage !== 'undefined') {
			localStorage.setItem(
				STORAGE_KEY,
				JSON.stringify({
					...this.config,
					configured: this.configured,
					profiles: this.profiles
				})
			);
		}
	}

	markConfigured() {
		this.configured = true;
		this.persist();
	}

	updateConfig(patch: Partial<AiConfig>) {
		this.config = { ...this.config, ...patch };
		if (
			(typeof patch.apiKey === 'string' && patch.apiKey.trim()) ||
			(typeof patch.model === 'string' && patch.model.trim()) ||
			(typeof patch.baseUrl === 'string' && patch.baseUrl.trim())
		) {
			this.configured = true;
		}
		this.persist();
	}

	setProvider(provider: AiProviderId) {
		this.profiles[this.config.provider] = {
			baseUrl: this.config.baseUrl,
			apiKey: this.config.apiKey,
			model: this.config.model
		};
		const saved = sanitizeProfile(provider, this.profiles[provider]);
		this.config = {
			provider,
			...saved
		};
		this.availableModels = [];
		this.persist();
	}

	async detectModels(): Promise<string[]> {
		const models = await fetchAvailableModels(this.config);
		this.availableModels = models;
		this.configured = true;
		if (
			models.length > 0 &&
			(!this.config.model.trim() || this.config.model === 'local-model')
		) {
			this.updateConfig({ model: models[0] });
		} else {
			this.persist();
		}
		return models;
	}

	async testConnection(): Promise<string> {
		const info = await testAiConnection(this.config);
		this.markConfigured();
		return info;
	}

	private chatGeneration = 0;
	private activeAbortController: AbortController | null = null;

	clearChat() {
		this.chatGeneration++;
		if (this.activeAbortController) {
			this.activeAbortController.abort();
			this.activeAbortController = null;
		}
		this.isLoading = false;
		this.loadingStatus = null;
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

	private statusForQuery(query: AiContextQuery): string {
		switch (query.type) {
			case 'schedule_availability':
				return t('aiStatusCheckingAvailability');
			case 'schedule_range':
				return t('aiStatusCheckingSchedule');
			case 'list_tasks':
				return t('aiStatusReadingLists');
			case 'overdue_tasks':
				return t('aiStatusCheckingOverdue');
			case 'search_tasks':
				return t('aiStatusSearching');
		}
	}

	private formatHistoryMessage(
		msg: AiChatMessage,
		knownTitles: Record<string, string>
	): { role: 'user' | 'assistant'; content: string } {
		if (msg.role !== 'assistant' || !msg.actions || msg.actions.length === 0) {
			return { role: msg.role, content: msg.content };
		}
		const mergedTitles = { ...knownTitles, ...msg.resolvedTitles };
		const statusLabel = msg.applied
			? 'applied'
			: msg.cancelled
				? 'cancelled'
				: 'pending confirmation';
		const actionLines = msg.actions.map((action, idx) => {
			const desc = describeAiAction(action, {
				getTaskTitle: (id: string) =>
					plannerStore.getTaskByIdFromCache(id)?.title ?? mergedTitles[id] ?? null,
				getListTitle: (id: string) =>
					plannerStore.getListTitleById(id) ?? mergedTitles[id] ?? null,
				getSpaceTitle: (id: string) =>
					plannerStore.getSpaceTitleById(id) ?? mergedTitles[id] ?? null,
				locale: i18n.locale,
				timeFormat: uiStore.timeFormat
			});
			return `${idx + 1}. ${desc}`;
		});
		return {
			role: 'assistant',
			content: `${msg.content}\n[Proposed actions (${statusLabel}): ${actionLines.join('; ')}]`
		};
	}

	private buildTaskSnapshotMap(): Map<string, TaskScheduleSnapshot> {
		const map = new Map<string, TaskScheduleSnapshot>();
		for (const task of [...plannerStore.weekTasks, ...plannerStore.listTasks]) {
			if (task.parentId !== null) continue;
			map.set(task.id, {
				id: task.id,
				kind: task.kind,
				title: task.title,
				completed: task.completed,
				scheduledDate: task.scheduledDate,
				startMinute: task.startMinute,
				durationMinutes: task.durationMinutes,
				listId: task.listId
			});
		}
		return map;
	}

	async sendMessage(rawPrompt: string): Promise<void> {
		const prompt = rawPrompt.trim();
		if (!prompt || this.isLoading) return;

		this.error = null;
		const generation = this.chatGeneration;
		const controller = new AbortController();
		this.activeAbortController = controller;

		await this.init();
		if (generation !== this.chatGeneration) return;

		const cacheTitles = this.collectKnownTitles();
		const history = this.messages.slice(-8).map((m) => this.formatHistoryMessage(m, cacheTitles));

		this.messages.push({
			id: uuidv7(),
			role: 'user',
			content: prompt
		});

		this.isLoading = true;
		this.loadingStatus = t('aiStatusReadingContext');
		try {
			const {
				contextJson,
				titles: dbTitles,
				upcomingDays,
				preloaded
			} = await buildFullPlannerContext(this.behavior);
			if (generation !== this.chatGeneration) return;
			const knownDaysByDate = new Map<string, AiDaySummary>();
			for (const day of upcomingDays) {
				knownDaysByDate.set(day.date, day);
			}
			const queriedTitles: Record<string, string> = {};
			this.loadingStatus = t('aiThinking');

			const res = await requestAiAssistant(
				this.config,
				prompt,
				history,
				contextJson,
				i18n.locale,
				{
					behavior: this.behavior,
					memoryMarkdown: this.memoryMarkdown,
					signal: controller.signal,
					onQuery: async (q) => {
						const qr = await executeAiContextQuery(q, this.behavior, preloaded);
						if (qr.days) {
							for (const day of qr.days) {
								knownDaysByDate.set(day.date, day);
							}
						}
						if (qr.titles) {
							Object.assign(queriedTitles, qr.titles);
						}
						return qr;
					},
					onProgress: (q) => {
						if (generation === this.chatGeneration) {
							this.loadingStatus = this.statusForQuery(q);
						}
					},
					onValidateProposal: (actions) => {
						const allKnownDays = Array.from(knownDaysByDate.values());
						const check = simulateProposedActions({
							actions,
							existingTasksById: this.buildTaskSnapshotMap(),
							existingDays: allKnownDays,
							behavior: this.behavior,
							todayKey: todayDateKey(),
							nowMinute: getCurrentMinuteOfDay(),
							locale: i18n.locale,
							timeFormat: uiStore.timeFormat
						});
						if (check.summary.conflictCount === 0) return null;

						const conflictLines: string[] = [];
						const affectedDates = new Set<string>();
						actions.forEach((act, idx) => {
							const warnings = check.actionWarnings[idx];
							const diff = check.actionDiffs[idx];
							if (diff?.targetDate) affectedDates.add(diff.targetDate);
							if (!warnings || warnings.length === 0) return;
							const desc = describeAiAction(act, {
								getTaskTitle: (id) =>
									plannerStore.getTaskByIdFromCache(id)?.title ??
									cacheTitles[id] ??
									dbTitles[id] ??
									queriedTitles[id] ??
									null,
								getListTitle: (id) =>
									plannerStore.getListTitleById(id) ??
									cacheTitles[id] ??
									dbTitles[id] ??
									queriedTitles[id] ??
									null,
								getSpaceTitle: (id) =>
									plannerStore.getSpaceTitleById(id) ??
									cacheTitles[id] ??
									dbTitles[id] ??
									queriedTitles[id] ??
									null,
								locale: i18n.locale,
								timeFormat: uiStore.timeFormat
							});
							conflictLines.push(`- Action #${idx + 1} (${desc}): ${warnings.join('; ')}`);
						});

						const slotHints: string[] = [];
						for (const dateKey of affectedDates) {
							const dayObj = knownDaysByDate.get(dateKey);
							if (!dayObj) continue;
							const analysis = analyzeDaySchedule(dayObj, this.behavior, {
								todayKey: todayDateKey(),
								nowMinute: getCurrentMinuteOfDay(),
								timeFormat: uiStore.timeFormat
							});
							const slotsText = analysis.freeSlots
								.map(
									(s) =>
										`${s.label} (startMinute=${s.startMinute}, endMinute=${s.endMinute}, ${s.durationMinutes}m)`
								)
								.join(', ');
							slotHints.push(`- ${dateKey} freeSlots: ${slotsText || 'none'}`);
						}

						const collidesWithEvent = check.overlaps.some((o) => o.collidingKind === 'event');
						this.loadingStatus = t('aiThinking');
						return [
							'Validator detected schedule overlaps in your proposed actions:',
							...conflictLines,
							...(slotHints.length > 0 ? ['Available freeSlots on target days:', ...slotHints] : []),
							'How to resolve:',
							'- If the user did NOT ask for an exact conflicting hour (or asked to organize without conflicts), place every conflicting block strictly inside an open freeSlot leaving at least planningConfig.bufferMinutes between new blocks so there are ZERO overlaps, WITHOUT moving existing timed blocks unless the user explicitly asked to reorganize them.',
							...(collidesWithEvent
								? ['- One or more overlaps collide with a fixed event (kind="event"): NEVER move the event.']
								: []),
							'- If the user asked for an exact hour that is already occupied, OR the requested tasks do not fit without overlapping/rearranging existing timed blocks, AND the user has NOT already confirmed forcing the overlap in a previous turn: return "actions": [], explain what conflicts or does not fit, and suggest 1-2 concrete alternatives from freeSlots (or ask how they want to proceed).',
							'- Only keep overlapping actions if the user ALREADY explicitly confirmed overlapping in the conversation, and clearly note the overlap in "reply".',
							'Return ONLY valid JSON {"reply":"...","actions":[...]}.'
						].join('\n');
					}
				}
			);

			if (generation !== this.chatGeneration) return;

			const knownTitles = {
				...cacheTitles,
				...dbTitles,
				...queriedTitles,
				...res.resolvedTitles
			};

			const simulation =
				res.actions.length > 0
					? simulateProposedActions({
							actions: res.actions,
							existingTasksById: this.buildTaskSnapshotMap(),
							existingDays: Array.from(knownDaysByDate.values()),
							behavior: this.behavior,
							todayKey: todayDateKey(),
							nowMinute: getCurrentMinuteOfDay(),
							locale: i18n.locale,
							timeFormat: uiStore.timeFormat
						})
					: null;

			let memoryChange: AiMemoryChangeRecord | null = null;
			if (this.behavior.memoryEnabled && res.memoryUpdates.length > 0) {
				const previousMarkdown = this.memoryMarkdown;
				const { nextMarkdown, applied } = applyMemoryUpdatesToMarkdown(
					previousMarkdown,
					res.memoryUpdates,
					i18n.locale
				);
				if (applied.length > 0 && nextMarkdown !== previousMarkdown) {
					await this.setMemoryMarkdown(nextMarkdown);
					memoryChange = {
						previousMarkdown,
						applied,
						undone: false
					};
				}
			}

			this.messages.push({
				id: uuidv7(),
				role: 'assistant',
				content: this.replaceIdsWithTitles(res.reply, knownTitles),
				actions: res.actions,
				selectedIndices: res.actions.map((_, idx) => idx),
				resolvedTitles: knownTitles,
				actionDiffs: simulation?.actionDiffs,
				actionWarnings: simulation?.actionWarnings,
				proposalSummary: simulation?.summary ?? null,
				memoryChange,
				applied: false,
				cancelled: false,
				applying: false,
				applySummary: null
			});
		} catch (err) {
			if (
				generation !== this.chatGeneration ||
				(err instanceof DOMException && err.name === 'AbortError')
			) {
				return;
			}
			this.error = err instanceof Error ? err.message : String(err);
		} finally {
			if (generation === this.chatGeneration) {
				this.isLoading = false;
				this.loadingStatus = null;
				if (this.activeAbortController === controller) {
					this.activeAbortController = null;
				}
			}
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

		try {
			const { executed, undoCallbacks } = await executeAiProposedActions(msg.actions, selected);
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
