import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from '$lib/db';
import { t, type Locale } from '$lib/i18n';
import { describeAiAction, describeAiActionParts, type AiActionDisplayLookup } from './action-display';
import { parseAssistantJson, parseAssistantQuery, sanitizeContextQuery } from './parser';
import type {
	AiBehaviorConfig,
	AiConfig,
	AiContextQuery,
	AiMemoryUpdate,
	AiProposedAction,
	AiProviderId
} from './types';

export { parseAssistantJson, describeAiAction, describeAiActionParts, type AiActionDisplayLookup };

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

function throwIfAborted(signal?: AbortSignal): void {
	if (signal?.aborted) {
		throw new DOMException('Aborted', 'AbortError');
	}
}

async function aiHttpRequest(
	method: string,
	url: string,
	headers: [string, string][] = [],
	bodyObj?: unknown,
	timeoutSecs = 180,
	signal?: AbortSignal
): Promise<{ status: number; text: string }> {
	throwIfAborted(signal);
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
		throwIfAborted(signal);
		return {
			status: resp.status,
			text: new TextDecoder().decode(new Uint8Array(resp.body))
		};
	}

	const headerRecord: Record<string, string> = {};
	for (const [k, v] of headers) headerRecord[k] = v;
	const controller = new AbortController();
	const onExternalAbort = () => controller.abort();
	signal?.addEventListener('abort', onExternalAbort, { once: true });
	const timeoutId = setTimeout(() => controller.abort(), timeoutSecs * 1000);
	try {
		const resp = await fetch(url, {
			method,
			headers: headerRecord,
			body: bodyObj !== undefined ? JSON.stringify(bodyObj) : undefined,
			signal: controller.signal
		});
		return {
			status: resp.status,
			text: await resp.text()
		};
	} finally {
		clearTimeout(timeoutId);
		signal?.removeEventListener('abort', onExternalAbort);
	}
}

function safeParseJsonResponse<T>(resp: { status: number; text: string }): T {
	try {
		return JSON.parse(resp.text) as T;
	} catch {
		const snippet = resp.text.trim().slice(0, 180);
		throw new Error(
			snippet
				? `Respuesta JSON inválida del proveedor IA (HTTP ${resp.status}): ${snippet}`
				: `Respuesta JSON vacía o inválida del proveedor IA (HTTP ${resp.status}).`
		);
	}
}

export function shouldOmitTemperature(model: string): boolean {
	return /^(o[134]|gpt-5)/i.test(model.trim());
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
			`${baseUrl}/models`,
			[['x-goog-api-key', apiKey]],
			undefined,
			15
		);
		if (resp.status < 200 || resp.status >= 300) {
			throw new Error(extractApiError(resp.status, resp.text));
		}
		const parsed = safeParseJsonResponse<{
			models?: { name?: string; supportedGenerationMethods?: string[] }[];
		}>(resp);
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
		const parsed = safeParseJsonResponse<{ data?: { id?: string }[] }>(resp);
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
	const parsed = safeParseJsonResponse<{ data?: { id?: string }[]; models?: { name?: string }[] }>(
		resp
	);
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

