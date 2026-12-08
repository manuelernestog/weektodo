import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from '$lib/db';
import { formatMinutes, formatTimeRange } from '$lib/domain/dates';
import { buildRRule, formatRecurrenceSummary, parseRRule } from '$lib/domain/recurrence';
import { t, type Locale } from '$lib/i18n';
import type {
	AiBehaviorConfig,
	AiConfig,
	AiContextQuery,
	AiMemorySection,
	AiMemoryUpdate,
	AiProposedAction,
	AiProviderId
} from './types';

export const PROVIDER_DEFAULTS: Record<
	AiProviderId,
	{ label: string; baseUrl: string; model: string; requiresKey: boolean }
> = {
	lmstudio: {
		label: 'LM Studio',
		baseUrl: 'http://localhost:1234/v1',
		model: 'local-model',
		requiresKey: false
	},
	ollama: {
		label: 'Ollama',
		baseUrl: 'http://localhost:11434/v1',
		model: 'llama3.2',
		requiresKey: false
	},
	openai: {
		label: 'OpenAI / Compatible',
		baseUrl: 'https://api.openai.com/v1',
		model: 'gpt-4o-mini',
		requiresKey: true
	},
	gemini: {
		label: 'Google Gemini',
		baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
		model: 'gemini-flash-latest',
		requiresKey: true
	},
	anthropic: {
		label: 'Anthropic Claude',
		baseUrl: 'https://api.anthropic.com/v1',
		model: 'claude-3-5-haiku-latest',
		requiresKey: true
	}
};

interface HttpResponsePayload {
	status: number;
	body: number[];
}

async function aiHttpRequest(
	method: string,
	url: string,
	headers: [string, string][] = [],
	bodyObj?: unknown,
	timeoutSecs = 180
): Promise<{ status: number; text: string }> {
	const encodedBody =
		bodyObj !== undefined ? new TextEncoder().encode(JSON.stringify(bodyObj)) : undefined;

	if (isTauriRuntime()) {
		const resp = await invoke<HttpResponsePayload>('sync_http_request', {
			method,
			url,
			headers,
			body: encodedBody ? Array.from(encodedBody) : null,
			timeoutSecs
		});
		return {
			status: resp.status,
			text: new TextDecoder().decode(new Uint8Array(resp.body))
		};
	}

	const headerRecord: Record<string, string> = {};
	for (const [k, v] of headers) headerRecord[k] = v;
	const resp = await fetch(url, {
		method,
		headers: headerRecord,
		body: bodyObj !== undefined ? JSON.stringify(bodyObj) : undefined
	});
	return {
		status: resp.status,
		text: await resp.text()
	};
}

function normalizeBaseUrl(url: string, fallback: string): string {
	return (url.trim() || fallback).replace(/\/+$/, '');
}

function extractApiError(status: number, text: string): string {
	try {
		const parsed = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
		if (typeof parsed.error === 'string' && parsed.error) return `HTTP ${status}: ${parsed.error}`;
		if (parsed.error && typeof parsed.error === 'object' && parsed.error.message) {
			return `HTTP ${status}: ${parsed.error.message}`;
		}
		if (parsed.message) return `HTTP ${status}: ${parsed.message}`;
	} catch {
	}
	const trimmed = text.trim();
	return trimmed ? `HTTP ${status}: ${trimmed.slice(0, 180)}` : `HTTP ${status}`;
}

