import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from '$lib/db';
import { formatMinutes } from '$lib/domain/dates';
import { buildRRule, formatRecurrenceSummary, parseRRule } from '$lib/domain/recurrence';
import type { Locale } from '$lib/i18n';
import type { AiConfig, AiProposedAction, AiProviderId } from './types';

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
		model: 'gemini-2.5-flash',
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
		// Ignorar si no es JSON
	}
	const trimmed = text.trim();
	return trimmed ? `HTTP ${status}: ${trimmed.slice(0, 180)}` : `HTTP ${status}`;
}

export async function fetchAvailableModels(config: AiConfig): Promise<string[]> {
	if (config.provider === 'gemini' || config.provider === 'anthropic') {
		return [PROVIDER_DEFAULTS[config.provider].model];
	}
	const baseUrl = normalizeBaseUrl(config.baseUrl, PROVIDER_DEFAULTS[config.provider].baseUrl);
	const headers: [string, string][] = [];
	if (config.apiKey.trim()) {
		headers.push(['Authorization', `Bearer ${config.apiKey.trim()}`]);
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

async function callProvider(
	config: AiConfig,
	systemPrompt: string,
	messages: { role: 'user' | 'assistant'; content: string }[]
): Promise<string> {
	const model = config.model.trim() || PROVIDER_DEFAULTS[config.provider].model;
	const apiKey = config.apiKey.trim();

	if (PROVIDER_DEFAULTS[config.provider].requiresKey && !apiKey) {
		throw new Error(`Falta configurar la API Key para ${PROVIDER_DEFAULTS[config.provider].label}.`);
	}

	if (config.provider === 'gemini') {
		const baseUrl = normalizeBaseUrl(config.baseUrl, PROVIDER_DEFAULTS.gemini.baseUrl);
		const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
		const contents = messages.map((m) => ({
			role: m.role === 'assistant' ? 'model' : 'user',
			parts: [{ text: m.content }]
		}));
		const resp = await aiHttpRequest('POST', url, [['Content-Type', 'application/json']], {
			systemInstruction: { parts: [{ text: systemPrompt }] },
			contents,
			generationConfig: { temperature: 0.2 }
		});
		if (resp.status < 200 || resp.status >= 300) {
			throw new Error(extractApiError(resp.status, resp.text));
		}
		const data = JSON.parse(resp.text) as {
			candidates?: { content?: { parts?: { text?: string }[] } }[];
		};
		return data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
	}

	if (config.provider === 'anthropic') {
		const baseUrl = normalizeBaseUrl(config.baseUrl, PROVIDER_DEFAULTS.anthropic.baseUrl);
		const resp = await aiHttpRequest(
			'POST',
			`${baseUrl}/messages`,
			[
				['Content-Type', 'application/json'],
				['x-api-key', apiKey],
				['anthropic-version', '2023-06-01']
			],
			{
				model,
				max_tokens: 1500,
				system: systemPrompt,
				messages: messages.map((m) => ({ role: m.role, content: m.content }))
			}
		);
		if (resp.status < 200 || resp.status >= 300) {
			throw new Error(extractApiError(resp.status, resp.text));
		}
		const data = JSON.parse(resp.text) as { content?: { type?: string; text?: string }[] };
		return (
			data.content
				?.filter((c) => c.type === 'text')
				.map((c) => c.text ?? '')
				.join('') ?? ''
		);
	}

	// OpenAI-compatible: lmstudio, ollama, openai
	const baseUrl = normalizeBaseUrl(config.baseUrl, PROVIDER_DEFAULTS[config.provider].baseUrl);
	const headers: [string, string][] = [['Content-Type', 'application/json']];
	if (apiKey) {
		headers.push(['Authorization', `Bearer ${apiKey}`]);
	}
	const resp = await aiHttpRequest('POST', `${baseUrl}/chat/completions`, headers, {
		model,
		temperature: 0.2,
		messages: [{ role: 'system', content: systemPrompt }, ...messages]
	});
	if (resp.status < 200 || resp.status >= 300) {
		throw new Error(extractApiError(resp.status, resp.text));
	}
	const data = JSON.parse(resp.text) as {
		choices?: { message?: { content?: string } }[];
	};
	return data.choices?.[0]?.message?.content ?? '';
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

function sanitizeAction(raw: unknown): AiProposedAction | null {
	if (!raw || typeof raw !== 'object') return null;
	const obj = raw as Record<string, unknown>;
	const type = obj.type;

	if (type === 'create_task' && typeof obj.title === 'string' && obj.title.trim()) {
		const startMinute =
			typeof obj.startMinute === 'number' &&
			Number.isInteger(obj.startMinute) &&
			obj.startMinute >= 0 &&
			obj.startMinute <= 1439
				? obj.startMinute
				: null;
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
		return {
			type: 'create_task',
			title: obj.title.trim(),
			scheduledDate:
				typeof obj.scheduledDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.scheduledDate)
					? obj.scheduledDate
					: null,
			startMinute,
			durationMinutes,
			listId: typeof obj.listId === 'string' && obj.listId.trim() ? obj.listId.trim() : null,
			listTitle:
				typeof obj.listTitle === 'string' && obj.listTitle.trim() ? obj.listTitle.trim() : null,
			notes: typeof obj.notes === 'string' && obj.notes.trim() ? obj.notes.trim() : null,
			color: typeof obj.color === 'string' && obj.color.trim() ? obj.color.trim() : null,
			subtasks: Array.isArray(obj.subtasks)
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
		if (
			obj.startMinute === null ||
			(typeof obj.startMinute === 'number' && obj.startMinute >= 0 && obj.startMinute <= 1439)
		) {
			out.startMinute = obj.startMinute;
		}
		if (
			obj.durationMinutes === null ||
			(typeof obj.durationMinutes === 'number' && obj.durationMinutes > 0)
		) {
			out.durationMinutes = obj.durationMinutes;
		}
		if (obj.color === null || typeof obj.color === 'string') out.color = obj.color;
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
				(typeof obj.startMinute === 'number' && obj.startMinute >= 0 && obj.startMinute <= 1439)
					? obj.startMinute
					: undefined,
			durationMinutes:
				obj.durationMinutes === null ||
				(typeof obj.durationMinutes === 'number' && obj.durationMinutes > 0)
					? obj.durationMinutes
					: undefined,
			listId,
			listTitle
		};
	}

	if (type === 'delete_task' && typeof obj.taskId === 'string' && obj.taskId.trim()) {
		return { type: 'delete_task', taskId: obj.taskId.trim() };
	}

	if (type === 'create_list' && typeof obj.title === 'string' && obj.title.trim()) {
		return {
			type: 'create_list',
			title: obj.title.trim(),
			spaceId: typeof obj.spaceId === 'string' && obj.spaceId.trim() ? obj.spaceId.trim() : null
		};
	}

	return null;
}

function parseAssistantJson(rawText: string): { reply: string; actions: AiProposedAction[] } {
	const cleaned = rawText.trim();
	const candidates: string[] = [cleaned];

	const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(cleaned);
	if (fenceMatch?.[1]) {
		candidates.unshift(fenceMatch[1].trim());
	}
	const firstBrace = cleaned.indexOf('{');
	const lastBrace = cleaned.lastIndexOf('}');
	if (firstBrace !== -1 && lastBrace > firstBrace) {
		candidates.push(cleaned.slice(firstBrace, lastBrace + 1));
	}

	for (const candidate of candidates) {
		try {
			const parsed = JSON.parse(candidate) as { reply?: unknown; actions?: unknown };
			if (parsed && typeof parsed === 'object' && ('reply' in parsed || 'actions' in parsed)) {
				const reply = typeof parsed.reply === 'string' ? parsed.reply : '';
				const rawActions = Array.isArray(parsed.actions) ? parsed.actions : [];
				const actions = rawActions
					.map(sanitizeAction)
					.filter((a): a is AiProposedAction => a !== null);
				return {
					reply: reply || (actions.length > 0 ? '...' : cleaned),
					actions
				};
			}
		} catch {
			// Probar siguiente candidato
		}
	}

	return { reply: cleaned, actions: [] };
}

export async function requestAiAssistant(
	config: AiConfig,
	userMessage: string,
	history: { role: 'user' | 'assistant'; content: string }[],
	contextJson: string,
	locale: Locale
): Promise<{ reply: string; actions: AiProposedAction[] }> {
	const langInstruction =
		locale === 'es' ? 'Respond in Spanish (Español).' : 'Respond in English.';

	const systemPrompt = [
		'You are the planning assistant inside WeekToDo, a minimalist weekly planner & board app.',
		langInstruction,
		'You MUST reply ONLY with a valid JSON object (no markdown outside JSON) with this exact shape:',
		'{"reply":"short helpful explanation for the user","actions":[...]}',
		'If the user only asks a question or summary, return "actions": [].',
		'If the user asks to create, schedule, update, complete, move, or delete tasks/lists, include the exact operations in "actions".',
		'Supported actions:',
		'- {"type":"create_task","title":"...","scheduledDate":"YYYY-MM-DD" (OR "listId":"..." OR "listTitle":"..." — NEVER scheduledDate with a list),"startMinute":0..1439 or null,"durationMinutes":number or null,"notes":string or null,"subtasks":["..."],"rrule":string or null,"recurrenceEndDate":"YYYY-MM-DD" or null}',
		'- {"type":"update_task","taskId":"REAL_ID_FROM_CONTEXT","title":optional,"notes":optional,"startMinute":optional,"durationMinutes":optional,"rrule":optional (or null to stop repeating),"recurrenceEndDate":optional}',
		'- {"type":"complete_task","taskId":"REAL_ID_FROM_CONTEXT","completed":true|false}',
		'- {"type":"move_task","taskId":"REAL_ID_FROM_CONTEXT","scheduledDate":"YYYY-MM-DD" (OR "listId":"..." OR "listTitle":"..."),"startMinute":optional,"durationMinutes":optional}',
		'- {"type":"delete_task","taskId":"REAL_ID_FROM_CONTEXT"}',
		'- {"type":"create_list","title":"...","spaceId":string or null}',
		'Rules:',
		'1. Actions in "actions" are ONLY proposals waiting for the user to review and confirm — they have NOT been executed yet. Whenever "actions" is non-empty, phrase "reply" as a proposal (e.g. "Aquí tienes la propuesta para..." / "Propongo crear..." or "Here is the proposal to...") and invite confirmation. NEVER claim it is already done in past tense (never say "He creado...", "Listo, moví...", "I have created...").',
		'2. NEVER invent a taskId, listId, or spaceId. Use only IDs present in the context below. When creating a new list AND creating/moving tasks into it in the same response, put "create_list" FIRST and set "listTitle" to that exact list title on each task (do NOT put a fake id or title inside "listId").',
		'3. NEVER mention raw IDs or UUIDs in "reply" — always refer to tasks, lists, and spaces by their human-readable "title". Only use IDs inside "actions".',
		'4. In "weekDays", each day has "taskCount" and "tasks". Tasks with "startMinute": null / "hasSpecificTime": false ARE scheduled for that day (all-day / unscheduled-hour tasks) and MUST always be counted and listed when answering about a day\'s tasks.',
		'5. Tasks may include a "subtasks" array ([{id, title, completed}]). Include subtasks when summarizing a task or answering about subtasks; you can also complete, update, or delete any subtask using its id.',
		'6. For recurring / repeating tasks ("todos los días", "de lunes a viernes", "cada semana", etc.), set "rrule" instead of creating duplicate single tasks. RRULE examples: daily -> "FREQ=DAILY"; Mon–Fri -> "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"; specific weekdays (SU,MO,TU,WE,TH,FR,SA) -> "FREQ=WEEKLY;BYDAY=MO,WE,FR"; monthly -> "FREQ=MONTHLY"; yearly -> "FREQ=YEARLY" (optional ;INTERVAL=N). Recurring tasks MUST use "scheduledDate" (start date, default today), NEVER "listId".',
		'7. Every create_task must belong EITHER to scheduledDate OR to listId (not both). If no list or date is specified, default to today.',
		'8. startMinute is minutes since midnight (e.g. 09:00 = 540, 14:30 = 870). If startMinute is set, durationMinutes must be > 0 (default 60).',
		'',
		`Current planner context (JSON):`,
		contextJson
	].join('\n');

	const rawText = await callProvider(config, systemPrompt, [
		...history.slice(-8),
		{ role: 'user', content: userMessage }
	]);
	return parseAssistantJson(rawText);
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
		locale: Locale;
		timeFormat: '24h' | '12h';
	}
): string {
	const es = lookup.locale === 'es';
	const fallbackTask = es ? 'Tarea' : 'Task';
	const fallbackList = es ? 'Lista' : 'List';

	if (action.type === 'create_task') {
		const where = action.scheduledDate
			? action.startMinute !== null && action.startMinute !== undefined
				? `${action.scheduledDate} ${formatMinutes(action.startMinute, lookup.timeFormat)}`
				: action.scheduledDate
			: action.listTitle
				? action.listTitle
				: action.listId
					? resolveDisplayName(lookup.getListTitle(action.listId), action.listId, fallbackList)
					: '';
		const prefix = es ? 'Crear' : 'Create';
		const subs = action.subtasks?.length ? ` (+${action.subtasks.length})` : '';
		const recur = action.rrule
			? ` [${formatRecurrenceSummary(action.rrule, lookup.locale)}${action.recurrenceEndDate ? ` ${es ? 'hasta' : 'until'} ${action.recurrenceEndDate}` : ''}]`
			: '';
		return `${prefix}: "${action.title}"${subs}${where ? ` → ${where}` : ''}${recur}`;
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
		if (typeof action.rrule === 'string') {
			details.push(formatRecurrenceSummary(action.rrule, lookup.locale));
		} else if (action.rrule === null) {
			details.push(es ? 'sin repetición' : 'no repeat');
		}
		return `${es ? 'Editar' : 'Update'}: "${name}"${details.length ? ` (${details.join(', ')})` : ''}`;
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
				? `${action.scheduledDate} ${formatMinutes(action.startMinute, lookup.timeFormat)}`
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
		return `${es ? 'Eliminar' : 'Delete'}: "${name}"`;
	}
	return `${es ? 'Crear lista' : 'Create list'}: "${action.title}"`;
}
