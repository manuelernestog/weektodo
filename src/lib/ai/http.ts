import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from '$lib/db';
import { t } from '$lib/i18n';
import type { AiProviderId } from './types';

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

export function throwIfAborted(signal?: AbortSignal): void {
	if (signal?.aborted) {
		throw new DOMException('Aborted', 'AbortError');
	}
}

export async function aiHttpRequest(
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

export function safeParseJsonResponse<T>(resp: { status: number; text: string }): T {
	try {
		return JSON.parse(resp.text) as T;
	} catch {
		const snippet = resp.text.trim().slice(0, 180);
		throw new Error(
			snippet
				? t('aiInvalidJsonResponse')
						.replace('{status}', String(resp.status))
						.replace('{snippet}', snippet)
				: t('aiEmptyJsonResponse').replace('{status}', String(resp.status))
		);
	}
}

export function shouldOmitTemperature(model: string): boolean {
	return /^(o[134]|gpt-5)/i.test(model.trim());
}

export function normalizeBaseUrl(url: string, fallback: string): string {
	return (url.trim() || fallback).replace(/\/+$/, '');
}

export function extractApiError(status: number, text: string): string {
	try {
		const parsed = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
		if (typeof parsed.error === 'string' && parsed.error) return `HTTP ${status}: ${parsed.error}`;
		if (parsed.error && typeof parsed.error === 'object' && parsed.error.message) {
			return `HTTP ${status}: ${parsed.error.message}`;
		}
		if (parsed.message) return `HTTP ${status}: ${parsed.message}`;
	} catch {
		// Fallback to raw response snippet
	}
	const trimmed = text.trim();
	return trimmed ? `HTTP ${status}: ${trimmed.slice(0, 180)}` : `HTTP ${status}`;
}
