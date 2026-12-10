<script lang="ts">
	import { getContext, onMount } from 'svelte';
	import type { WeekViewMode } from '$lib/domain/types';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';
	import WeekBlocksView from './WeekBlocksView.svelte';
	import WeekListView from './WeekListView.svelte';

	interface Props {
		mode: WeekViewMode;
	}

	let { mode }: Props = $props();

	const isPrintMode = getContext<boolean>('printPreview') ?? false;
	const isPaper = $derived(uiStore.uiStyle === 'paper');
	const hasMobileDayStrip = $derived(
		mode === 'blocks' || (uiStore.isMobile && !isPrintMode && uiStore.mobileListScope === 'day')
	);
	const weekKey = $derived(plannerStore.weekDays[0]?.dateKey ?? plannerStore.anchorDate);

	let hasMounted = $state(false);
	onMount(() => {
		hasMounted = true;
	});

	const weekTransitionClass = $derived.by(() => {
		const direction = plannerStore.weekTransitionDirection;
		if (!hasMounted || isPrintMode) return '';
		if (direction > 0) return 'week-enter-next';
		if (direction < 0) return 'week-enter-prev';
		return '';
	});
</script>

<section
	data-tour="week-panel"
	class={cn(
		'flex h-full min-h-0 flex-col overflow-x-hidden bg-transparent',
		hasMobileDayStrip
			? isPaper
				? uiStore.layoutMode === 'split'
					? 'sm:px-6 sm:pt-8 sm:pb-6'
					: 'sm:px-6 sm:py-8'
				: uiStore.layoutMode === 'split'
					? 'sm:px-4 sm:pt-4 sm:pb-1.5'
					: 'sm:p-4'
			: isPaper
				? uiStore.layoutMode === 'split'
					? 'px-4 pt-6 pb-4 sm:px-6 sm:pt-8 sm:pb-6'
					: 'px-4 pt-6 pb-4 sm:px-6 sm:py-8'
				: uiStore.layoutMode === 'split'
					? 'px-4 pt-4 pb-2 sm:px-4 sm:pt-4 sm:pb-1.5'
					: 'px-4 pt-4 pb-4 sm:p-4'
	)}
>
	{#key weekKey}
		<div
			data-tour={mode === 'blocks' ? 'week-blocks' : undefined}
			class={cn('flex min-h-0 flex-1 flex-col', weekTransitionClass)}
		>
			{#if mode === 'list'}
				<WeekListView />
			{:else}
				<WeekBlocksView />
			{/if}
		</div>
	{/key}
</section>
