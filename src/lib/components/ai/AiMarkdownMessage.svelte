<script lang="ts">
	import { openExternalUrl, tokenizeLinks } from '$lib/domain/links';

	interface Props {
		content: string;
	}

	let { content }: Props = $props();

	type InlineToken =
		| { type: 'text'; value: string }
		| { type: 'code'; value: string }
		| { type: 'bold'; children: InlineToken[] }
		| { type: 'italic'; children: InlineToken[] }
		| { type: 'link'; label: string; href: string };

	type MarkdownBlock =
		| { type: 'heading'; level: 1 | 2 | 3; tokens: InlineToken[] }
		| { type: 'paragraph'; lines: InlineToken[][] }
		| { type: 'ul'; items: InlineToken[][] }
		| { type: 'ol'; items: InlineToken[][] };

	function isSafeHttpUrl(raw: string): string | null {
		try {
			const parsed = new URL(raw);
			if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
				return parsed.toString();
			}
		} catch {
			// Invalid URL
		}
		return null;
	}

	function pushPlainTextWithUrls(text: string, out: InlineToken[]) {
		for (const part of tokenizeLinks(text)) {
			if (part.type === 'link' && part.href) {
				out.push({ type: 'link', label: part.value, href: part.href });
			} else if (part.value) {
				out.push({ type: 'text', value: part.value });
			}
		}
	}

	const INLINE_PATTERN =
		/`([^`\n]+)`|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|\*\*([^*\n]+?)\*\*|(?<!\w)__([^_\n]+?)__(?!\w)|(?<!\*)\*(?!\s)([^*\n]+?)(?<!\s)\*(?!\*)/g;

	function tokenizeInline(text: string, depth = 0): InlineToken[] {
		if (!text) return [];
		if (depth >= 2) {
			const out: InlineToken[] = [];
			pushPlainTextWithUrls(text, out);
			return out;
		}

		const tokens: InlineToken[] = [];
		let lastIndex = 0;
		INLINE_PATTERN.lastIndex = 0;

		for (const match of text.matchAll(INLINE_PATTERN)) {
			const index = match.index ?? 0;
			if (index > lastIndex) {
				pushPlainTextWithUrls(text.slice(lastIndex, index), tokens);
			}

			if (match[1] !== undefined) {
				tokens.push({ type: 'code', value: match[1] });
			} else if (match[2] !== undefined && match[3] !== undefined) {
				const safeHref = isSafeHttpUrl(match[3]);
				if (safeHref) {
					tokens.push({ type: 'link', label: match[2], href: safeHref });
				} else {
					pushPlainTextWithUrls(match[0], tokens);
				}
			} else if (match[4] !== undefined || match[5] !== undefined) {
				const inner = match[4] ?? match[5] ?? '';
				tokens.push({ type: 'bold', children: tokenizeInline(inner, depth + 1) });
			} else if (match[6] !== undefined) {
				tokens.push({ type: 'italic', children: tokenizeInline(match[6], depth + 1) });
			}

			lastIndex = index + match[0].length;
		}

		if (lastIndex < text.length) {
			pushPlainTextWithUrls(text.slice(lastIndex), tokens);
		}

		return tokens;
	}

	function parseBlocks(raw: string): MarkdownBlock[] {
		const lines = raw.split(/\r?\n/);
		const blocks: MarkdownBlock[] = [];
		let paragraphLines: string[] = [];
		let listType: 'ul' | 'ol' | null = null;
		let listItems: string[] = [];

		const flushParagraph = () => {
			if (paragraphLines.length > 0) {
				blocks.push({
					type: 'paragraph',
					lines: paragraphLines.map((line) => tokenizeInline(line))
				});
				paragraphLines = [];
			}
		};

		const flushList = () => {
			if (listType && listItems.length > 0) {
				blocks.push({
					type: listType,
					items: listItems.map((item) => tokenizeInline(item))
				});
			}
			listType = null;
			listItems = [];
		};

		for (const line of lines) {
			const trimmed = line.trim();
			if (!trimmed) {
				flushParagraph();
				flushList();
				continue;
			}

			const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
			if (headingMatch) {
				flushParagraph();
				flushList();
				const level = Math.min(3, headingMatch[1].length) as 1 | 2 | 3;
				blocks.push({
					type: 'heading',
					level,
					tokens: tokenizeInline(headingMatch[2].trim())
				});
				continue;
			}

			const ulMatch = /^\s*[-*•]\s+(.+)$/.exec(line);
			if (ulMatch) {
				flushParagraph();
				if (listType !== 'ul') {
					flushList();
					listType = 'ul';
				}
				listItems.push(ulMatch[1]);
				continue;
			}

			const olMatch = /^\s*\d+[.)]\s+(.+)$/.exec(line);
			if (olMatch) {
				flushParagraph();
				if (listType !== 'ol') {
					flushList();
					listType = 'ol';
				}
				listItems.push(olMatch[1]);
				continue;
			}

			flushList();
			paragraphLines.push(line);
		}

		flushParagraph();
		flushList();
		return blocks;
	}

	const blocks = $derived(parseBlocks(content));
</script>

{#snippet renderInline(tokens: InlineToken[])}
	{#each tokens as token, idx (idx)}{#if token.type === 'bold'}<strong class="font-semibold text-foreground">{@render renderInline(token.children)}</strong>{:else if token.type === 'italic'}<em class="italic">{@render renderInline(token.children)}</em>{:else if token.type === 'code'}<code class="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">{token.value}</code>{:else if token.type === 'link'}<a
				href={token.href}
				target="_blank"
				rel="noopener noreferrer"
				onclick={(e) => {
					e.preventDefault();
					e.stopPropagation();
					void openExternalUrl(token.href);
				}}
				class="text-primary underline decoration-primary/50 underline-offset-2 hover:decoration-primary cursor-pointer break-all"
			>{token.label}</a>{:else}{token.value}{/if}{/each}
{/snippet}

<div class="space-y-2 text-xs leading-relaxed break-words">
	{#each blocks as block, bIdx (bIdx)}
		{#if block.type === 'heading'}
			<p class={block.level === 1 ? 'text-[13px] font-semibold text-foreground' : 'text-xs font-semibold text-foreground'}>
				{@render renderInline(block.tokens)}
			</p>
		{:else if block.type === 'ul'}
			<ul class="list-disc space-y-1 pl-4">
				{#each block.items as item, iIdx (iIdx)}
					<li>{@render renderInline(item)}</li>
				{/each}
			</ul>
		{:else if block.type === 'ol'}
			<ol class="list-decimal space-y-1 pl-4">
				{#each block.items as item, iIdx (iIdx)}
					<li>{@render renderInline(item)}</li>
				{/each}
			</ol>
		{:else}
			<p>
				{#each block.lines as lineTokens, lIdx (lIdx)}{#if lIdx > 0}<br />{/if}{@render renderInline(lineTokens)}{/each}
			</p>
		{/if}
	{/each}
</div>
