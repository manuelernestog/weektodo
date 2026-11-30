<script lang="ts">
	import type { WeekViewMode } from '$lib/domain/types';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';
	import WeekBlocksView from './WeekBlocksView.svelte';
	import WeekListView from './WeekListView.svelte';

	interface Props {
		mode: WeekViewMode;
	}

	let { mode }: Props = $props();

	const isPaper = $derived(uiStore.uiStyle === 'paper');
</script>

<section
	class={cn(
		'flex h-full min-h-0 flex-col bg-transparent',
		mode === 'blocks'
			? isPaper
				? uiStore.layoutMode === 'split'
					? 'sm:px-6 sm:pt-8 sm:pb-6'
					: 'sm:px-6 sm:py-8'
				: uiStore.layoutMode === 'split'
					? 'sm:px-4 sm:pt-4 sm:pb-1.5'
					: 'sm:p-4'
			: isPaper
				? uiStore.layoutMode === 'split'
					? 'px-4 pt-6 pb-24 sm:px-6 sm:pt-8 sm:pb-6'
					: 'px-4 pt-6 pb-24 sm:px-6 sm:py-8'
				: uiStore.layoutMode === 'split'
					? 'px-4 pt-4 pb-24 sm:px-4 sm:pt-4 sm:pb-1.5'
					: 'px-4 pt-4 pb-24 sm:p-4'
	)}
>
	{#if mode === 'list'}
		<WeekListView />
	{:else}
		<WeekBlocksView />
	{/if}
</section>
