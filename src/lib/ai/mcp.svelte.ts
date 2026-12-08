import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import {
	buildListsIndex,
	findListIdByRef,
	findSpaceIdByRef,
	isValidDateKey,
	queryListTasks,
	queryOverdueTasks,
	queryScheduleRange,
	resolveReminderInput
} from '$lib/ai/context';
import {
	analyzeScheduleRange,
	applyMemoryUpdatesToMarkdown,
	getCurrentMinuteOfDay
} from '$lib/ai/schedule-analysis';
import type { AiMemorySection, AiMemoryUpdate } from '$lib/ai/types';
import { commands } from '$lib/commands';
import { isTauriRuntime } from '$lib/db';
import { formatMinutes, getWeekQueryBounds, todayDateKey } from '$lib/domain/dates';
import { ensureNotificationPermission } from '$lib/domain/notifications';
import { buildRRule, parseRRule, parseVirtualTaskId } from '$lib/domain/recurrence';
import type { Task, TaskKind } from '$lib/domain/types';
import { i18n, t } from '$lib/i18n';
import { aiStore } from '$lib/stores/ai.svelte';
import { plannerStore } from '$lib/stores/planner.svelte';
import { uiStore } from '$lib/stores/ui.svelte';

const STORAGE_KEY = 'weektodo_mcp_config';
const DEFAULT_PORT = 3847;

interface McpConfig {
	enabled: boolean;
	port: number;
}

interface McpStatus {
	running: boolean;
	port: number;
	url: string;
	token?: string;
}

interface McpToolCallEvent {
	requestId: string;
	name: string;
	arguments: Record<string, unknown>;
}

function readStoredConfig(): McpConfig {
	if (typeof localStorage === 'undefined') {
		return { enabled: false, port: DEFAULT_PORT };
	}
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return { enabled: false, port: DEFAULT_PORT };
		const parsed = JSON.parse(raw) as Partial<McpConfig>;
		const port =
			typeof parsed.port === 'number' &&
			Number.isInteger(parsed.port) &&
			parsed.port >= 1024 &&
			parsed.port <= 65535
				? parsed.port
				: DEFAULT_PORT;
		return {
			enabled: Boolean(parsed.enabled),
			port
		};
	} catch {
		return { enabled: false, port: DEFAULT_PORT };
	}
}

function sanitizeMcpRRule(raw: unknown): string | null {
	if (typeof raw !== 'string') return null;
	const cleaned = raw.trim().replace(/^RRULE:/i, '').trim();
	if (!/\bFREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)\b/i.test(cleaned)) return null;
	return buildRRule(parseRRule(cleaned));
}

class McpStore {
	private initial = readStoredConfig();
	enabled = $state<boolean>(this.initial.enabled);
	port = $state<number>(this.initial.port);
	running = $state<boolean>(false);
	url = $state<string>(`http://127.0.0.1:${this.initial.port}/mcp`);
	token = $state<string>('');
	busy = $state<boolean>(false);
	error = $state<string | null>(null);
	lastToolCall = $state<string | null>(null);
	private unlisten: UnlistenFn | null = null;
	private initialized = false;

	private persist() {
		if (typeof localStorage !== 'undefined') {
			localStorage.setItem(
				STORAGE_KEY,
				JSON.stringify({ enabled: this.enabled, port: this.port })
			);
		}
	}

	async init(): Promise<void> {
		if (this.initialized || !isTauriRuntime()) return;
		this.initialized = true;

		this.unlisten = await listen<McpToolCallEvent>('mcp-tool-call', (event) => {
			void this.handleToolCall(event.payload);
		});

		try {
			const status = await invoke<McpStatus>('mcp_status');
			this.running = status.running;
			this.url = status.url;
			if (status.token) this.token = status.token;
			if (this.enabled && !status.running) {
				await this.start();
			}
		} catch (err) {
			this.error = err instanceof Error ? err.message : String(err);
		}
	}

	destroy() {
		this.unlisten?.();
		this.unlisten = null;
	}

	async start(): Promise<void> {
		if (!isTauriRuntime() || this.busy) return;
		this.busy = true;
		this.error = null;
		try {
			const status = await invoke<McpStatus>('mcp_start', { port: this.port });
			this.running = status.running;
			this.port = status.port;
			this.url = status.url;
			if (status.token) this.token = status.token;
			this.enabled = true;
			this.persist();
		} catch (err) {
			this.error = err instanceof Error ? err.message : String(err);
			this.enabled = false;
			this.running = false;
			this.persist();
		} finally {
			this.busy = false;
		}
	}

