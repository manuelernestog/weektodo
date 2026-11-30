<script lang="ts">
	import { cn } from '$lib/utils';

	interface Props {
		count?: number;
		dashed?: boolean;
		rowClass?: string;
		class?: string;
		onclick?: () => void;
	}

	let { count = 40, dashed = false, rowClass, class: className, onclick }: Props = $props();
</script>

{#if onclick}
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
	<div {onclick} class={cn('hidden flex-1 basis-0 min-h-0 overflow-hidden sm:block', className)}>
		{#each Array.from({ length: count }, (_, i) => i) as idx (idx)}
			<div
				class={cn(
					'h-7 border-b border-(--paper-line)',
					dashed && 'border-dashed',
					rowClass
				)}
			></div>
		{/each}
	</div>
{:else}
	<div aria-hidden="true" class={cn('hidden flex-1 basis-0 min-h-0 overflow-hidden sm:block', className)}>
		{#each Array.from({ length: count }, (_, i) => i) as idx (idx)}
			<div
				class={cn(
					'h-7 border-b border-(--paper-line)',
					dashed && 'border-dashed',
					rowClass
				)}
			></div>
		{/each}
	</div>
{/if}