export async function fetchAvailableModels(config: AiConfig): Promise<string[]> {
	const baseUrl = normalizeBaseUrl(config.baseUrl, PROVIDER_DEFAULTS[config.provider].baseUrl);
	const apiKey = config.apiKey.trim();

	if (config.provider === 'gemini') {
		if (!apiKey) {
			throw new Error(
				t('aiErrorMissingApiKey').replace('{provider}', PROVIDER_DEFAULTS.gemini.label)
			);
		}
		const resp = await aiHttpRequest(
			'GET',
			`${baseUrl}/models?key=${encodeURIComponent(apiKey)}`,
			[],
			undefined,
			15
		);
		if (resp.status < 200 || resp.status >= 300) {
			throw new Error(extractApiError(resp.status, resp.text));
		}
		const parsed = JSON.parse(resp.text) as {
			models?: { name?: string; supportedGenerationMethods?: string[] }[];
		};
		return (parsed.models ?? [])
			.filter(
				(m) =>
					!Array.isArray(m.supportedGenerationMethods) ||
					m.supportedGenerationMethods.includes('generateContent')
			)
			.map((m) => (typeof m.name === 'string' ? m.name.replace(/^models\//, '').trim() : ''))
			.filter((name) => name.length > 0 && name.includes('gemini'));
	}

	if (config.provider === 'anthropic') {
		if (!apiKey) {
			throw new Error(
				t('aiErrorMissingApiKey').replace('{provider}', PROVIDER_DEFAULTS.anthropic.label)
			);
		}
		const resp = await aiHttpRequest(
			'GET',
			`${baseUrl}/models`,
			[
				['x-api-key', apiKey],
				['anthropic-version', '2023-06-01']
			],
			undefined,
			15
		);
		if (resp.status < 200 || resp.status >= 300) {
			throw new Error(extractApiError(resp.status, resp.text));
		}
		const parsed = JSON.parse(resp.text) as { data?: { id?: string }[] };
		return (parsed.data ?? [])
			.map((m) => m.id?.trim() ?? '')
			.filter((id) => id.length > 0);
	}

	const headers: [string, string][] = [];
	if (apiKey) {
		headers.push(['Authorization', `Bearer ${apiKey}`]);
	}
	const resp = await aiHttpRequest('GET', `${baseUrl}/models`, headers, undefined, 15);
	if (resp.status < 200 || resp.status >= 300) {
		throw new Error(extractApiError(resp.status, resp.text));
	}
	const parsed = JSON.parse(resp.text) as { data?: { id?: string }[]; models?: { name?: string }[] };
	const ids = (parsed.data ?? [])
		.map((m) => m.id)
		.filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
	if (ids.length > 0) return ids;
	return (parsed.models ?? [])
		.map((m) => m.name)
		.filter((n): n is string => typeof n === 'string' && n.trim().length > 0);
}

interface OpenAiToolCall {
	id: string;
	type?: string;
	function: {
		name: string;
		arguments: string;
	};
}

interface ProviderTurnResponse {
	text: string;
	toolCalls?: { id: string; name: string; args: Record<string, unknown> }[];
	rawAssistantPayload?: unknown;
}

const AI_READ_TOOLS = [
	{
		name: 'get_tasks_in_range',
		description:
			'Fetch scheduled tasks (including recurring occurrences and subtasks) from the WeekToDo database for any date range YYYY-MM-DD, independent of the current UI view. Use this whenever the user asks about dates, weeks, or months outside the initial 2-week window.',
		parameters: {
			type: 'object',
			properties: {
				startDate: {
					type: 'string',
					description: 'Start date YYYY-MM-DD (inclusive).'
				},
				endDate: {
					type: 'string',
					description: 'End date YYYY-MM-DD (inclusive; defaults to startDate for a single day, max 62 days).'
				}
			},
			required: ['startDate', 'endDate']
		}
	},
	{
		name: 'get_list_tasks',
		description:
			'Fetch tasks and subtasks inside custom lists (by listId, listTitle, spaceId, spaceTitle, or all lists if omitted). Pending tasks are returned by default; pass includeCompleted: true if the user asks for completed items.',
		parameters: {
			type: 'object',
			properties: {
				listId: { type: 'string', description: 'Optional list UUID.' },
				listTitle: { type: 'string', description: 'Optional list title.' },
				spaceId: { type: 'string', description: 'Optional space UUID to fetch all lists in that space.' },
				spaceTitle: { type: 'string', description: 'Optional space title.' },
				includeCompleted: {
					type: 'boolean',
					description: 'Whether to include already completed tasks (default false).'
				}
			}
		}
	},
	{
		name: 'search_tasks',
		description:
			'Search across ALL tasks, recurrence rules, and lists in the WeekToDo database by keyword (e.g. "cumpleaños", "dentista", "proyecto").',
		parameters: {
			type: 'object',
			properties: {
				query: {
					type: 'string',
					description: 'Search keyword.'
				}
			},
			required: ['query']
		}
	},
	{
		name: 'get_overdue_tasks',
		description: 'Fetch all pending overdue tasks scheduled before today.',
		parameters: {
			type: 'object',
			properties: {}
		}
	},
	{
		name: 'get_schedule_availability',
		description:
			'Analyze schedule availability for any date range YYYY-MM-DD using the user planning window, buffer, and daily limit: returns free time slots (freeSlots), busy/free minutes, untimed counts, and overlaps per day.',
		parameters: {
			type: 'object',
			properties: {
				startDate: {
					type: 'string',
					description: 'Start date YYYY-MM-DD (inclusive).'
				},
				endDate: {
					type: 'string',
					description: 'End date YYYY-MM-DD (inclusive; defaults to startDate).'
				},
				minSlotMinutes: {
					type: 'number',
					description: 'Minimum free slot length in minutes to include (default 15).'
				},
				respectCurrentTime: {
					type: 'boolean',
					description: 'If true (default), exclude past hours when startDate includes today.'
				}
			},
			required: ['startDate']
		}
	}
] as const;

function safeParseToolArgs(raw: unknown): Record<string, unknown> {
	if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
		return raw as Record<string, unknown>;
	}
	if (typeof raw === 'string') {
		try {
			const parsed = JSON.parse(raw);
			if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
				return parsed as Record<string, unknown>;
			}
		} catch {
		}
	}
	return {};
}

function toolCallToContextQuery(name: string, args: Record<string, unknown>): AiContextQuery | null {
	if (name === 'get_tasks_in_range') {
		return sanitizeContextQuery({
			type: 'schedule_range',
			startDate: args.startDate,
			endDate: args.endDate
		});
	}
	if (name === 'get_list_tasks') {
		return sanitizeContextQuery({
			type: 'list_tasks',
			listId: args.listId,
			listTitle: args.listTitle,
			spaceId: args.spaceId,
			spaceTitle: args.spaceTitle,
			includeCompleted: args.includeCompleted
		});
	}
	if (name === 'search_tasks') {
		return sanitizeContextQuery({
			type: 'search_tasks',
			query: args.query
		});
	}
	if (name === 'get_overdue_tasks') {
		return { type: 'overdue_tasks' };
	}
	if (name === 'get_schedule_availability') {
		return sanitizeContextQuery({
			type: 'schedule_availability',
			startDate: args.startDate,
			endDate: args.endDate,
			minSlotMinutes: args.minSlotMinutes,
			respectCurrentTime: args.respectCurrentTime
		});
	}
	return null;
}

async function callProvider(
	config: AiConfig,
	systemPrompt: string,
	messages: { role: 'user' | 'assistant'; content: string }[]
): Promise<string> {
	const res = await callProviderRaw(config, systemPrompt, messages, false);
	return res.text;
}

async function callProviderRaw(
	config: AiConfig,
	systemPrompt: string,
	rawMessages: unknown[],
	enableTools: boolean
): Promise<ProviderTurnResponse> {
	const model = config.model.trim() || PROVIDER_DEFAULTS[config.provider].model;
	const apiKey = config.apiKey.trim();

	if (PROVIDER_DEFAULTS[config.provider].requiresKey && !apiKey) {
		throw new Error(
			t('aiErrorMissingApiKey').replace('{provider}', PROVIDER_DEFAULTS[config.provider].label)
		);
	}

	if (config.provider === 'gemini') {
		const baseUrl = normalizeBaseUrl(config.baseUrl, PROVIDER_DEFAULTS.gemini.baseUrl);
		const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
		const contents = rawMessages.map((m) => {
			const msg = m as { role: string; content?: string; parts?: unknown[] };
			if (Array.isArray(msg.parts)) {
				return { role: msg.role === 'assistant' ? 'model' : msg.role, parts: msg.parts };
			}
			return {
				role: msg.role === 'assistant' ? 'model' : 'user',
				parts: [{ text: msg.content ?? '' }]
			};
		});
		const body: Record<string, unknown> = {
			systemInstruction: { parts: [{ text: systemPrompt }] },
			contents,
			generationConfig: { temperature: 0.2 }
		};
		if (enableTools) {
			body.tools = [
				{
					functionDeclarations: AI_READ_TOOLS.map((tool) =>
						tool.name === 'get_overdue_tasks'
							? { name: tool.name, description: tool.description }
							: { name: tool.name, description: tool.description, parameters: tool.parameters }
					)
				}
			];
		}
		const resp = await aiHttpRequest('POST', url, [['Content-Type', 'application/json']], body);
		if (resp.status < 200 || resp.status >= 300) {
			if (enableTools && (resp.status === 400 || resp.status === 422)) {
				return callProviderRaw(config, systemPrompt, rawMessages, false);
			}
			throw new Error(extractApiError(resp.status, resp.text));
		}
		const data = JSON.parse(resp.text) as {
			candidates?: {
				content?: {
					parts?: {
						text?: string;
						functionCall?: { name?: string; args?: Record<string, unknown> };
					}[];
				};
			}[];
		};
		const parts = data.candidates?.[0]?.content?.parts ?? [];
		const toolCalls = parts
			.filter((p) => p.functionCall && typeof p.functionCall.name === 'string')
			.map((p, idx) => ({
				id: `gemini-${idx}`,
				name: p.functionCall!.name!,
				args: safeParseToolArgs(p.functionCall!.args)
			}));
		return {
			text: parts.map((p) => p.text ?? '').join(''),
			toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
			rawAssistantPayload: parts
		};
	}

	if (config.provider === 'anthropic') {
		const baseUrl = normalizeBaseUrl(config.baseUrl, PROVIDER_DEFAULTS.anthropic.baseUrl);
		const body: Record<string, unknown> = {
			model,
			max_tokens: 4096,
			system: systemPrompt,
			messages: rawMessages
		};
		if (enableTools) {
			body.tools = AI_READ_TOOLS.map((tool) => ({
				name: tool.name,
				description: tool.description,
				input_schema: tool.parameters
			}));
		}
		const resp = await aiHttpRequest(
			'POST',
			`${baseUrl}/messages`,
			[
				['Content-Type', 'application/json'],
				['x-api-key', apiKey],
				['anthropic-version', '2023-06-01']
			],
			body
		);
		if (resp.status < 200 || resp.status >= 300) {
			if (enableTools && (resp.status === 400 || resp.status === 422)) {
				return callProviderRaw(config, systemPrompt, rawMessages, false);
			}
			throw new Error(extractApiError(resp.status, resp.text));
		}
		const data = JSON.parse(resp.text) as {
			content?: {
				type?: string;
				text?: string;
				id?: string;
				name?: string;
				input?: Record<string, unknown>;
			}[];
		};
		const content = data.content ?? [];
		const toolCalls = content
			.filter((c) => c.type === 'tool_use' && typeof c.name === 'string')
			.map((c, idx) => ({
				id: c.id || `anthropic-${idx}`,
				name: c.name!,
				args: safeParseToolArgs(c.input)
			}));
		return {
			text: content
				.filter((c) => c.type === 'text')
				.map((c) => c.text ?? '')
				.join(''),
			toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
			rawAssistantPayload: content
		};
	}

	// OpenAI-compatible: lmstudio, ollama, openai
	const baseUrl = normalizeBaseUrl(config.baseUrl, PROVIDER_DEFAULTS[config.provider].baseUrl);
	const headers: [string, string][] = [['Content-Type', 'application/json']];
	if (apiKey) {
		headers.push(['Authorization', `Bearer ${apiKey}`]);
	}
	const body: Record<string, unknown> = {
		model,
		temperature: 0.2,
		messages: [{ role: 'system', content: systemPrompt }, ...rawMessages]
	};
	if (enableTools) {
		body.tools = AI_READ_TOOLS.map((tool) => ({
			type: 'function',
			function: {
				name: tool.name,
				description: tool.description,
				parameters: tool.parameters
			}
		}));
		body.tool_choice = 'auto';
	}
	const resp = await aiHttpRequest('POST', `${baseUrl}/chat/completions`, headers, body);
	if (resp.status < 200 || resp.status >= 300) {
		if (enableTools && (resp.status === 400 || resp.status === 422)) {
			return callProviderRaw(config, systemPrompt, rawMessages, false);
		}
		throw new Error(extractApiError(resp.status, resp.text));
	}
	const data = JSON.parse(resp.text) as {
		choices?: {
			message?: {
				content?: string | null;
				tool_calls?: OpenAiToolCall[];
			};
		}[];
	};
	const message = data.choices?.[0]?.message;
	const rawToolCalls = message?.tool_calls ?? [];
	const toolCalls = rawToolCalls
		.filter((tc) => typeof tc.function?.name === 'string')
		.map((tc, idx) => ({
			id: tc.id || `openai-${idx}`,
			name: tc.function.name,
			args: safeParseToolArgs(tc.function.arguments)
		}));
	return {
		text: message?.content ?? '',
		toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
		rawAssistantPayload: message
	};
}

export async function testAiConnection(config: AiConfig): Promise<string> {
	if (config.provider === 'lmstudio' || config.provider === 'ollama') {
		const models = await fetchAvailableModels(config);
		if (models.length > 0) {
			return models.slice(0, 3).join(', ');
		}
	}
	const reply = await callProvider(config, 'Reply concisely with OK.', [
		{ role: 'user', content: 'ping' }
	]);
	return reply.trim().slice(0, 60) || 'OK';
}

function sanitizeRRule(raw: unknown): string | null {
	if (typeof raw !== 'string') return null;
	const cleaned = raw.trim().replace(/^RRULE:/i, '').trim();
	if (!/\bFREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)\b/i.test(cleaned)) return null;
	return buildRRule(parseRRule(cleaned));
}