	async stop(): Promise<void> {
		if (!isTauriRuntime() || this.busy) return;
		this.busy = true;
		this.error = null;
		try {
			const status = await invoke<McpStatus>('mcp_stop');
			this.running = status.running;
			this.url = status.url;
			if (status.token) this.token = status.token;
			this.enabled = false;
			this.persist();
		} catch (err) {
			this.error = err instanceof Error ? err.message : String(err);
		} finally {
			this.busy = false;
		}
	}

	async setEnabled(next: boolean): Promise<void> {
		if (next) {
			await this.start();
		} else {
			await this.stop();
		}
	}

	async setPort(nextPort: number): Promise<void> {
		if (!Number.isInteger(nextPort) || nextPort < 1024 || nextPort > 65535) {
			this.error = t('mcpErrorInvalidPort');
			return;
		}
		this.port = nextPort;
		this.url = `http://127.0.0.1:${nextPort}/mcp`;
		this.persist();
		if (this.running || this.enabled) {
			await this.start();
		}
	}

	async regenerateToken(): Promise<void> {
		if (!isTauriRuntime() || this.busy) return;
		this.busy = true;
		this.error = null;
		try {
			const status = await invoke<McpStatus>('mcp_regenerate_token');
			this.running = status.running;
			this.port = status.port;
			this.url = status.url;
			if (status.token) this.token = status.token;
		} catch (err) {
			this.error = err instanceof Error ? err.message : String(err);
		} finally {
			this.busy = false;
		}
	}

	getClientConfigJson(): string {
		const serverConfig: Record<string, unknown> = {
			url: this.url
		};
		if (this.token) {
			serverConfig.headers = {
				Authorization: `Bearer ${this.token}`
			};
		}
		return JSON.stringify(
			{
				mcpServers: {
					weektodo: serverConfig
				}
			},
			null,
			2
		);
	}

	getStdioBridgeCommand(): string {
		if (this.token) {
			return `npx -y mcp-remote ${this.url} --header "Authorization: Bearer ${this.token}"`;
		}
		return `npx -y mcp-remote ${this.url}`;
	}

	private async resolveTargetListId(
		rawListId?: string | null,
		rawListTitle?: string | null
	): Promise<string | null> {
		if (plannerStore.allLists.length === 0) {
			await plannerStore.refreshSpaces();
		}
		return findListIdByRef(plannerStore.allLists, rawListId, rawListTitle);
	}

	private async resolveTargetSpaceId(
		rawSpaceId?: string | null,
		rawSpaceTitle?: string | null
	): Promise<string | null> {
		if (plannerStore.spaces.length === 0) {
			await plannerStore.refreshSpaces();
		}
		return findSpaceIdByRef(plannerStore.spaces, rawSpaceId, rawSpaceTitle);
	}

	private async handleToolCall(payload: McpToolCallEvent): Promise<void> {
		this.lastToolCall = payload.name;
		try {
			const result = await this.executeTool(payload.name, payload.arguments ?? {});
			await invoke('mcp_tool_response', {
				requestId: payload.requestId,
				result,
				isError: false
			});
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			await invoke('mcp_tool_response', {
				requestId: payload.requestId,
				result: { error: msg },
				isError: true
			});
		}
	}

