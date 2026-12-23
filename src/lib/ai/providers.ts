import { t } from '$lib/i18n';
import {
	aiHttpRequest,
	extractApiError,
	normalizeBaseUrl,
	PROVIDER_DEFAULTS,
	safeParseJsonResponse,
	shouldOmitTemperature
} from './http';
import { sanitizeContextQuery } from './parser';
import type { AiConfig, AiContextQuery, AiProviderId } from './types';

interface OpenAiToolCall {
	id: string;
	type?: string;
	function: {
		name: string;
		arguments: string;
	};
}

export interface ProviderTurnResponse {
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
				startDate: { type: 'string', description: 'Start date YYYY-MM-DD (inclusive).' },
				endDate: {
					type: 'string',
					description:
						'End date YYYY-MM-DD (inclusive; defaults to startDate for a single day, max 62 days).'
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
				spaceId: {
					type: 'string',
					description: 'Optional space UUID to fetch all lists in that space.'
				},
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
				query: { type: 'string', description: 'Search keyword.' }
			},
			required: ['query']
		}
	},
	{
		name: 'get_overdue_tasks',
		description: 'Fetch all pending overdue tasks scheduled before today.',
		parameters: { type: 'object', properties: {} }
	},
	{
		name: 'get_schedule_availability',
		description:
			'Analyze schedule availability for any date range YYYY-MM-DD using the user planning window, buffer, and daily limit: returns free time slots (freeSlots), busy/free minutes, untimed counts, and overlaps per day.',
		parameters: {
			type: 'object',
			properties: {
				startDate: { type: 'string', description: 'Start date YYYY-MM-DD (inclusive).' },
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

export function safeParseToolArgs(raw: unknown): Record<string, unknown> {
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
			// Ignore malformed tool args
		}
	}
	return {};
}

export function toolCallToContextQuery(
	name: string,
	args: Record<string, unknown>
): AiContextQuery | null {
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
		return sanitizeContextQuery({ type: 'search_tasks', query: args.query });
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

export function flattenTurnMessagesToPlainText(
	messages: unknown[]
): { role: 'user' | 'assistant'; content: string }[] {
	const out: { role: 'user' | 'assistant'; content: string }[] = [];
	for (const item of messages) {
		if (!item || typeof item !== 'object') continue;
		const m = item as Record<string, unknown>;
		const rawRole = m.role === 'assistant' || m.role === 'model' ? 'assistant' : 'user';

		if (typeof m.content === 'string') {
			out.push(
				m.role === 'tool'
					? { role: 'user', content: `Tool result:\n${m.content}` }
					: { role: rawRole, content: m.content }
			);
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
					texts.push(
						`[Tool call ${String(b.name ?? 'unknown')}: ${JSON.stringify(b.input ?? {})}]`
					);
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
		return (parsed.data ?? []).map((m) => m.id?.trim() ?? '').filter((id) => id.length > 0);
	}

	const headers: [string, string][] = [];
	if (apiKey) headers.push(['Authorization', `Bearer ${apiKey}`]);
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

export async function callProviderRaw(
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

	const baseUrl = normalizeBaseUrl(config.baseUrl, PROVIDER_DEFAULTS[config.provider].baseUrl);
	const headers: [string, string][] = [['Content-Type', 'application/json']];
	if (apiKey) headers.push(['Authorization', `Bearer ${apiKey}`]);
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
		if (models.length > 0) return models.slice(0, 3).join(', ');
	}
	const res = await callProviderRaw(
		config,
		'Reply concisely with OK.',
		[{ role: 'user', content: 'ping' }],
		false
	);
	return res.text.trim().slice(0, 60) || 'OK';
}

export function appendProviderToolResults(
	provider: AiProviderId,
	turnMessages: unknown[],
	rawAssistantPayload: unknown,
	toolResults: { id: string; name: string; resultJson: string }[]
): void {
	if (provider === 'gemini') {
		turnMessages.push(
			{ role: 'model', parts: rawAssistantPayload },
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
		return;
	}
	if (provider === 'anthropic') {
		turnMessages.push(
			{ role: 'assistant', content: rawAssistantPayload },
			{
				role: 'user',
				content: toolResults.map((tr) => ({
					type: 'tool_result',
					tool_use_id: tr.id,
					content: tr.resultJson
				}))
			}
		);
		return;
	}
	const rawMsg = rawAssistantPayload as {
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
