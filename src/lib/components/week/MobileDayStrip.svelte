<script lang="ts">
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { cn } from '$lib/utils';

	interface Props {
		selectedDateKey: string;
		hasTasks: (dateKey: string) => boolean;
		onSelectDay: (dateKey: string) => void;
	}

	let { selectedDateKey, hasTasks, onSelectDay }: Props = $props();

	const dayCount = $derived(Math.max(1, plannerStore.weekDays.length));
</script>

<div
	style="grid-template-columns: repeat({dayCount}, minmax(0, 1fr));"
	class="grid gap-1 border-b border-border/60 bg-background px-3 py-1.5 text-center"
>
	{#each plannerStore.weekDays as day (day.dateKey)}
		{@const isSelected = day.dateKey === selectedDateKey}
		<button
			type="button"
			onclick={() => onSelectDay(day.dateKey)}
			class={cn(
				'group flex touch-manipulation flex-col items-center justify-center gap-0.5 rounded-lg py-0.5 transition-colors cursor-pointer',
				isSelected || day.isToday ? 'text-foreground' : 'text-muted-foreground'
			)}
		>
			<span class={cn('text-[11px] uppercase leading-tight', (isSelected || day.isToday) && 'font-semibold')}>
				{day.weekdayLabel.slice(0, 1)}
			</span>
			<span
				class={cn(
					'relative flex size-8 items-center justify-center rounded-full font-mono text-[13px] leading-none tabular-nums transition-all duration-150 group-active:scale-95',
					isSelected
						? 'bg-primary font-semibold text-primary-foreground'
						: day.isToday
							? 'font-semibold text-primary group-hover:bg-muted/60 group-active:bg-accent'
							: 'group-hover:bg-muted/60 group-active:bg-accent'
				)}
			>
				{day.dayNumber}
				{#if !isSelected && hasTasks(day.dateKey)}
					<span class="absolute bottom-1 size-1 rounded-full bg-primary"></span>
				{/if}
			</span>
		</button>
	{/each}
</div>