function flattenTurnMessagesToPlainText(
	messages: unknown[]
): { role: 'user' | 'assistant'; content: string }[] {
	const out: { role: 'user' | 'assistant'; content: string }[] = [];
	for (const item of messages) {
		if (!item || typeof item !== 'object') continue;
		const m = item as Record<string, unknown>;
		const rawRole = m.role === 'assistant' || m.role === 'model' ? 'assistant' : 'user';

		if (typeof m.content === 'string') {
			if (m.role === 'tool') {
				out.push({ role: 'user', content: `Tool result:\n${m.content}` });
			} else {
				out.push({ role: rawRole, content: m.content });
			}
			continue;
		}

		if (Array.isArray(m.parts)) {
			const texts: string[] = [];
			for (const part of m.parts) {
				if (!part || typeof part !== 'object') continue;
				const p = part as Record<string, unknown>;
				if (typeof p.text === 'string' && p.text) {
					texts.push(p.text);
				} else if (p.functionCall && typeof p.functionCall === 'object') {
					const fc = p.functionCall as { name?: string; args?: unknown };
					texts.push(`[Tool call ${fc.name ?? 'unknown'}: ${JSON.stringify(fc.args ?? {})}]`);
				} else if (p.functionResponse && typeof p.functionResponse === 'object') {
					const fr = p.functionResponse as { name?: string; response?: unknown };
					texts.push(`[Tool result ${fr.name ?? 'unknown'}: ${JSON.stringify(fr.response ?? {})}]`);
				}
			}
			if (texts.length > 0) out.push({ role: rawRole, content: texts.join('\n') });
			continue;
		}

		if (Array.isArray(m.content)) {
			const texts: string[] = [];
			for (const block of m.content) {
				if (!block || typeof block !== 'object') continue;
				const b = block as Record<string, unknown>;
				if (b.type === 'text' && typeof b.text === 'string') {
					texts.push(b.text);
				} else if (b.type === 'tool_use') {
					texts.push(`[Tool call ${String(b.name ?? 'unknown')}: ${JSON.stringify(b.input ?? {})}]`);
				} else if (b.type === 'tool_result') {
					texts.push(
						`[Tool result: ${typeof b.content === 'string' ? b.content : JSON.stringify(b.content ?? '')}]`
					);
				}
			}
			if (texts.length > 0) out.push({ role: rawRole, content: texts.join('\n') });
			continue;
		}

		if (Array.isArray(m.tool_calls)) {
			const calls = m.tool_calls
				.map((tc) => {
					const call = tc as OpenAiToolCall;
					return `[Tool call ${call.function?.name ?? 'unknown'}: ${call.function?.arguments ?? '{}'}]`;
				})
				.join('\n');
			const prefix = typeof m.content === 'string' && m.content ? `${m.content}\n` : '';
			if (prefix || calls) {
				out.push({ role: 'assistant', content: `${prefix}${calls}`.trim() });
			}
		}
	}
	return out;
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
	enableTools: boolean,
	signal?: AbortSignal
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
		const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent`;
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
		const resp = await aiHttpRequest(
			'POST',
			url,
			[
				['Content-Type', 'application/json'],
				['x-goog-api-key', apiKey]
			],
			body,
			180,
			signal
		);
		if (resp.status < 200 || resp.status >= 300) {
			if (enableTools && (resp.status === 400 || resp.status === 422)) {
				return callProviderRaw(
					config,
					systemPrompt,
					flattenTurnMessagesToPlainText(rawMessages),
					false,
					signal
				);
			}
			throw new Error(extractApiError(resp.status, resp.text));
		}
		const data = safeParseJsonResponse<{
			candidates?: {
				content?: {
					parts?: {
						text?: string;
						functionCall?: { name?: string; args?: Record<string, unknown> };
					}[];
				};
			}[];
		}>(resp);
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
			body,
			180,
			signal
		);
		if (resp.status < 200 || resp.status >= 300) {
			if (enableTools && (resp.status === 400 || resp.status === 422)) {
				return callProviderRaw(
					config,
					systemPrompt,
					flattenTurnMessagesToPlainText(rawMessages),
					false,
					signal
				);
			}
			throw new Error(extractApiError(resp.status, resp.text));
		}
		const data = safeParseJsonResponse<{
			content?: {
				type?: string;
				text?: string;
				id?: string;
				name?: string;
				input?: Record<string, unknown>;
			}[];
		}>(resp);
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
		...(shouldOmitTemperature(model) ? {} : { temperature: 0.2 }),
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
	const resp = await aiHttpRequest('POST', `${baseUrl}/chat/completions`, headers, body, 180, signal);
	if (resp.status < 200 || resp.status >= 300) {
		if (enableTools && (resp.status === 400 || resp.status === 422)) {
			return callProviderRaw(
				config,
				systemPrompt,
				flattenTurnMessagesToPlainText(rawMessages),
				false,
				signal
			);
		}
		throw new Error(extractApiError(resp.status, resp.text));
	}
	const data = safeParseJsonResponse<{
		choices?: {
			message?: {
				content?: string | null;
				tool_calls?: OpenAiToolCall[];
			};
		}[];
	}>(resp);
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
		signal?: AbortSignal;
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
	const signal = options?.signal;
	throwIfAborted(signal);
	const onQuery = options?.onQuery;
	const onProgress = options?.onProgress;
	const behavior = options?.behavior;
	const memoryMarkdown = options?.memoryMarkdown?.trim() ?? '';
	const memoryEnabled = behavior?.memoryEnabled ?? true;

	let fallbackLang: string = locale;
	try {
		fallbackLang = new Intl.DisplayNames(['en'], { type: 'language' }).of(locale) ?? locale;
	} catch {
		fallbackLang = locale;
	}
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
		'- Return "actions": [] for questions, reviews/audits, OR whenever a conflict, broken rule, capacity limit, or critical ambiguity should be discussed with the user first (see Agenda Behavior Rules below).',
		'- Include the exact operations in "actions" when the request is clear and feasible without unapproved disruptions, OR when the user is confirming an option/exception/reorganization you proposed in the previous turn.',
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
		'Agenda behavior & scheduling rules (act like a thoughtful personal calendar assistant):',
		'1. Immutability & Minimum Disruption Tiers:',
		'   - Events (kind="event"): immovable unless the user explicitly asks to move/edit/delete events. Never move an event to resolve a conflict, and never assign clock times to all-day events (startMinute: null) when organizing untimed tasks.',
		'   - Existing timed tasks (kind="task" with startMinute != null): keep untouched by default. Never silently move, squeeze, or shorten already-scheduled blocks on a day to force new items in. Only reorganize or move existing timed blocks when the user explicitly asks to reorganize, tighten, or move them.',
		'   - Untimed tasks (startMinute: null) and overdue tasks: flexible items suitable for placing into free slots.',
		'   - Lists (backlog): only move or link into scheduled days when the user asks to plan them.',
		'2. Ask & Suggest First ("actions": []) vs. Propose Changes ("actions"):',
		'   - Conflict on a requested exact time: If the user asks for a specific time that overlaps an existing event or timed task, do NOT silently change their time, do NOT move the existing item, and do NOT force an overlap. Return "actions": [], explain what is already scheduled there, and suggest 1-2 concrete open alternatives from freeSlots (or ask whether to move the flexible task or schedule it overlapping anyway).',
		'   - Conflict with a User Memory rule, inactive planning day, or past time today: If the user asks for a slot that contradicts a rule in User Memory (e.g. lunch window or Friday cutoff), falls on an inactive day, or is earlier than currentTime today, return "actions": [], note the constraint, and ask whether to make a one-off exception or pick an alternative slot.',
		'   - Insufficient capacity (does not fit): If requested tasks do not fit into available freeSlots without overlapping or rearranging existing timed blocks on the target day, do NOT force overlaps or silently drop tasks. Explain clearly what fits vs. what does not, and offer concrete options (e.g. place what fits and spread the rest to other active days, leave overflow untimed, create a linked focus block, or ask permission to reorganize/tighten existing blocks on that day). Only emit a partial proposal directly if the user explicitly asked for a flexible subset (e.g. "fit whatever fits today"), and clearly list what remained unscheduled.',
		'   - Critical ambiguity or destructive scope: Return "actions": [] and ask one brief question if target task names are ambiguous, if editing/deleting a recurring item does not clarify scope ("single" vs "future" vs "all"), or before deleting a non-empty list or vague bulk deletions.',
		'   - Multi-turn confirmation (NEVER loop): If the user is confirming an alternative, exception, overlap, scope, or reorganization that you asked about in the previous turn (e.g. "yes, schedule it at 10:00 anyway", "yes, reorganize Tuesday", "yes, make an exception"), honor their confirmation and emit the proposed "actions" directly without asking again.',
		'3. Time, Duration & Availability Discipline:',
		'   - Priority: (a) User explicit time/duration (when conflict-free or explicitly confirmed); (b) User Memory rules & preferences; (c) Semantic common sense for duration (quick call ~15-20m, errands ~30-45m, deep work/study ~60-120m); (d) planningConfig.defaultDurationMinutes only as fallback when duration is genuinely ambiguous. If a one-off task depends on an unknown external time (e.g. picking someone up with no known exit time), propose it untimed (startMinute: null) and briefly ask if they want to set a time.',
		'   - Free slots, buffer & Memory cross-check: Place every new or moved timed block strictly inside a single analysis.freeSlots interval (startMinute >= slot.startMinute AND startMinute + durationMinutes <= slot.endMinute). When placing multiple blocks inside the same freeSlot, leave at least planningConfig.bufferMinutes between them. Actively cross-check freeSlots against User Memory (## Rules & hours and ## Preferences): the calendar holds scheduled items while Memory provides user constraints and preferences to honor when picking slots. Watch planningConfig.maxDailyHours including the new blocks you propose, and avoid overloading one day when other active days have free capacity.',
		'4. Moving a Day, Planning Lists & Auditing the Week:',
		'   - Moving tasks from a day (e.g. "move Monday\'s tasks to Tuesday / rest of the week"): include EVERY pending kind="task" from that day (never drop any silently). Leave kind="event" untouched unless explicitly asked to move events, and state in "reply" which events were left untouched and why. Keep original durationMinutes whenever a free slot fits it; if moving to a single target day and the original time is free (respecting bufferMinutes and Memory rules), keep the original time; otherwise place into open freeSlots WITHOUT moving existing timed blocks on the target day. If not all tasks fit, apply Rule 2 (insufficient capacity) instead of forcing overlaps.',
		'   - Planning a list: First call get_list_tasks (and get_schedule_availability if outside upcomingDays). Estimate realistic durations, compare total required time vs. available freeMinutes, warn clearly if it does not fit, and support either moving individual tasks (move_task) or creating scheduled focus blocks linked to the list (create_task with linkedListId/linkedListTitle) per user request or Memory preferences.',
		'   - Auditing & optimizing: When asked to review/optimize the week without applying edits, return "actions": [] with specific, task-backed observations (overloaded vs. light days, overlaps, back-to-back blocks without breaks, overdue items, untimed pileups) and offer to prepare a proposal.',
		'General rules:',
		'1. Actions in "actions" are ONLY proposals waiting for the user to review and confirm — they have NOT been executed yet. Whenever "actions" is non-empty, phrase "reply" as a proposal (e.g. "Here is the proposal..." in English, or "Aquí tienes la propuesta..." in Spanish) and invite confirmation. NEVER claim it is already done in past tense.',
		'2. NEVER invent a taskId, listId, or spaceId. Use only IDs present in the context or in database query results. When creating a new space AND lists/blocks inside it in the same response, put "create_space" FIRST and set "spaceTitle" / "linkedSpaceTitle". When creating a new list AND creating/moving tasks into it in the same response, put "create_list" FIRST and set "listTitle" to that exact list title on each task (do NOT put a fake id or title inside "listId").',
		'3. NEVER mention raw IDs or UUIDs in "reply" — always refer to tasks, lists, and spaces by their human-readable "title". Only use IDs inside "actions". Also NEVER state durations or free/busy time in raw minutes above 59 (e.g. never say "660 minutes" or "120 minutes") — always express them naturally in hours and minutes (e.g. "11 hours", "2 hours", "1h 30m").',
		'4. In any returned "days" or "daysWithTasks", tasks with "startMinute": null / "hasSpecificTime": false ARE scheduled for that day (all-day / untimed tasks) and MUST always be counted and listed when summarizing a day.',
		'5. Tasks may include a "subtasks" array ([{id, title, completed}]). Include subtasks when summarizing a task; you can complete, update, delete, or add subtasks using "create_subtask".',
		'6. Recurrence & scope: For repeating items (e.g. every day, Mon–Fri, every week, every year), set "rrule" instead of creating duplicates. Examples: daily -> "FREQ=DAILY"; Mon–Fri -> "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"; specific weekdays (SU,MO,TU,WE,TH,FR,SA) -> "FREQ=WEEKLY;BYDAY=MO,WE,FR"; monthly -> "FREQ=MONTHLY"; yearly -> "FREQ=YEARLY" (optional ;INTERVAL=N). Recurring items MUST use "scheduledDate" (start date, default today), NEVER "listId". For update_task/delete_task on recurring items, use scope "single" (only that date), "future" (that date onward), or "all" (entire series); if the user did not make the scope clear, ask before editing/deleting the whole series.',
		'7. Every create_task must belong EITHER to scheduledDate OR to listId (not both). If no list or date is specified, default to today. Focus blocks scheduled on a day can optionally link to a list (linkedListId/linkedListTitle) or a space (linkedSpaceId/linkedSpaceTitle), mutually exclusive.',
		'8. startMinute and reminderMinute are minutes since midnight (e.g. 09:00 = 540, 14:30 = 870). If startMinute is set, durationMinutes must be > 0. Reminders only apply to scheduled tasks (with scheduledDate): use "reminderMinute" for an exact time or "reminderOffsetMinutes" (e.g. 15 = 15 min before startMinute); set reminderMinute: null to clear. Use "rollover_overdue" when the user asks to move all overdue tasks to today.',
		'9. Tasks vs Events ("kind"): Use kind="event" for calendar events, meetings, appointments, birthdays, classes, or sessions; use kind="task" (default) for actionable to-dos. Events MUST have scheduledDate (NEVER listId/listTitle), have NO completion checkbox (NEVER emit complete_task for an event), and CANNOT have subtasks (NEVER emit subtasks or create_subtask for an event) or be moved to a list. Events CAN have startMinute/durationMinutes (or be all-day with startMinute: null), notes, color, reminders, rrule recurrence, and linkedList*/linkedSpace*. kind is immutable after creation.'
	];

	if (memoryEnabled) {
		systemLines.push(
			'User Memory rules:',
			'- The calendar is the source of truth for scheduled tasks and events. User Memory is durable context & decision criteria across 3 sections: "facts" (stable life/work context), "preferences" (soft scheduling/style preferences), and "rules" (hard personal boundaries or recurring window constraints like lunch 13:00-14:00 or Fridays until 14:00).',
			'- Actively consult User Memory whenever choosing free slots or checking whether a request breaks a user rule.',
			'- When the user reveals a durable fact, preference, or scheduling rule, emit concise entries in "memoryUpdates":',
			'  * {"op":"add","section":"facts"|"preferences"|"rules","text":"short bullet"}',
			'  * {"op":"replace","match":"substring of existing bullet","text":"updated bullet","section":optional}',
			'  * {"op":"remove","match":"substring of existing bullet"}',
			'- NEVER save one-off tasks, temporary errands, passing moods/states, unconfirmed guesses, or greetings in memory. Fixed recurring calendar events (e.g. gym Tue/Thu 18:00) belong in the calendar via create_task with rrule, NOT in memory. Keep memory concise (~25-30 bullets max) by replacing/merging duplicates.'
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

	let response = await callProviderRaw(config, systemPrompt, turnMessages, enableTools, signal);
	for (let round = 0; round < MAX_QUERY_ROUNDS && onQuery; round++) {
		throwIfAborted(signal);
		if (response.toolCalls && response.toolCalls.length > 0) {
			const toolResults: { id: string; name: string; resultJson: string }[] = [];
			for (const tc of response.toolCalls) {
				throwIfAborted(signal);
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
				throwIfAborted(signal);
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
				const normalizedToolCalls = (rawMsg?.tool_calls ?? []).map((tc, idx) => ({
					...tc,
					id: tc.id || `openai-${idx}`
				}));
				turnMessages.push({
					role: 'assistant',
					content: rawMsg?.content ?? null,
					tool_calls: normalizedToolCalls
				});
				for (const tr of toolResults) {
					turnMessages.push({
						role: 'tool',
						tool_call_id: tr.id,
						content: tr.resultJson
					});
				}
			}

			response = await callProviderRaw(config, systemPrompt, turnMessages, enableTools, signal);
			continue;
		}

		const fallbackQuery = parseAssistantQuery(response.text);
		if (!fallbackQuery) break;

		onProgress?.(fallbackQuery);
		const queryResult = await onQuery(fallbackQuery);
		throwIfAborted(signal);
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
		response = await callProviderRaw(config, systemPrompt, turnMessages, enableTools, signal);
	}

	if (response.toolCalls && response.toolCalls.length > 0 && !response.text.trim()) {
		const summaryTurn = [
			...flattenTurnMessagesToPlainText(turnMessages),
			{
				role: 'user' as const,
				content:
					'You have gathered enough context. Do not request more tools. Respond now to the user using ONLY valid JSON {"reply":"...","actions":[...]} (and "memoryUpdates":[...] only if needed).'
			}
		];
		response = await callProviderRaw(config, systemPrompt, summaryTurn, false, signal);
	}

	let parsed = parseAssistantJson(response.text);
	if (parsed.actions.length > 0 && options?.onValidateProposal) {
		const conflictFeedback = options.onValidateProposal(parsed.actions);
		if (conflictFeedback) {
			const repairTurn = [
				...flattenTurnMessagesToPlainText(turnMessages),
				{ role: 'assistant' as const, content: response.text },
				{ role: 'user' as const, content: conflictFeedback }
			];
			const repaired = await callProviderRaw(config, systemPrompt, repairTurn, false, signal);
			const repairedParsed = parseAssistantJson(repaired.text);
			if (repairedParsed.reply || repairedParsed.actions.length > 0) {
				parsed = repairedParsed;
			}
		}
	}
	return { ...parsed, resolvedTitles };
}
