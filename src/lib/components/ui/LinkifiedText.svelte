<script lang="ts">
	import { openExternalUrl, tokenizeLinks } from '$lib/domain/links';
	import { cn } from '$lib/utils';

	let {
		text,
		linkClass = ''
	}: {
		text: string;
		linkClass?: string;
	} = $props();

	const tokens = $derived(tokenizeLinks(text));
</script>

{#each tokens as token, idx (idx)}{#if token.type === 'link' && token.href}<a
			href={token.href}
			target="_blank"
			rel="noopener noreferrer"
			onclick={(e) => {
				e.preventDefault();
				e.stopPropagation();
				if (token.href) void openExternalUrl(token.href);
			}}
			class={cn(
				'text-primary underline decoration-primary/50 underline-offset-2 hover:decoration-primary cursor-pointer break-all',
				linkClass
			)}
		>{token.value}</a>{:else}{token.value}{/if}{/each}