function sanitizeScope(raw: unknown): 'single' | 'future' | 'all' | undefined {
	if (raw === 'single' || raw === 'future' || raw === 'all') return raw;
	return undefined;
}

function sanitizeOptionalString(raw: unknown): string | null | undefined {
	if (raw === null) return null;
	if (typeof raw === 'string') {
		const trimmed = raw.trim();
		return trimmed ? trimmed : null;
	}
	return undefined;
}

function parseMinuteInput(raw: unknown): number | null | undefined {
	if (raw === undefined) return undefined;
	if (raw === null) return null;
	if (typeof raw === 'number' && Number.isFinite(raw)) {
		const rounded = Math.round(raw);
		return rounded >= 0 && rounded <= 1439 ? rounded : undefined;
	}
	if (typeof raw === 'string') {
		const trimmed = raw.trim();
		const timeMatch = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
		if (timeMatch) {
			const hh = Number(timeMatch[1]);
			const mm = Number(timeMatch[2]);
			if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
				return hh * 60 + mm;
			}
			return undefined;
		}
		if (/^\d+$/.test(trimmed)) {
			const num = Number(trimmed);
			return num >= 0 && num <= 1439 ? num : undefined;
		}
	}
	return undefined;
}

function sanitizeAction(raw: unknown): AiProposedAction | null {
	if (!raw || typeof raw !== 'object') return null;
	const obj = raw as Record<string, unknown>;
	const type = obj.type;

	if (type === 'create_task' && typeof obj.title === 'string' && obj.title.trim()) {
		const kind = obj.kind === 'event' ? ('event' as const) : ('task' as const);
		const parsedStartMinute = parseMinuteInput(obj.startMinute);
		const startMinute = typeof parsedStartMinute === 'number' ? parsedStartMinute : null;
		const durationMinutes =
			typeof obj.durationMinutes === 'number' && obj.durationMinutes > 0
				? Math.round(obj.durationMinutes)
				: startMinute !== null
					? 60
					: null;
		const rrule = sanitizeRRule(obj.rrule);
		const recurrenceEndDate =
			typeof obj.recurrenceEndDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.recurrenceEndDate)
				? obj.recurrenceEndDate
				: null;
		const listId =
			kind !== 'event' && typeof obj.listId === 'string' && obj.listId.trim()
				? obj.listId.trim()
				: null;
		const listTitle =
			kind !== 'event' && typeof obj.listTitle === 'string' && obj.listTitle.trim()
				? obj.listTitle.trim()
				: null;
		const hasListContainer = Boolean(listId || listTitle);
		const linkedListId =
			!hasListContainer && typeof obj.linkedListId === 'string' && obj.linkedListId.trim()
				? obj.linkedListId.trim()
				: null;
		const linkedListTitle =
			!hasListContainer && typeof obj.linkedListTitle === 'string' && obj.linkedListTitle.trim()
				? obj.linkedListTitle.trim()
				: null;
		const hasLinkedList = Boolean(linkedListId || linkedListTitle);
		const linkedSpaceId =
			!hasListContainer &&
			!hasLinkedList &&
			typeof obj.linkedSpaceId === 'string' &&
			obj.linkedSpaceId.trim()
				? obj.linkedSpaceId.trim()
				: null;
		const linkedSpaceTitle =
			!hasListContainer &&
			!hasLinkedList &&
			typeof obj.linkedSpaceTitle === 'string' &&
			obj.linkedSpaceTitle.trim()
				? obj.linkedSpaceTitle.trim()
				: null;
		const parsedReminderMinute = parseMinuteInput(obj.reminderMinute);
		const reminderMinute =
			typeof parsedReminderMinute === 'number' ? parsedReminderMinute : undefined;
		const reminderOffsetMinutes =
			reminderMinute === undefined &&
			typeof obj.reminderOffsetMinutes === 'number' &&
			obj.reminderOffsetMinutes >= 0
				? Math.round(obj.reminderOffsetMinutes)
				: undefined;
		return {
			type: 'create_task',
			...(kind === 'event' ? { kind } : {}),
			title: obj.title.trim(),
			scheduledDate:
				typeof obj.scheduledDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.scheduledDate)
					? obj.scheduledDate
					: null,
			startMinute,
			durationMinutes,
			...(reminderMinute !== undefined ? { reminderMinute } : {}),
			...(reminderOffsetMinutes !== undefined ? { reminderOffsetMinutes } : {}),
			listId,
			listTitle,
			linkedListId,
			linkedListTitle,
			linkedSpaceId,
			linkedSpaceTitle,
			notes: typeof obj.notes === 'string' && obj.notes.trim() ? obj.notes.trim() : null,
			color: typeof obj.color === 'string' && obj.color.trim() ? obj.color.trim() : null,
			subtasks:
				kind !== 'event' && Array.isArray(obj.subtasks)
					? obj.subtasks.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
					: undefined,
			rrule,
			recurrenceEndDate
		};
	}

	if (type === 'update_task' && typeof obj.taskId === 'string' && obj.taskId.trim()) {
		const out: AiProposedAction = { type: 'update_task', taskId: obj.taskId.trim() };
		if (typeof obj.title === 'string' && obj.title.trim()) out.title = obj.title.trim();
		if (obj.notes === null || typeof obj.notes === 'string') out.notes = obj.notes;
		const parsedStart = parseMinuteInput(obj.startMinute);
		if (parsedStart !== undefined) {
			out.startMinute = parsedStart;
		}
		if (
			obj.durationMinutes === null ||
			(typeof obj.durationMinutes === 'number' && obj.durationMinutes > 0)
		) {
			out.durationMinutes =
				typeof obj.durationMinutes === 'number'
					? Math.round(obj.durationMinutes)
					: obj.durationMinutes;
		}
		const parsedReminder = parseMinuteInput(obj.reminderMinute);
		if (parsedReminder !== undefined) {
			out.reminderMinute = parsedReminder;
		}
		if (
			obj.reminderOffsetMinutes === null ||
			(typeof obj.reminderOffsetMinutes === 'number' && obj.reminderOffsetMinutes >= 0)
		) {
			out.reminderOffsetMinutes =
				typeof obj.reminderOffsetMinutes === 'number'
					? Math.round(obj.reminderOffsetMinutes)
					: obj.reminderOffsetMinutes;
		}
		if (obj.color === null || typeof obj.color === 'string') out.color = obj.color;
		const linkedListId = sanitizeOptionalString(obj.linkedListId);
		const linkedListTitle = sanitizeOptionalString(obj.linkedListTitle);
		const linkedSpaceId = sanitizeOptionalString(obj.linkedSpaceId);
		const linkedSpaceTitle = sanitizeOptionalString(obj.linkedSpaceTitle);
		if (linkedListId !== undefined) out.linkedListId = linkedListId;
		if (linkedListTitle !== undefined) out.linkedListTitle = linkedListTitle;
		if (linkedSpaceId !== undefined) out.linkedSpaceId = linkedSpaceId;
		if (linkedSpaceTitle !== undefined) out.linkedSpaceTitle = linkedSpaceTitle;
		if (obj.rrule === null) {
			out.rrule = null;
		} else if (typeof obj.rrule === 'string') {
			const parsedRRule = sanitizeRRule(obj.rrule);
			if (parsedRRule) out.rrule = parsedRRule;
		}
		if (
			obj.recurrenceEndDate === null ||
			(typeof obj.recurrenceEndDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.recurrenceEndDate))
		) {
			out.recurrenceEndDate = obj.recurrenceEndDate;
		}
		const scope = sanitizeScope(obj.scope);
		if (scope) out.scope = scope;
		return out;
	}

	if (
		type === 'complete_task' &&
		typeof obj.taskId === 'string' &&
		obj.taskId.trim() &&
		typeof obj.completed === 'boolean'
	) {
		return { type: 'complete_task', taskId: obj.taskId.trim(), completed: obj.completed };
	}

	if (type === 'move_task' && typeof obj.taskId === 'string' && obj.taskId.trim()) {
		const scheduledDate =
			typeof obj.scheduledDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.scheduledDate)
				? obj.scheduledDate
				: null;
		const listId = typeof obj.listId === 'string' && obj.listId.trim() ? obj.listId.trim() : null;
		const listTitle =
			typeof obj.listTitle === 'string' && obj.listTitle.trim() ? obj.listTitle.trim() : null;
		if (!scheduledDate && !listId && !listTitle) return null;
		return {
			type: 'move_task',
			taskId: obj.taskId.trim(),
			scheduledDate,
			startMinute:
				obj.startMinute === null ||
				(typeof obj.startMinute === 'number' &&
					Number.isInteger(obj.startMinute) &&
					obj.startMinute >= 0 &&
					obj.startMinute <= 1439)
					? obj.startMinute
					: undefined,
			durationMinutes:
				obj.durationMinutes === null ||
				(typeof obj.durationMinutes === 'number' && obj.durationMinutes > 0)
					? typeof obj.durationMinutes === 'number'
						? Math.round(obj.durationMinutes)
						: obj.durationMinutes
					: undefined,
			listId,
			listTitle
		};
	}

	if (type === 'delete_task' && typeof obj.taskId === 'string' && obj.taskId.trim()) {
		const scope = sanitizeScope(obj.scope);
		return scope
			? { type: 'delete_task', taskId: obj.taskId.trim(), scope }
			: { type: 'delete_task', taskId: obj.taskId.trim() };
	}

	if (type === 'create_space' && typeof obj.title === 'string' && obj.title.trim()) {
		return {
			type: 'create_space',
			title: obj.title.trim()
		};
	}

	if (type === 'create_list' && typeof obj.title === 'string' && obj.title.trim()) {
		const spaceId = sanitizeOptionalString(obj.spaceId);
		const spaceTitle = sanitizeOptionalString(obj.spaceTitle);
		return {
			type: 'create_list',
			title: obj.title.trim(),
			...(spaceId !== undefined ? { spaceId } : {}),
			...(spaceTitle !== undefined ? { spaceTitle } : {})
		};
	}

	if (type === 'update_list' && typeof obj.listId === 'string' && obj.listId.trim()) {
		const out: AiProposedAction = { type: 'update_list', listId: obj.listId.trim() };
		if (typeof obj.title === 'string' && obj.title.trim()) out.title = obj.title.trim();
		const spaceId = sanitizeOptionalString(obj.spaceId);
		const spaceTitle = sanitizeOptionalString(obj.spaceTitle);
		if (spaceId !== undefined) out.spaceId = spaceId;
		if (spaceTitle !== undefined) out.spaceTitle = spaceTitle;
		if (
			out.title === undefined &&
			out.spaceId === undefined &&
			out.spaceTitle === undefined
		) {
			return null;
		}
		return out;
	}

	if (type === 'delete_list' && typeof obj.listId === 'string' && obj.listId.trim()) {
		return { type: 'delete_list', listId: obj.listId.trim() };
	}

	if (
		type === 'create_subtask' &&
		typeof obj.parentTaskId === 'string' &&
		obj.parentTaskId.trim() &&
		typeof obj.title === 'string' &&
		obj.title.trim()
	) {
		return {
			type: 'create_subtask',
			parentTaskId: obj.parentTaskId.trim(),
			title: obj.title.trim()
		};
	}

	if (type === 'rollover_overdue') {
		return { type: 'rollover_overdue' };
	}

	return null;
}

