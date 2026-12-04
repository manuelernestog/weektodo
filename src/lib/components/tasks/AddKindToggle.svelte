<script lang="ts">
	import CalendarPlus from 'lucide-svelte/icons/calendar-plus';
	import CirclePlus from 'lucide-svelte/icons/circle-plus';
	import { t } from '$lib/i18n';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';

	let { class: className }: { class?: string } = $props();

	const isMac =
		typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
	const shortcutHint = isMac ? '⌘E' : 'Ctrl+E';
	const isEvent = $derived(uiStore.addKind === 'event');
	const label = $derived(`${t(isEvent ? 'addKindEvent' : 'addKindTask')} (${shortcutHint})`);
</script>

<button
	type="button"
	title={label}
	aria-label={label}
	tabindex="-1"
	onmousedown={(e) => e.preventDefault()}
	onclick={() => uiStore.toggleAddKind()}
	class={cn('shrink-0 cursor-pointer rounded p-0.5 text-muted-foreground/70 transition-colors hover:bg-muted hover:text-foreground', className)}
>
	{#if isEvent}
		<CalendarPlus class="size-3.5" strokeWidth={1.75} />
	{:else}
		<CirclePlus class="size-3.5" strokeWidth={1.75} />
	{/if}
</button>