	private async executeTool(name: string, args: Record<string, unknown>): Promise<unknown> {
		if (name === 'get_planner_overview') {
			const today = todayDateKey();
			const hasRange = isValidDateKey(args.startDate);
			const anchor = isValidDateKey(args.anchorDate) ? args.anchorDate : today;
			const bounds = hasRange
				? {
						startDate: args.startDate as string,
						endDate: isValidDateKey(args.endDate)
							? (args.endDate as string)
							: (args.startDate as string)
					}
				: getWeekQueryBounds(anchor, uiStore.weekStartsOn);

			const [spaces, allLists, rules] = await Promise.all([
				commands.listSpaces(),
				commands.listAllLists(),
				commands.listRecurrenceRules()
			]);
			const [schedule, allListTasks, overdueCount] = await Promise.all([
				queryScheduleRange(bounds.startDate, bounds.endDate, {
					preloadedRules: rules,
					preloadedLists: allLists,
					preloadedSpaces: spaces
				}),
				commands.listTasksForLists(allLists.map((l) => l.id)),
				commands.countOverdueTasks(today)
			]);
			const { lists } = buildListsIndex(allLists, allListTasks);

			return {
				today,
				weekStartsOn: uiStore.weekStartsOn,
				activeViewAnchorDate: plannerStore.anchorDate,
				activeSpaceId: uiStore.activeSpaceId,
				range: { startDate: schedule.startDate, endDate: schedule.endDate },
				overdueCount,
				spaces: spaces.map((s) => ({ id: s.id, title: s.title })),
				lists,
				weekDays: schedule.days
			};
		}

		if (name === 'get_list_tasks') {
			const res = await queryListTasks({
				listId: typeof args.listId === 'string' ? args.listId.trim() : null,
				listTitle: typeof args.listTitle === 'string' ? args.listTitle.trim() : null,
				spaceId: typeof args.spaceId === 'string' ? args.spaceId.trim() : null,
				spaceTitle: typeof args.spaceTitle === 'string' ? args.spaceTitle.trim() : null,
				includeCompleted: Boolean(args.includeCompleted)
			});
			return {
				includeCompleted: Boolean(args.includeCompleted),
				lists: res.lists
			};
		}

		if (name === 'get_overdue_tasks') {
			const res = await queryOverdueTasks(todayDateKey());
			return {
				today: todayDateKey(),
				count: res.count,
				tasks: res.tasks
			};
		}

		if (name === 'get_tasks_in_range') {
			if (!isValidDateKey(args.startDate)) {
				throw new Error(t('mcpErrorFieldRequired').replace('{field}', 'startDate (YYYY-MM-DD)'));
			}
			const endDate = isValidDateKey(args.endDate) ? args.endDate : args.startDate;
			const schedule = await queryScheduleRange(args.startDate, endDate);
			const includeOverdue = Boolean(args.includeOverdue);
			const overdue = includeOverdue ? await queryOverdueTasks(todayDateKey()) : null;
			return {
				today: todayDateKey(),
				startDate: schedule.startDate,
				endDate: schedule.endDate,
				days: schedule.days,
				...(overdue ? { overdueTasks: overdue.tasks } : {})
			};
		}

		if (name === 'search_tasks') {
			const query = typeof args.query === 'string' ? args.query.trim() : '';
			if (!query) throw new Error(t('mcpErrorFieldRequired').replace('{field}', 'query'));
			const limit = typeof args.limit === 'number' && args.limit > 0 ? Math.round(args.limit) : 30;
			return commands.search(query, limit);
		}

		if (name === 'create_space') {
			const title = typeof args.title === 'string' ? args.title.trim() : '';
			if (!title) throw new Error(t('mcpErrorFieldRequired').replace('{field}', 'title'));
			return plannerStore.createSpace(title);
		}

		if (name === 'create_list') {
			const title = typeof args.title === 'string' ? args.title.trim() : '';
			if (!title) throw new Error(t('mcpErrorFieldRequired').replace('{field}', 'title'));
			let spaceId: string | null = uiStore.activeSpaceId;
			if (args.spaceId === null) {
				spaceId = null;
			} else if (typeof args.spaceId === 'string' && args.spaceId.trim()) {
				spaceId = await this.resolveTargetSpaceId(args.spaceId.trim(), null);
				if (!spaceId) {
					throw new Error(t('aiErrorSpaceNotFound').replace('{name}', String(args.spaceId)));
				}
			} else if (typeof args.spaceTitle === 'string' && args.spaceTitle.trim()) {
				spaceId = await this.resolveTargetSpaceId(null, args.spaceTitle.trim());
				if (!spaceId) {
					throw new Error(t('aiErrorSpaceNotFound').replace('{name}', String(args.spaceTitle)));
				}
			}
			return plannerStore.createList(title, spaceId);
		}

		if (name === 'update_list') {
			const rawListId = typeof args.listId === 'string' ? args.listId.trim() : null;
			const rawListTitle = typeof args.listTitle === 'string' ? args.listTitle.trim() : null;
			const resolvedListId = await this.resolveTargetListId(rawListId, rawListTitle);
			if (!resolvedListId) {
				throw new Error(t('aiErrorListNotFound').replace('{name}', rawListTitle ?? rawListId ?? ''));
			}
			const patch: { title?: string; spaceId?: string | null } = {};
			if (typeof args.title === 'string' && args.title.trim()) {
				patch.title = args.title.trim();
			}
			if (args.spaceId === null || args.spaceTitle === null) {
				patch.spaceId = null;
			} else if (typeof args.spaceId === 'string' && args.spaceId.trim()) {
				const resolvedSpace = await this.resolveTargetSpaceId(args.spaceId.trim(), null);
				if (!resolvedSpace) {
					throw new Error(t('aiErrorSpaceNotFound').replace('{name}', String(args.spaceId)));
				}
				patch.spaceId = resolvedSpace;
			} else if (typeof args.spaceTitle === 'string' && args.spaceTitle.trim()) {
				const resolvedSpace = await this.resolveTargetSpaceId(null, args.spaceTitle.trim());
				if (!resolvedSpace) {
					throw new Error(t('aiErrorSpaceNotFound').replace('{name}', String(args.spaceTitle)));
				}
				patch.spaceId = resolvedSpace;
			}
			if (patch.title === undefined && patch.spaceId === undefined) {
				throw new Error(t('mcpErrorUpdateListFields'));
			}
			return plannerStore.updateList(resolvedListId, patch);
		}

		if (name === 'delete_list') {
			const rawListId = typeof args.listId === 'string' ? args.listId.trim() : null;
			const rawListTitle = typeof args.listTitle === 'string' ? args.listTitle.trim() : null;
			const resolvedListId = await this.resolveTargetListId(rawListId, rawListTitle);
			if (!resolvedListId) {
				throw new Error(t('aiErrorListNotFound').replace('{name}', rawListTitle ?? rawListId ?? ''));
			}
			await plannerStore.deleteList(resolvedListId);
			return { deleted: true, listId: resolvedListId };
		}

		if (name === 'create_subtask') {
			const parentTaskId = typeof args.parentTaskId === 'string' ? args.parentTaskId.trim() : '';
			const title = typeof args.title === 'string' ? args.title.trim() : '';
			if (!parentTaskId || !title) {
				throw new Error(t('mcpErrorFieldsRequired').replace('{fields}', 'parentTaskId, title'));
			}
			return plannerStore.createSubtask(parentTaskId, title);
		}

		if (name === 'create_task') {
			const title = typeof args.title === 'string' ? args.title.trim() : '';
			if (!title) throw new Error(t('mcpErrorFieldRequired').replace('{field}', 'title'));
			const kind: TaskKind = args.kind === 'event' ? 'event' : 'task';

			const rawListId = typeof args.listId === 'string' ? args.listId.trim() : null;
			const rawListTitle = typeof args.listTitle === 'string' ? args.listTitle.trim() : null;
			const hasListTarget = Boolean(rawListId || rawListTitle);
			if (kind === 'event' && hasListTarget) {
				throw new Error(t('mcpErrorEventRequiresDay'));
			}
			const resolvedListId = hasListTarget
				? await this.resolveTargetListId(rawListId, rawListTitle)
				: null;
			if (hasListTarget && !resolvedListId) {
				throw new Error(t('aiErrorListNotFound').replace('{name}', rawListTitle ?? rawListId ?? ''));
			}

			const scheduledDate =
				typeof args.scheduledDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.scheduledDate)
					? args.scheduledDate
					: todayDateKey();
			const startMinute =
				typeof args.startMinute === 'number' &&
				Number.isInteger(args.startMinute) &&
				args.startMinute >= 0 &&
				args.startMinute <= 1439
					? args.startMinute
					: null;
			const durationMinutes =
				typeof args.durationMinutes === 'number' && args.durationMinutes > 0
					? Math.round(args.durationMinutes)
					: startMinute !== null
						? 60
						: null;
			const notes = typeof args.notes === 'string' && args.notes.trim() ? args.notes.trim() : null;
			const color = typeof args.color === 'string' && args.color.trim() ? args.color.trim() : null;
			const subtasks = Array.isArray(args.subtasks)
				? args.subtasks.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
				: [];
			const rrule = sanitizeMcpRRule(args.rrule);
			const endDate =
				typeof args.recurrenceEndDate === 'string' &&
				/^\d{4}-\d{2}-\d{2}$/.test(args.recurrenceEndDate)
					? args.recurrenceEndDate
					: null;

			const rawLinkedListId =
				typeof args.linkedListId === 'string' && args.linkedListId.trim()
					? args.linkedListId.trim()
					: null;
			const rawLinkedListTitle =
				typeof args.linkedListTitle === 'string' && args.linkedListTitle.trim()
					? args.linkedListTitle.trim()
					: null;
			const rawLinkedSpaceId =
				typeof args.linkedSpaceId === 'string' && args.linkedSpaceId.trim()
					? args.linkedSpaceId.trim()
					: null;
			const rawLinkedSpaceTitle =
				typeof args.linkedSpaceTitle === 'string' && args.linkedSpaceTitle.trim()
					? args.linkedSpaceTitle.trim()
					: null;
			let linkedListId: string | null = null;
			let linkedSpaceId: string | null = null;
			if (!resolvedListId) {
				if (rawLinkedListId || rawLinkedListTitle) {
					linkedListId = await this.resolveTargetListId(rawLinkedListId, rawLinkedListTitle);
					if (!linkedListId) {
						throw new Error(
							t('aiErrorLinkedListNotFound').replace(
								'{name}',
								rawLinkedListTitle ?? rawLinkedListId ?? ''
							)
						);
					}
				} else if (rawLinkedSpaceId || rawLinkedSpaceTitle) {
					linkedSpaceId = await this.resolveTargetSpaceId(rawLinkedSpaceId, rawLinkedSpaceTitle);
					if (!linkedSpaceId) {
						throw new Error(
							t('aiErrorLinkedSpaceNotFound').replace(
								'{name}',
								rawLinkedSpaceTitle ?? rawLinkedSpaceId ?? ''
							)
						);
					}
				}
			}

			const reminderMinute =
				args.reminderMinute === null
					? null
					: typeof args.reminderMinute === 'number' &&
						  Number.isInteger(args.reminderMinute) &&
						  args.reminderMinute >= 0 &&
						  args.reminderMinute <= 1439
						? args.reminderMinute
						: undefined;
			const reminderOffsetMinutes =
				args.reminderOffsetMinutes === null
					? null
					: typeof args.reminderOffsetMinutes === 'number' && args.reminderOffsetMinutes >= 0
						? Math.round(args.reminderOffsetMinutes)
						: undefined;
			const reminder = !resolvedListId
				? resolveReminderInput({
						reminderMinute,
						reminderOffsetMinutes,
						scheduledDate,
						startMinute
					})
				: {};
			if (reminder.reminderAt) {
				void ensureNotificationPermission();
			}

			if (rrule && !resolvedListId) {
				const rule = await commands.createRecurrenceRule({
					kind,
					title,
					notes,
					rrule,
					startDate: scheduledDate,
					endDate,
					startMinute,
					durationMinutes,
					color,
					reminderOffsetMinutes: reminder.reminderOffsetMinutes ?? null,
					linkedListId,
					linkedSpaceId,
					subtaskTemplates: kind === 'event' ? [] : subtasks
				});
				await plannerStore.refreshAllTaskViews();
				return { recurrenceRule: rule };
			}

			let created: Task;
			if (resolvedListId) {
				created = await plannerStore.createTaskInList(resolvedListId, title);
				if (notes || color || durationMinutes) {
					created = await plannerStore.updateTask(created.id, { notes, color, durationMinutes });
				}
			} else if (startMinute !== null) {
				created = await plannerStore.createTimedBlock(
					scheduledDate,
					startMinute,
					title,
					durationMinutes ?? 60,
					kind
				);
				if (notes || color || reminder.reminderAt !== undefined || linkedListId || linkedSpaceId) {
					created = await plannerStore.updateTask(created.id, {
						...(notes ? { notes } : {}),
						...(color ? { color } : {}),
						...(reminder.reminderAt !== undefined ? { reminderAt: reminder.reminderAt } : {}),
						...(linkedListId ? { linkedListId, linkedSpaceId: null } : {}),
						...(linkedSpaceId ? { linkedSpaceId, linkedListId: null } : {})
					});
				}
			} else {
				created = await plannerStore.createTaskInDay(scheduledDate, title, kind);
				if (
					notes ||
					color ||
					durationMinutes ||
					reminder.reminderAt !== undefined ||
					linkedListId ||
					linkedSpaceId
				) {
					created = await plannerStore.updateTask(created.id, {
						...(notes ? { notes } : {}),
						...(color ? { color } : {}),
						...(durationMinutes ? { durationMinutes } : {}),
						...(reminder.reminderAt !== undefined ? { reminderAt: reminder.reminderAt } : {}),
						...(linkedListId ? { linkedListId, linkedSpaceId: null } : {}),
						...(linkedSpaceId ? { linkedSpaceId, linkedListId: null } : {})
					});
				}
			}

			if (kind !== 'event') {
				for (const subTitle of subtasks) {
					await plannerStore.createSubtask(created.id, subTitle);
				}
			}
			return created;
		}