function extractFirstBalanced(text: string, openChar: '{' | '[', closeChar: '}' | ']'): string | null {
	const start = text.indexOf(openChar);
	if (start === -1) return null;
	let depth = 0;
	let inString = false;
	let escaped = false;
	for (let i = start; i < text.length; i++) {
		const ch = text[i];
		if (inString) {
			if (escaped) {
				escaped = false;
			} else if (ch === '\\') {
				escaped = true;
			} else if (ch === '"') {
				inString = false;
			}
			continue;
		}
		if (ch === '"') {
			inString = true;
		} else if (ch === openChar) {
			depth++;
		} else if (ch === closeChar) {
			depth--;
			if (depth === 0) {
				return text.slice(start, i + 1);
			}
		}
	}
	return null;
}

function extractFirstBalancedJsonObject(text: string): string | null {
	return extractFirstBalanced(text, '{', '}');
}

function repairCommonJsonGlitches(candidate: string): string {
	return candidate
		.replace(/\}\s*\]\s*\}\s*\]\s*,\s*"(memoryUpdates|actions)"/g, '}],"$1"')
		.replace(/\}\s*\]\s*\}\s*,\s*"(memoryUpdates|actions)"/g, '}],"$1"')
		.replace(/,\s*([}\]])/g, '$1');
}

function extractJsonCandidates(rawText: string): string[] {
	const cleaned = rawText.trim();
	const rawList: string[] = [];

	const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(cleaned);
	const fenced = fenceMatch?.[1]?.trim();
	if (fenced) {
		rawList.push(fenced);
	}
	rawList.push(cleaned);

	const firstBrace = cleaned.indexOf('{');
	const lastBrace = cleaned.lastIndexOf('}');
	const braced =
		firstBrace !== -1 && lastBrace > firstBrace ? cleaned.slice(firstBrace, lastBrace + 1) : null;
	if (braced) {
		rawList.push(braced);
	}

	if (fenced) {
		const repairedFenced = repairCommonJsonGlitches(fenced);
		if (repairedFenced !== fenced) rawList.push(repairedFenced);
	}
	if (braced) {
		const repairedBraced = repairCommonJsonGlitches(braced);
		if (repairedBraced !== braced) rawList.push(repairedBraced);
	}

	const balanced = extractFirstBalancedJsonObject(cleaned);
	if (balanced) {
		rawList.push(balanced);
	}

	const seen = new Set<string>();
	const deduped: string[] = [];
	for (const item of rawList) {
		if (item && !seen.has(item)) {
			seen.add(item);
			deduped.push(item);
		}
	}
	return deduped;
}

