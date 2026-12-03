<script lang="ts">
	import { getContext } from 'svelte';
	import type { WeekDayInfo } from '$lib/domain/dates';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';

	interface Props {
		day: WeekDayInfo;
		useHeading?: boolean;
	}

	let { day, useHeading = false }: Props = $props();

	const isPrintMode = getContext<boolean>('printPreview') ?? false;
	const showAsToday = $derived(!isPrintMode && day.isToday);
	const isPaper = $derived(uiStore.uiStyle === 'paper');
	const titleClass = $derived(
		cn(
			'truncate font-semibold',
			isPaper ? 'text-base' : 'text-sm',
			showAsToday ? 'text-foreground' : 'text-foreground/90'
		)
	);
</script>

<div class="flex min-w-0 items-baseline gap-1.5">
	{#if useHeading}
		<h2 class={titleClass}>{day.weekdayLabel}</h2>
	{:else}
		<span class={titleClass}>{day.weekdayLabel}</span>
	{/if}
	{#if showAsToday}
		<span class="shrink-0 rounded-full bg-primary px-1.5 py-0.5 text-[11px] font-medium leading-none text-primary-foreground">
			{day.dayNumber} {day.monthShort}
		</span>
	{:else}
		<span class="shrink-0 text-xs text-muted-foreground">
			{day.dayNumber} {day.monthShort}
		</span>
	{/if}
</div>
