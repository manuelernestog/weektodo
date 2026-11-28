<script lang="ts">
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { cn } from '$lib/utils';

	interface Props {
		title: string;
		completed?: boolean;
		timeBadge?: string | null;
		linkedLabel?: string | null;
		onToggle?: (checked: boolean) => void;
	}

	let {
		title,
		completed = $bindable(false),
		timeBadge = null,
		linkedLabel = null,
		onToggle
	}: Props = $props();
</script>

<div
	class={cn(
		'group flex items-start gap-2 rounded-md border border-transparent px-2 py-1.5 text-sm transition-colors hover:border-border hover:bg-accent/40',
		completed && 'opacity-55'
	)}
>
	<Checkbox
		bind:checked={completed}
		onCheckedChange={(val) => onToggle?.(Boolean(val))}
		class="mt-0.5"
	/>
	<div class="min-w-0 flex-1">
		<p class={cn('truncate leading-snug', completed && 'line-through')}>
			{title}
		</p>
		{#if timeBadge || linkedLabel}
			<div class="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
				{#if timeBadge}
					<span class="rounded bg-secondary px-1.5 py-0.2 font-mono">{timeBadge}</span>
				{/if}
				{#if linkedLabel}
					<span class="rounded bg-secondary px-1.5 py-0.2">{linkedLabel}</span>
				{/if}
			</div>
		{/if}
	</div>
</div>