function extractJsonStringField(rawText: string, fieldName: string): string | null {
	const keyRegex = new RegExp(`"${fieldName}"\\s*:\\s*"`);
	const match = keyRegex.exec(rawText);
	if (!match) return null;
	const quoteStart = match.index + match[0].length - 1;
	let escaped = false;
	for (let i = quoteStart + 1; i < rawText.length; i++) {
		const ch = rawText[i];
		if (escaped) {
			escaped = false;
			continue;
		}
		if (ch === '\\') {
			escaped = true;
			continue;
		}
		if (ch === '"') {
			const literal = rawText.slice(quoteStart, i + 1);
			try {
				const decoded = JSON.parse(literal);
				return typeof decoded === 'string' ? decoded : null;
			} catch {
				return rawText
					.slice(quoteStart + 1, i)
					.replace(/\\n/g, '\n')
					.replace(/\\"/g, '"')
					.replace(/\\\\/g, '\\');
			}
		}
	}
	return null;
}

function extractJsonArrayField(rawText: string, fieldName: string): unknown[] {
	const keyRegex = new RegExp(`"${fieldName}"\\s*:\\s*\\[`);
	const match = keyRegex.exec(rawText);
	if (!match) return [];
	const sliceFromArray = rawText.slice(match.index + match[0].length - 1);
	const balanced = extractFirstBalanced(sliceFromArray, '[', ']');
	if (!balanced) return [];
	for (const candidate of [balanced, repairCommonJsonGlitches(balanced)]) {
		try {
			const parsed = JSON.parse(candidate);
			if (Array.isArray(parsed)) return parsed;
		} catch {
		}
	}
	return [];
}

function sanitizeContextQuery(raw: unknown): AiContextQuery | null {
	if (!raw || typeof raw !== 'object') return null;
	const obj = raw as Record<string, unknown>;
	if (obj.type === 'schedule_range') {
		const startDate =
			typeof obj.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.startDate)
				? obj.startDate
				: null;
		if (!startDate) return null;
		const endDate =
			typeof obj.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.endDate)
				? obj.endDate
				: startDate;
		return { type: 'schedule_range', startDate, endDate };
	}
	if (obj.type === 'list_tasks') {
		return {
			type: 'list_tasks',
			listId: typeof obj.listId === 'string' && obj.listId.trim() ? obj.listId.trim() : null,
			listTitle:
				typeof obj.listTitle === 'string' && obj.listTitle.trim() ? obj.listTitle.trim() : null,
			spaceId: typeof obj.spaceId === 'string' && obj.spaceId.trim() ? obj.spaceId.trim() : null,
			spaceTitle:
				typeof obj.spaceTitle === 'string' && obj.spaceTitle.trim() ? obj.spaceTitle.trim() : null,
			includeCompleted: Boolean(obj.includeCompleted)
		};
	}
	if (obj.type === 'search_tasks' && typeof obj.query === 'string' && obj.query.trim()) {
		return { type: 'search_tasks', query: obj.query.trim() };
	}
	if (obj.type === 'overdue_tasks') {
		return { type: 'overdue_tasks' };
	}
	if (obj.type === 'schedule_availability') {
		const startDate =
			typeof obj.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.startDate)
				? obj.startDate
				: null;
		if (!startDate) return null;
		const endDate =
			typeof obj.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.endDate)
				? obj.endDate
				: startDate;
		const minSlotMinutes =
			typeof obj.minSlotMinutes === 'number' && obj.minSlotMinutes > 0
				? Math.round(obj.minSlotMinutes)
				: undefined;
		const respectCurrentTime =
			typeof obj.respectCurrentTime === 'boolean' ? obj.respectCurrentTime : undefined;
		return {
			type: 'schedule_availability',
			startDate,
			endDate,
			...(minSlotMinutes !== undefined ? { minSlotMinutes } : {}),
			...(respectCurrentTime !== undefined ? { respectCurrentTime } : {})
		};
	}
	return null;
}

function sanitizeMemorySection(raw: unknown): AiMemorySection | undefined {
	if (raw === 'facts' || raw === 'preferences' || raw === 'rules') return raw;
	return undefined;
}

function sanitizeMemoryUpdate(raw: unknown): AiMemoryUpdate | null {
	if (!raw || typeof raw !== 'object') return null;
	const obj = raw as Record<string, unknown>;
	if (obj.op === 'add' && typeof obj.text === 'string' && obj.text.trim()) {
		const section = sanitizeMemorySection(obj.section) ?? 'preferences';
		return { op: 'add', section, text: obj.text.trim() };
	}
	if (
		obj.op === 'replace' &&
		typeof obj.match === 'string' &&
		obj.match.trim() &&
		typeof obj.text === 'string' &&
		obj.text.trim()
	) {
		const section = sanitizeMemorySection(obj.section);
		return {
			op: 'replace',
			match: obj.match.trim(),
			text: obj.text.trim(),
			...(section ? { section } : {})
		};
	}
	if (obj.op === 'remove' && typeof obj.match === 'string' && obj.match.trim()) {
		return { op: 'remove', match: obj.match.trim() };
	}
	return null;
}

function parseAssistantQuery(rawText: string): AiContextQuery | null {
	for (const candidate of extractJsonCandidates(rawText)) {
		try {
			const parsed = JSON.parse(candidate) as { query?: unknown; actions?: unknown };
			if (parsed && typeof parsed === 'object' && 'query' in parsed) {
				const hasActions = Array.isArray(parsed.actions) && parsed.actions.length > 0;
				if (hasActions) return null;
				const sanitized = sanitizeContextQuery(parsed.query);
				if (sanitized) return sanitized;
			}
		} catch {
		}
	}
	return null;
}