		if (name === 'update_task') {
			const taskId = typeof args.taskId === 'string' ? args.taskId.trim() : '';
			if (!taskId) throw new Error(t('mcpErrorFieldRequired').replace('{field}', 'taskId'));
			const patch: Parameters<typeof plannerStore.updateTask>[1] = {};
			if (typeof args.title === 'string' && args.title.trim()) patch.title = args.title.trim();
			if (args.notes === null || typeof args.notes === 'string') patch.notes = args.notes;
			if (
				args.startMinute === null ||
				(typeof args.startMinute === 'number' &&
					Number.isInteger(args.startMinute) &&
					args.startMinute >= 0 &&
					args.startMinute <= 1439)
			) {
				patch.startMinute = args.startMinute;
			}
			if (
				args.durationMinutes === null ||
				(typeof args.durationMinutes === 'number' && args.durationMinutes > 0)
			) {
				patch.durationMinutes =
					typeof args.durationMinutes === 'number'
						? Math.round(args.durationMinutes)
						: args.durationMinutes;
			}
			if (args.color === null || typeof args.color === 'string') patch.color = args.color;

			const reminderMinute =
				args.reminderMinute === null
					? null
					: typeof args.reminderMinute === 'number' &&
						  Number.isInteger(args.reminderMinute) &&
						  args.reminderMinute >= 0 &&
						  args.reminderMinute <= 1439
						? args.reminderMinute
						: undefined;
			const reminderOffsetMinutes =
				args.reminderOffsetMinutes === null
					? null
					: typeof args.reminderOffsetMinutes === 'number' && args.reminderOffsetMinutes >= 0
						? Math.round(args.reminderOffsetMinutes)
						: undefined;
			if (reminderMinute !== undefined || reminderOffsetMinutes !== undefined) {
				const virtualParsed = parseVirtualTaskId(taskId);
				const existing = virtualParsed
					? null
					: (plannerStore.getTaskByIdFromCache(taskId) ?? (await commands.getTaskById(taskId)));
				const virtualRule = virtualParsed
					? plannerStore.recurrenceRules.find((r) => r.id === virtualParsed.ruleId) ?? null
					: null;
				const reminder = resolveReminderInput({
					reminderMinute,
					reminderOffsetMinutes,
					scheduledDate: existing?.scheduledDate ?? virtualParsed?.occurrenceDate ?? null,
					startMinute:
						patch.startMinute !== undefined
							? patch.startMinute
							: (existing?.startMinute ?? virtualRule?.startMinute ?? null)
				});
				if (reminder.reminderAt !== undefined) {
					patch.reminderAt = reminder.reminderAt;
				}
				if (reminder.reminderAt) {
					void ensureNotificationPermission();
				}
			}

			const rawLinkedListId =
				typeof args.linkedListId === 'string' && args.linkedListId.trim()
					? args.linkedListId.trim()
					: null;
			const rawLinkedListTitle =
				typeof args.linkedListTitle === 'string' && args.linkedListTitle.trim()
					? args.linkedListTitle.trim()
					: null;
			const rawLinkedSpaceId =
				typeof args.linkedSpaceId === 'string' && args.linkedSpaceId.trim()
					? args.linkedSpaceId.trim()
					: null;
			const rawLinkedSpaceTitle =
				typeof args.linkedSpaceTitle === 'string' && args.linkedSpaceTitle.trim()
					? args.linkedSpaceTitle.trim()
					: null;
			if (rawLinkedListId || rawLinkedListTitle) {
				const id = await this.resolveTargetListId(rawLinkedListId, rawLinkedListTitle);
				if (!id) {
					throw new Error(
						t('aiErrorLinkedListNotFound').replace(
							'{name}',
							rawLinkedListTitle ?? rawLinkedListId ?? ''
						)
					);
				}
				patch.linkedListId = id;
				patch.linkedSpaceId = null;
			} else if (rawLinkedSpaceId || rawLinkedSpaceTitle) {
				const id = await this.resolveTargetSpaceId(rawLinkedSpaceId, rawLinkedSpaceTitle);
				if (!id) {
					throw new Error(
						t('aiErrorLinkedSpaceNotFound').replace(
							'{name}',
							rawLinkedSpaceTitle ?? rawLinkedSpaceId ?? ''
						)
					);
				}
				patch.linkedSpaceId = id;
				patch.linkedListId = null;
			} else {
				if (args.linkedListId === null || args.linkedListTitle === null) {
					patch.linkedListId = null;
				}
				if (args.linkedSpaceId === null || args.linkedSpaceTitle === null) {
					patch.linkedSpaceId = null;
				}
			}

			const scope =
				args.scope === 'single' || args.scope === 'future' || args.scope === 'all'
					? args.scope
					: 'single';
			const updated = await plannerStore.updateTask(taskId, patch, scope);
			if (args.rrule === null) {
				await plannerStore.setTaskRecurrence(updated.id, null, null);
			} else if (typeof args.rrule === 'string') {
				const parsed = sanitizeMcpRRule(args.rrule);
				if (parsed) {
					const endDate =
						typeof args.recurrenceEndDate === 'string' &&
						/^\d{4}-\d{2}-\d{2}$/.test(args.recurrenceEndDate)
							? args.recurrenceEndDate
							: null;
					await plannerStore.setTaskRecurrence(updated.id, parsed, endDate);
				}
			}
			return updated;
		}

