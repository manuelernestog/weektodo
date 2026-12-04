<script lang="ts">
	import Calendar from 'lucide-svelte/icons/calendar';
	import { t } from '$lib/i18n';
	import { cn } from '$lib/utils';

	let {
		color = null,
		class: className
	}: {
		color?: string | null;
		class?: string;
	} = $props();
</script>

<span
	title={t('eventKind')}
	class={cn('inline-flex shrink-0 items-center justify-center text-muted-foreground/50', className)}
	style={color ? `color: ${color};` : undefined}
>
	{#if color}
		<svg viewBox="0 0 24 24" fill="currentColor" class="size-full" aria-hidden="true">
			<path d="M5 4h14a3 3 0 0 1 3 3v2.5H2V7a3 3 0 0 1 3-3Z" />
			<path d="M2 11.5h20V19a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3v-7.5Z" />
			<rect x="6" y="1.5" width="2.4" height="5" rx="1.2" />
			<rect x="15.6" y="1.5" width="2.4" height="5" rx="1.2" />
		</svg>
	{:else}
		<Calendar class="size-full" strokeWidth={2.5} />
	{/if}
</span>