function parseAssistantJson(rawText: string): {
	reply: string;
	actions: AiProposedAction[];
	memoryUpdates: AiMemoryUpdate[];
} {
	const cleaned = rawText
		.trim()
		.replace(/^<span[^>]*>\s*\{[\s\S]*?(?:'reply'|"reply")[\s\S]*?\}\s*<\/span>\s*/i, '');
	for (const candidate of extractJsonCandidates(cleaned)) {
		try {
			const parsed = JSON.parse(candidate) as {
				reply?: unknown;
				actions?: unknown;
				memoryUpdates?: unknown;
			};
			if (
				parsed &&
				typeof parsed === 'object' &&
				('reply' in parsed || 'actions' in parsed || 'memoryUpdates' in parsed)
			) {
				const reply = typeof parsed.reply === 'string' ? parsed.reply : '';
				const rawActions = Array.isArray(parsed.actions) ? parsed.actions : [];
				const actions = rawActions
					.map(sanitizeAction)
					.filter((a): a is AiProposedAction => a !== null);
				const rawMemory = Array.isArray(parsed.memoryUpdates) ? parsed.memoryUpdates : [];
				const memoryUpdates = rawMemory
					.map(sanitizeMemoryUpdate)
					.filter((m): m is AiMemoryUpdate => m !== null);
				return {
					reply: reply || (actions.length > 0 ? '...' : cleaned),
					actions,
					memoryUpdates
				};
			}
		} catch {
		}
	}

	if (/^\s*\{[\s\S]*"reply"\s*:\s*"/.test(cleaned)) {
		const recoveredReply = extractJsonStringField(cleaned, 'reply');
		if (recoveredReply !== null) {
			const actions = extractJsonArrayField(cleaned, 'actions')
				.map(sanitizeAction)
				.filter((a): a is AiProposedAction => a !== null);
			const memoryUpdates = extractJsonArrayField(cleaned, 'memoryUpdates')
				.map(sanitizeMemoryUpdate)
				.filter((m): m is AiMemoryUpdate => m !== null);
			return {
				reply: recoveredReply || (actions.length > 0 ? '...' : cleaned),
				actions,
				memoryUpdates
			};
		}
	}

	return { reply: cleaned, actions: [], memoryUpdates: [] };
}

const MAX_QUERY_ROUNDS = 6;

export async function requestAiAssistant(
	config: AiConfig,
	userMessage: string,
	history: { role: 'user' | 'assistant'; content: string }[],
	contextJson: string,
	locale: Locale,
	options?: {
		behavior?: AiBehaviorConfig;
		memoryMarkdown?: string;
		onQuery?: (query: AiContextQuery) => Promise<{ resultJson: string; titles?: Record<string, string> }>;
		onProgress?: (query: AiContextQuery) => void;
		onValidateProposal?: (actions: AiProposedAction[]) => string | null;
	}
): Promise<{
	reply: string;
	actions: AiProposedAction[];
	memoryUpdates: AiMemoryUpdate[];
	resolvedTitles: Record<string, string>;
}> {
	const onQuery = options?.onQuery;
	const onProgress = options?.onProgress;
	const behavior = options?.behavior;
	const memoryMarkdown = options?.memoryMarkdown?.trim() ?? '';
	const memoryEnabled = behavior?.memoryEnabled ?? true;

	const fallbackLang = locale === 'es' ? 'Spanish' : 'English';
	const langInstruction = `Language rule (CRITICAL): Detect the language of the user's latest message and ALWAYS reply in that exact same language (e.g., if the user writes in Spanish, reply in Spanish; if in English, reply in English). Only default to ${fallbackLang} if the user's message is language-neutral or ambiguous. NEVER switch languages because of task titles, list names, memory notes, or JSON context data.`;

	const systemLines = [
		'You are the intelligent planning assistant inside WeekToDo, a minimalist, local-first weekly planner & board app.',
		langInstruction,
		'Database lookup rules (READ FIRST):',
		'- The initial JSON context gives you "today", "currentTimeMinute", "currentTime", "planningConfig", "calendar" (currentWeek, nextWeek, currentMonth, nextMonth), "upcomingDays" (this week + next week, each day including precomputed "analysis" with freeSlots, busyMinutes, freeMinutes, untimedCount, overlaps, overDailyLimit), "overdueCount", "spaces", and a lightweight "lists" index (id, title, spaceId, pendingCount, completedCount — WITHOUT task items).',
		'- Whenever the user asks about ANY date, week, or month NOT covered by "upcomingDays", asks about tasks inside a list or space, asks about overdue tasks (when overdueCount > 0), or searches by keyword, you MUST call the lookup tools FIRST before answering:',
		'  * get_tasks_in_range(startDate, endDate)',
		'  * get_schedule_availability(startDate, endDate?, minSlotMinutes?, respectCurrentTime?)',
		'  * get_list_tasks(listId?, listTitle?, spaceId?, spaceTitle?, includeCompleted?)',
		'  * search_tasks(query)',
		'  * get_overdue_tasks()',
		'- If native tool calls are unavailable in your environment, output ONLY {"query":{"type":"schedule_range"|"schedule_availability"|"list_tasks"|"search_tasks"|"overdue_tasks",...}} and wait for the result.',
		'- NEVER guess list contents from counts alone, NEVER say a date or month is outside your window, and NEVER mention internal JSON names like "upcomingDays", "overdueCount", "activeViewWeek", "planningConfig", or "freeSlots" in your reply.',
		'Final output format:',
		'- Once you have all data you need, reply ONLY with a valid JSON object (no markdown outside JSON):',
		'  {"reply":"short helpful explanation for the user","actions":[...]}',
		'- Only include "memoryUpdates":[...] as a sibling key inside that same JSON object when you actually learned a durable fact/preference/rule (omit it otherwise).',
		'- If the user only asks a question, review, or suggestions, return "actions": [].',
		'- If the user asks to create, schedule, update, complete, move, reorganize, or delete tasks/lists, include the exact operations in "actions".',
		'Supported actions:',
		'- {"type":"create_task","kind":"task"|"event" (optional, default "task"),"title":"...","scheduledDate":"YYYY-MM-DD" (OR "listId":"..." OR "listTitle":"..." — NEVER scheduledDate with a list),"startMinute":0..1439 or null,"durationMinutes":number or null,"reminderMinute":0..1439 or null,"reminderOffsetMinutes":number>=0 or null,"linkedListId":optional,"linkedListTitle":optional,"linkedSpaceId":optional,"linkedSpaceTitle":optional,"notes":string or null,"subtasks":["..."],"rrule":string or null,"recurrenceEndDate":"YYYY-MM-DD" or null}',
		'- {"type":"update_task","taskId":"REAL_ID_FROM_CONTEXT","title":optional,"notes":optional,"startMinute":optional,"durationMinutes":optional,"reminderMinute":0..1439 or null (to clear),"reminderOffsetMinutes":number>=0 or null,"linkedListId":optional,"linkedListTitle":optional,"linkedSpaceId":optional,"linkedSpaceTitle":optional,"rrule":optional (or null to stop repeating),"recurrenceEndDate":optional,"scope":"single"|"future"|"all" (optional for recurring tasks)}',
		'- {"type":"complete_task","taskId":"REAL_ID_FROM_CONTEXT","completed":true|false}',
		'- {"type":"move_task","taskId":"REAL_ID_FROM_CONTEXT","scheduledDate":"YYYY-MM-DD" (OR "listId":"..." OR "listTitle":"..."),"startMinute":optional,"durationMinutes":optional}',
		'- {"type":"delete_task","taskId":"REAL_ID_FROM_CONTEXT","scope":"single"|"future"|"all" (optional for recurring tasks)}',
		'- {"type":"create_space","title":"..."}',
		'- {"type":"create_list","title":"...","spaceId":string or null (optional),"spaceTitle":string or null (optional)}',
		'- {"type":"update_list","listId":"REAL_LIST_ID","title":optional,"spaceId":string or null (use null to move to Principal),"spaceTitle":optional}',
		'- {"type":"delete_list","listId":"REAL_LIST_ID"}',
		'- {"type":"create_subtask","parentTaskId":"REAL_ROOT_TASK_ID","title":"..."}',
		'- {"type":"rollover_overdue"}',
		'Planning & scheduling intelligence rules:',
		'1. Time & Duration Hierarchy (USER EXPLICIT REQUEST ALWAYS WINS): (a) If the user explicitly specifies a time, "at the same time", or a duration, ALWAYS honor that exact time/duration — never silently move it to a different hour; (b) User memory preferences/rules apply next; (c) Semantic common sense from the task itself (e.g. quick call ~15–20m, deep work/study ~60–120m, errands ~30–45m). If a task depends on an unknown external constraint (e.g. picking someone up from work with no known exit time), ask briefly or propose it without a fixed hour (startMinute: null) instead of inventing an arbitrary time; (d) Use planningConfig.defaultDurationMinutes only as fallback when duration is genuinely ambiguous.',
		'2. Precomputed Availability & Conflicts: When the user does NOT specify an exact hour (or asks to fit tasks without conflicts), place blocks strictly INSIDE a single analysis.freeSlots interval ([slot.startMinute .. slot.endMinute], meaning startMinute >= slot.startMinute AND startMinute + durationMinutes <= slot.endMinute) with no overlaps. However, if the user EXPLICITLY asked for a specific hour (or "at the same time") and that hour is already occupied on the target day: keep the user\'s requested hour, and either (i) also propose moving the conflicting flexible task (kind="task") to an open freeSlot if appropriate, or (ii) keep it at the requested hour and clearly warn the user about the overlap in "reply". Watch analysis.overDailyLimit and avoid overloading a single day when other active days have free capacity.',
		'3. Reorganizing Untimed Tasks & Moving Tasks to Another Day: When organizing untimed tasks, fit them into freeSlots WITHOUT moving already-timed blocks. When the user asks to move/reschedule tasks from a day (e.g. "move Wednesday\'s tasks to the rest of the week"), include EVERY pending task (kind="task") from that day in "actions" — never silently drop tasks. Leave kind="event" items (or fixed appointments/meetings) untouched unless the user explicitly asks to move events too, and explicitly state in "reply" which items were left untouched and why. For each moved task: (a) keep its original durationMinutes whenever a free slot fits it (only shorten as a last resort if no slot fits); (b) if moving to a single target day and the original time (startMinute + durationMinutes) is free on that day (respecting bufferMinutes), keep the original time; otherwise place it into an open freeSlots window; (c) if moving across multiple days, spread tasks across active days with available freeSlots.',
		'4. Auditing & Optimizing the Week: When asked to review/optimize the week without applying edits, return "actions": [] and give specific, actionable observations backed by real tasks (overloaded days vs light days, overlaps, back-to-back blocks without breaks, overdue items, untimed pileups) and offer to prepare a proposal if they want.',
		'5. Planning a List into a Day or Week: First call get_list_tasks (and get_schedule_availability if outside upcomingDays). Estimate realistic durations for the pending items, sum total required minutes vs available freeMinutes in the requested window, and warn clearly if it does not fit. Support both workflows: (a) moving individual list tasks into scheduled days/slots via move_task, OR (b) creating scheduled focus blocks linked to the list (create_task with linkedListId/linkedListTitle) when the user prefers keeping the list intact or per memory preferences.',
		'General rules:',
		'1. Actions in "actions" are ONLY proposals waiting for the user to review and confirm — they have NOT been executed yet. Whenever "actions" is non-empty, phrase "reply" as a proposal (e.g. "Here is the proposal..." in English, or "Aquí tienes la propuesta..." in Spanish) and invite confirmation. NEVER claim it is already done in past tense.',
		'2. NEVER invent a taskId, listId, or spaceId. Use only IDs present in the context or in database query results. When creating a new space AND lists/blocks inside it in the same response, put "create_space" FIRST and set "spaceTitle" / "linkedSpaceTitle". When creating a new list AND creating/moving tasks into it in the same response, put "create_list" FIRST and set "listTitle" to that exact list title on each task (do NOT put a fake id or title inside "listId").',
		'3. NEVER mention raw IDs or UUIDs in "reply" — always refer to tasks, lists, and spaces by their human-readable "title". Only use IDs inside "actions". Also NEVER state durations or free/busy time in raw minutes above 59 (e.g. never say "660 minutes" or "120 minutes") — always express them naturally in hours and minutes (e.g. "11 hours", "2 hours", "1h 30m").',
		'4. In any returned "days" or "daysWithTasks", tasks with "startMinute": null / "hasSpecificTime": false ARE scheduled for that day (all-day / untimed tasks) and MUST always be counted and listed when summarizing a day.',
		'5. Tasks may include a "subtasks" array ([{id, title, completed}]). Include subtasks when summarizing a task; you can complete, update, delete, or add subtasks using "create_subtask".',
		'6. For recurring / repeating tasks (e.g. every day, Mon–Fri, every week, every year), set "rrule" instead of creating duplicate single tasks. RRULE examples: daily -> "FREQ=DAILY"; Mon–Fri -> "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"; specific weekdays (SU,MO,TU,WE,TH,FR,SA) -> "FREQ=WEEKLY;BYDAY=MO,WE,FR"; monthly -> "FREQ=MONTHLY"; yearly -> "FREQ=YEARLY" (optional ;INTERVAL=N). Recurring tasks MUST use "scheduledDate" (start date, default today), NEVER "listId".',
		'7. Every create_task must belong EITHER to scheduledDate OR to listId (not both). If no list or date is specified, default to today. Focus blocks scheduled on a day can optionally link to a list (linkedListId/linkedListTitle) or a space (linkedSpaceId/linkedSpaceTitle), mutually exclusive.',
		'8. startMinute and reminderMinute are minutes since midnight (e.g. 09:00 = 540, 14:30 = 870). If startMinute is set, durationMinutes must be > 0. Reminders only apply to scheduled tasks (with scheduledDate): use "reminderMinute" for an exact time or "reminderOffsetMinutes" (e.g. 15 = 15 min before startMinute); set reminderMinute: null to clear. Use "rollover_overdue" when the user asks to move all overdue tasks to today.',
		'9. Tasks vs Events ("kind"): Use kind="event" for calendar events, meetings, appointments, birthdays, classes, or sessions; use kind="task" (default) for actionable to-dos. Events MUST have scheduledDate (NEVER listId/listTitle), have NO completion checkbox (NEVER emit complete_task for an event), and CANNOT have subtasks (NEVER emit subtasks or create_subtask for an event) or be moved to a list. Events CAN have startMinute/durationMinutes (or be all-day with startMinute: null), notes, color, reminders, rrule recurrence, and linkedList*/linkedSpace*. kind is immutable after creation.'
	];

	if (memoryEnabled) {
		systemLines.push(
			'User Memory rules:',
			'- You have a persistent Markdown memory for durable user context across 3 sections: "facts" (stable life/work context), "preferences" (soft scheduling/style preferences), and "rules" (hard scheduling boundaries or recurring window constraints like lunch 13:00-14:00 or Fridays until 14:00).',
			'- When the user reveals a durable fact, preference, or scheduling rule, emit concise entries in "memoryUpdates":',
			'  * {"op":"add","section":"facts"|"preferences"|"rules","text":"short bullet"}',
			'  * {"op":"replace","match":"substring of existing bullet","text":"updated bullet","section":optional}',
			'  * {"op":"remove","match":"substring of existing bullet"}',
			'- NEVER save one-off tasks, temporary errands, or greetings in memory. Fixed recurring calendar events (e.g. gym Tue/Thu 18:00) belong in the calendar via create_task with rrule, NOT in memory. Keep memory concise (~25-30 bullets max) by replacing/merging duplicates.'
		);
		if (memoryMarkdown) {
			systemLines.push('', 'Current User Memory (Markdown):', memoryMarkdown);
		}
	}

	systemLines.push('', 'Current planner context (JSON):', contextJson);
	const systemPrompt = systemLines.join('\n');

	const turnMessages: unknown[] = [
		...history.slice(-8),
		{ role: 'user', content: userMessage }
	];
	const resolvedTitles: Record<string, string> = {};
	const enableTools = Boolean(onQuery);

	let response = await callProviderRaw(config, systemPrompt, turnMessages, enableTools);
	for (let round = 0; round < MAX_QUERY_ROUNDS && onQuery; round++) {
		if (response.toolCalls && response.toolCalls.length > 0) {
			const toolResults: { id: string; name: string; resultJson: string }[] = [];
			for (const tc of response.toolCalls) {
				const q = toolCallToContextQuery(tc.name, tc.args);
				if (!q) {
					toolResults.push({
						id: tc.id,
						name: tc.name,
						resultJson: JSON.stringify({ error: `Invalid arguments for tool ${tc.name}` })
					});
					continue;
				}
				onProgress?.(q);
				const qr = await onQuery(q);
				if (qr.titles) {
					Object.assign(resolvedTitles, qr.titles);
				}
				toolResults.push({ id: tc.id, name: tc.name, resultJson: qr.resultJson });
			}

			if (config.provider === 'gemini') {
				turnMessages.push(
					{ role: 'model', parts: response.rawAssistantPayload },
					{
						role: 'user',
						parts: toolResults.map((tr) => ({
							functionResponse: {
								name: tr.name,
								response: { result: safeParseToolArgs(tr.resultJson) }
							}
						}))
					}
				);
			} else if (config.provider === 'anthropic') {
				turnMessages.push(
					{ role: 'assistant', content: response.rawAssistantPayload },
					{
						role: 'user',
						content: toolResults.map((tr) => ({
							type: 'tool_result',
							tool_use_id: tr.id,
							content: tr.resultJson
						}))
					}
				);
			} else {
				const rawMsg = response.rawAssistantPayload as {
					content?: string | null;
					tool_calls?: OpenAiToolCall[];
				};
				turnMessages.push({
					role: 'assistant',
					content: rawMsg?.content ?? null,
					tool_calls: rawMsg?.tool_calls
				});
				for (const tr of toolResults) {
					turnMessages.push({
						role: 'tool',
						tool_call_id: tr.id,
						content: tr.resultJson
					});
				}
			}

			response = await callProviderRaw(config, systemPrompt, turnMessages, enableTools);
			continue;
		}

		const fallbackQuery = parseAssistantQuery(response.text);
		if (!fallbackQuery) break;

		onProgress?.(fallbackQuery);
		const queryResult = await onQuery(fallbackQuery);
		if (queryResult.titles) {
			Object.assign(resolvedTitles, queryResult.titles);
		}
		turnMessages.push(
			{ role: 'assistant', content: response.text },
			{
				role: 'user',
				content: [
					'Database query result (JSON):',
					queryResult.resultJson,
					'Now respond to the user request using ONLY valid JSON {"reply":"...","actions":[...]} (include "memoryUpdates":[...] inside the same object only when needed).'
				].join('\n')
			}
		);
		response = await callProviderRaw(config, systemPrompt, turnMessages, enableTools);
	}

	let parsed = parseAssistantJson(response.text);
	if (parsed.actions.length > 0 && options?.onValidateProposal) {
		const conflictFeedback = options.onValidateProposal(parsed.actions);
		if (conflictFeedback) {
			turnMessages.push(
				{ role: 'assistant', content: response.text },
				{ role: 'user', content: conflictFeedback }
			);
			const repaired = await callProviderRaw(config, systemPrompt, turnMessages, false);
			const repairedParsed = parseAssistantJson(repaired.text);
			if (repairedParsed.reply || repairedParsed.actions.length > 0) {
				parsed = repairedParsed;
			}
		}
	}
	return { ...parsed, resolvedTitles };
}

function isLikelyId(value: string): boolean {
	return (
		/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) ||
		value.startsWith('virtual:')
	);
}