		if (name === 'complete_task') {
			const taskId = typeof args.taskId === 'string' ? args.taskId.trim() : '';
			if (!taskId || typeof args.completed !== 'boolean') {
				throw new Error(t('mcpErrorFieldsRequired').replace('{fields}', 'taskId, completed'));
			}
			await plannerStore.toggleTask(taskId, args.completed);
			return { taskId, completed: args.completed };
		}

		if (name === 'move_task') {
			const taskId = typeof args.taskId === 'string' ? args.taskId.trim() : '';
			if (!taskId) throw new Error(t('mcpErrorFieldRequired').replace('{field}', 'taskId'));
			const rawListId = typeof args.listId === 'string' ? args.listId.trim() : null;
			const rawListTitle = typeof args.listTitle === 'string' ? args.listTitle.trim() : null;
			if (rawListId || rawListTitle) {
				const resolvedListId = await this.resolveTargetListId(rawListId, rawListTitle);
				if (!resolvedListId) {
					throw new Error(
						t('aiErrorTargetListNotFound').replace('{name}', rawListTitle ?? rawListId ?? '')
					);
				}
				await plannerStore.moveTaskToList(taskId, resolvedListId);
				return { taskId, listId: resolvedListId };
			}
			if (typeof args.scheduledDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.scheduledDate)) {
				const startMinute =
					args.startMinute === null ||
					(typeof args.startMinute === 'number' &&
						Number.isInteger(args.startMinute) &&
						args.startMinute >= 0 &&
						args.startMinute <= 1439)
						? args.startMinute
						: undefined;
				const durationMinutes =
					args.durationMinutes === null ||
					(typeof args.durationMinutes === 'number' && args.durationMinutes > 0)
						? typeof args.durationMinutes === 'number'
							? Math.round(args.durationMinutes)
							: args.durationMinutes
						: undefined;
				await plannerStore.moveTaskToDay(taskId, args.scheduledDate, startMinute, durationMinutes);
				return { taskId, scheduledDate: args.scheduledDate, startMinute, durationMinutes };
			}
			throw new Error(t('mcpErrorMoveTargetRequired'));
		}

		if (name === 'delete_task') {
			const taskId = typeof args.taskId === 'string' ? args.taskId.trim() : '';
			if (!taskId) throw new Error(t('mcpErrorFieldRequired').replace('{field}', 'taskId'));
			if (args.scope === 'future' || args.scope === 'all') {
				await plannerStore.deleteRecurringOccurrence(taskId, args.scope);
			} else {
				await plannerStore.deleteTask(taskId);
			}
			return { deleted: true, taskId };
		}

		if (name === 'rollover_overdue') {
			await plannerStore.rolloverOverdue();
			return { ok: true, overdueCount: plannerStore.overdueCount };
		}

		if (name === 'get_schedule_availability') {
			if (!isValidDateKey(args.startDate)) {
				throw new Error(t('mcpErrorFieldRequired').replace('{field}', 'startDate (YYYY-MM-DD)'));
			}
			await aiStore.init();
			const endDate = isValidDateKey(args.endDate) ? args.endDate : args.startDate;
			const today = todayDateKey();
			const nowMinute = getCurrentMinuteOfDay();
			const minSlotMinutes =
				typeof args.minSlotMinutes === 'number' && args.minSlotMinutes > 0
					? Math.round(args.minSlotMinutes)
					: undefined;
			const respectCurrentTime =
				typeof args.respectCurrentTime === 'boolean' ? args.respectCurrentTime : undefined;
			const schedule = await queryScheduleRange(args.startDate, endDate);
			const analyzed = analyzeScheduleRange(schedule.days, aiStore.behavior, {
				todayKey: today,
				nowMinute,
				timeFormat: uiStore.timeFormat,
				minSlotMinutes,
				respectCurrentTime
			});
			return {
				today,
				currentTimeMinute: nowMinute,
				currentTime: formatMinutes(nowMinute, uiStore.timeFormat),
				startDate: schedule.startDate,
				endDate: schedule.endDate,
				planningConfig: aiStore.behavior,
				totals: analyzed.totals,
				days: analyzed.days.map((d) => ({
					date: d.date,
					label: d.label,
					isToday: d.isToday,
					analysis: d.analysis,
					tasks: d.tasks
				}))
			};
		}

		if (name === 'get_ai_memory') {
			await aiStore.init();
			return {
				enabled: aiStore.behavior.memoryEnabled,
				memoryMarkdown: aiStore.memoryMarkdown,
				behavior: aiStore.behavior
			};
		}

		if (name === 'update_ai_memory') {
			await aiStore.init();
			if (typeof args.memoryMarkdown === 'string') {
				await aiStore.setMemoryMarkdown(args.memoryMarkdown);
				return {
					ok: true,
					memoryMarkdown: aiStore.memoryMarkdown,
					applied: [{ op: 'replace_all', text: 'Updated full memory markdown' }]
				};
			}
			const rawUpdates = Array.isArray(args.updates) ? args.updates : [];
			const sanitized: AiMemoryUpdate[] = [];
			for (const entry of rawUpdates) {
				if (!entry || typeof entry !== 'object') continue;
				const obj = entry as Record<string, unknown>;
				const sec: AiMemorySection | undefined =
					obj.section === 'facts' || obj.section === 'preferences' || obj.section === 'rules'
						? obj.section
						: undefined;
				if (obj.op === 'add' && typeof obj.text === 'string' && obj.text.trim()) {
					sanitized.push({ op: 'add', section: sec ?? 'preferences', text: obj.text.trim() });
				} else if (
					obj.op === 'replace' &&
					typeof obj.match === 'string' &&
					obj.match.trim() &&
					typeof obj.text === 'string' &&
					obj.text.trim()
				) {
					sanitized.push({
						op: 'replace',
						match: obj.match.trim(),
						text: obj.text.trim(),
						...(sec ? { section: sec } : {})
					});
				} else if (obj.op === 'remove' && typeof obj.match === 'string' && obj.match.trim()) {
					sanitized.push({ op: 'remove', match: obj.match.trim() });
				}
			}
			if (sanitized.length === 0) {
				throw new Error(t('mcpErrorMemoryUpdateRequired'));
			}
			const { nextMarkdown, applied } = applyMemoryUpdatesToMarkdown(
				aiStore.memoryMarkdown,
				sanitized,
				i18n.locale
			);
			await aiStore.setMemoryMarkdown(nextMarkdown);
			return {
				ok: true,
				memoryMarkdown: aiStore.memoryMarkdown,
				applied
			};
		}

		throw new Error(t('mcpErrorUnknownTool').replace('{name}', name));
	}
}

export const mcpStore = new McpStore();
