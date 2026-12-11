import type { Locale } from '$lib/i18n';
import {
	describeAiAction,
	describeAiActionParts,
	type AiActionDisplayLookup
} from './action-display';
import { PROVIDER_DEFAULTS, shouldOmitTemperature, throwIfAborted } from './http';
import { parseAssistantJson, parseAssistantQuery } from './parser';
import { buildAssistantSystemPrompt } from './prompt';
import {
	appendProviderToolResults,
	callProviderRaw,
	fetchAvailableModels,
	flattenTurnMessagesToPlainText,
	testAiConnection,
	toolCallToContextQuery
} from './providers';
import type {
	AiBehaviorConfig,
	AiConfig,
	AiContextQuery,
	AiMemoryUpdate,
	AiProposedAction
} from './types';

export {
	PROVIDER_DEFAULTS,
	fetchAvailableModels,
	testAiConnection,
	shouldOmitTemperature,
	parseAssistantJson,
	describeAiAction,
	describeAiActionParts,
	type AiActionDisplayLookup
};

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
	const systemPrompt = buildAssistantSystemPrompt(
		locale,
		contextJson,
		options?.behavior,
		options?.memoryMarkdown
	);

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
				if (qr.titles) Object.assign(resolvedTitles, qr.titles);
				toolResults.push({ id: tc.id, name: tc.name, resultJson: qr.resultJson });
			}

			appendProviderToolResults(config.provider, turnMessages, response.rawAssistantPayload, toolResults);
			response = await callProviderRaw(config, systemPrompt, turnMessages, enableTools, signal);
			continue;
		}

		const fallbackQuery = parseAssistantQuery(response.text);
		if (!fallbackQuery) break;

		onProgress?.(fallbackQuery);
		const queryResult = await onQuery(fallbackQuery);
		throwIfAborted(signal);
		if (queryResult.titles) Object.assign(resolvedTitles, queryResult.titles);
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