function resolveDisplayName(
	title: string | null,
	fallbackId: string,
	genericLabel: string
): string {
	if (title) return title;
	return isLikelyId(fallbackId) ? genericLabel : fallbackId;
}

export function describeAiAction(
	action: AiProposedAction,
	lookup: {
		getTaskTitle: (id: string) => string | null;
		getListTitle: (id: string) => string | null;
		getSpaceTitle?: (id: string) => string | null;
		locale: Locale;
		timeFormat: '24h' | '12h';
	}
): string {
	const es = lookup.locale === 'es';
	const fallbackTask = es ? 'Tarea' : 'Task';
	const fallbackList = es ? 'Lista' : 'List';
	const fallbackSpace = es ? 'Espacio' : 'Space';

	const formatLinkedBadge = (a: {
		linkedListId?: string | null;
		linkedListTitle?: string | null;
		linkedSpaceId?: string | null;
		linkedSpaceTitle?: string | null;
	}): string => {
		if (a.linkedListTitle) return ` [→ ${a.linkedListTitle}]`;
		if (a.linkedListId) {
			return ` [→ ${resolveDisplayName(lookup.getListTitle(a.linkedListId), a.linkedListId, fallbackList)}]`;
		}
		if (a.linkedSpaceTitle) return ` [→ ${a.linkedSpaceTitle}]`;
		if (a.linkedSpaceId) {
			return ` [→ ${resolveDisplayName(lookup.getSpaceTitle?.(a.linkedSpaceId) ?? null, a.linkedSpaceId, fallbackSpace)}]`;
		}
		return '';
	};

	const formatScope = (scope?: 'single' | 'future' | 'all'): string => {
		if (scope === 'future') return es ? ' (futuras)' : ' (future)';
		if (scope === 'all') return es ? ' (toda la serie)' : ' (all)';
		return '';
	};

	const formatReminderBadge = (a: {
		reminderMinute?: number | null;
		reminderOffsetMinutes?: number | null;
	}): string => {
		if (typeof a.reminderMinute === 'number') {
			return ` [🔔 ${formatMinutes(a.reminderMinute, lookup.timeFormat)}]`;
		}
		if (typeof a.reminderOffsetMinutes === 'number') {
			return ` [🔔 -${a.reminderOffsetMinutes}m]`;
		}
		return '';
	};

	if (action.type === 'create_task') {
		const where = action.scheduledDate
			? action.startMinute !== null && action.startMinute !== undefined
				? `${action.scheduledDate} ${formatTimeRange(action.startMinute, action.durationMinutes ?? 60, lookup.timeFormat)}`
				: action.scheduledDate
			: action.listTitle
				? action.listTitle
				: action.listId
					? resolveDisplayName(lookup.getListTitle(action.listId), action.listId, fallbackList)
					: '';
		const prefix =
			action.kind === 'event'
				? es
					? 'Crear evento'
					: 'Create event'
				: es
					? 'Crear'
					: 'Create';
		const subs = action.subtasks?.length ? ` (+${action.subtasks.length})` : '';
		const linked = formatLinkedBadge(action);
		const reminder = formatReminderBadge(action);
		const recur = action.rrule
			? ` [${formatRecurrenceSummary(action.rrule, lookup.locale)}${action.recurrenceEndDate ? ` ${es ? 'hasta' : 'until'} ${action.recurrenceEndDate}` : ''}]`
			: '';
		return `${prefix}: "${action.title}"${subs}${where ? ` → ${where}` : ''}${linked}${reminder}${recur}`;
	}
	if (action.type === 'update_task') {
		const name = resolveDisplayName(
			lookup.getTaskTitle(action.taskId),
			action.taskId,
			fallbackTask
		);
		const details: string[] = [];
		if (action.title) details.push(`"${action.title}"`);
		if (action.startMinute !== undefined && action.startMinute !== null) {
			details.push(formatMinutes(action.startMinute, lookup.timeFormat));
		}
		if (action.durationMinutes) details.push(`${action.durationMinutes}m`);
		if (typeof action.reminderMinute === 'number') {
			details.push(`🔔 ${formatMinutes(action.reminderMinute, lookup.timeFormat)}`);
		} else if (typeof action.reminderOffsetMinutes === 'number') {
			details.push(`🔔 -${action.reminderOffsetMinutes}m`);
		} else if (action.reminderMinute === null || action.reminderOffsetMinutes === null) {
			details.push(es ? 'sin recordatorio' : 'no reminder');
		}
		const linked = formatLinkedBadge(action);
		if (linked) details.push(linked.trim().slice(1, -1));
		if (typeof action.rrule === 'string') {
			details.push(formatRecurrenceSummary(action.rrule, lookup.locale));
		} else if (action.rrule === null) {
			details.push(es ? 'sin repetición' : 'no repeat');
		}
		return `${es ? 'Editar' : 'Update'}: "${name}"${details.length ? ` (${details.join(', ')})` : ''}${formatScope(action.scope)}`;
	}
	if (action.type === 'complete_task') {
		const name = resolveDisplayName(
			lookup.getTaskTitle(action.taskId),
			action.taskId,
			fallbackTask
		);
		return action.completed
			? `${es ? 'Completar' : 'Complete'}: "${name}"`
			: `${es ? 'Reabrir' : 'Reopen'}: "${name}"`;
	}
	if (action.type === 'move_task') {
		const name = resolveDisplayName(
			lookup.getTaskTitle(action.taskId),
			action.taskId,
			fallbackTask
		);
		const dest = action.scheduledDate
			? action.startMinute !== undefined && action.startMinute !== null
				? `${action.scheduledDate} ${formatTimeRange(action.startMinute, action.durationMinutes ?? 60, lookup.timeFormat)}`
				: action.scheduledDate
			: action.listTitle
				? action.listTitle
				: action.listId
					? resolveDisplayName(lookup.getListTitle(action.listId), action.listId, fallbackList)
					: '';
		return `${es ? 'Mover' : 'Move'}: "${name}" → ${dest}`;
	}
	if (action.type === 'delete_task') {
		const name = resolveDisplayName(
			lookup.getTaskTitle(action.taskId),
			action.taskId,
			fallbackTask
		);
		return `${es ? 'Eliminar' : 'Delete'}: "${name}"${formatScope(action.scope)}`;
	}
	if (action.type === 'create_subtask') {
		const parentName = resolveDisplayName(
			lookup.getTaskTitle(action.parentTaskId),
			action.parentTaskId,
			fallbackTask
		);
		return `${es ? 'Subtarea' : 'Subtask'}: "${action.title}" → "${parentName}"`;
	}
	if (action.type === 'rollover_overdue') {
		return es ? 'Mover tareas atrasadas a hoy' : 'Move overdue tasks to today';
	}
	if (action.type === 'create_space') {
		return `${es ? 'Crear espacio' : 'Create space'}: "${action.title}"`;
	}
	if (action.type === 'update_list') {
		const name = resolveDisplayName(
			lookup.getListTitle(action.listId),
			action.listId,
			fallbackList
		);
		const details: string[] = [];
		if (action.title) details.push(`"${action.title}"`);
		if (action.spaceTitle) {
			details.push(`→ ${action.spaceTitle}`);
		} else if (action.spaceId === null) {
			details.push(es ? '→ Principal' : '→ Main');
		} else if (action.spaceId) {
			details.push(
				`→ ${resolveDisplayName(lookup.getSpaceTitle?.(action.spaceId) ?? null, action.spaceId, fallbackSpace)}`
			);
		}
		return `${es ? 'Editar lista' : 'Update list'}: "${name}"${details.length ? ` (${details.join(', ')})` : ''}`;
	}
	if (action.type === 'delete_list') {
		const name = resolveDisplayName(
			lookup.getListTitle(action.listId),
			action.listId,
			fallbackList
		);
		return `${es ? 'Eliminar lista' : 'Delete list'}: "${name}"`;
	}
	const targetSpace = action.spaceTitle
		? ` → ${action.spaceTitle}`
		: action.spaceId
			? ` → ${resolveDisplayName(lookup.getSpaceTitle?.(action.spaceId) ?? null, action.spaceId, fallbackSpace)}`
			: '';
	return `${es ? 'Crear lista' : 'Create list'}: "${action.title}"${targetSpace}`;
}
