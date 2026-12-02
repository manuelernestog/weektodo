import { isTauriRuntime } from '$lib/db';

export interface LinkToken {
	type: 'text' | 'link';
	value: string;
	href?: string;
}

const URL_PATTERN = /https?:\/\/[^\s<>]+/gi;
const TRAILING_PUNCTUATION = /[.,;:!?'"`]+$/;

function sanitizeUrl(raw: string): { clean: string; trailing: string } | null {
	let candidate = raw;
	let trailing = '';

	const punctMatch = candidate.match(TRAILING_PUNCTUATION);
	if (punctMatch) {
		trailing = punctMatch[0];
		candidate = candidate.slice(0, -trailing.length);
	}

	const pairs: Array<[string, string]> = [
		['(', ')'],
		['[', ']'],
		['{', '}']
	];
	for (const [open, close] of pairs) {
		while (candidate.endsWith(close)) {
			const openCount = candidate.split(open).length - 1;
			const closeCount = candidate.split(close).length - 1;
			if (closeCount > openCount) {
				trailing = close + trailing;
				candidate = candidate.slice(0, -1);
			} else {
				break;
			}
		}
	}

	try {
		const parsed = new URL(candidate);
		if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
			return null;
		}
		return { clean: candidate, trailing };
	} catch {
		return null;
	}
}

export function tokenizeLinks(text: string): LinkToken[] {
	if (!text) return [];
	const tokens: LinkToken[] = [];
	let lastIndex = 0;
	URL_PATTERN.lastIndex = 0;

	for (const match of text.matchAll(URL_PATTERN)) {
		const index = match.index ?? 0;
		const raw = match[0];
		const parsed = sanitizeUrl(raw);
		if (!parsed) continue;

		if (index > lastIndex) {
			tokens.push({ type: 'text', value: text.slice(lastIndex, index) });
		}
		tokens.push({ type: 'link', value: parsed.clean, href: parsed.clean });
		if (parsed.trailing) {
			tokens.push({ type: 'text', value: parsed.trailing });
		}
		lastIndex = index + raw.length;
	}

	if (lastIndex < text.length) {
		tokens.push({ type: 'text', value: text.slice(lastIndex) });
	}

	return tokens;
}

export function hasLinks(text: string): boolean {
	return tokenizeLinks(text).some((token) => token.type === 'link');
}

export async function openExternalUrl(url: string): Promise<void> {
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		return;
	}
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;

	const safeUrl = parsed.toString();
	if (isTauriRuntime()) {
		try {
			const { openUrl } = await import('@tauri-apps/plugin-opener');
			await openUrl(safeUrl);
			return;
		} catch {
			// Fallback to window.open if opener plugin fails
		}
	}

	if (typeof window !== 'undefined') {
		window.open(safeUrl, '_blank', 'noopener,noreferrer');
	}
}
