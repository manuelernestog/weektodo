<script lang="ts">
	import Check from 'lucide-svelte/icons/check';
	import Columns3 from 'lucide-svelte/icons/columns-3';
	import ListTodo from 'lucide-svelte/icons/list-todo';
	import { t } from '$lib/i18n';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';

	interface Props {
		switchToMobileWeek?: boolean;
		onSelect?: () => void;
	}

	let { switchToMobileWeek = false, onSelect }: Props = $props();

	function selectMode(mode: 'list' | 'blocks') {
		uiStore.setWeekViewMode(mode);
		if (switchToMobileWeek) uiStore.setMobileTab('week');
		onSelect?.();
	}
</script>

<button
	type="button"
	role="menuitem"
	onclick={() => selectMode('list')}
	class={cn(
		'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors hover:bg-accent cursor-pointer',
		uiStore.weekViewMode === 'list' && 'bg-accent/60 font-medium'
	)}
>
	<span class="flex items-center gap-2">
		<ListTodo class="size-3.5 text-muted-foreground" />
		<span>{t('viewListFull')}</span>
	</span>
	{#if uiStore.weekViewMode === 'list'}
		<Check class="size-3.5 text-primary" />
	{/if}
</button>

<button
	type="button"
	role="menuitem"
	onclick={() => selectMode('blocks')}
	class={cn(
		'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors hover:bg-accent cursor-pointer',
		uiStore.weekViewMode === 'blocks' && 'bg-accent/60 font-medium'
	)}
>
	<span class="flex items-center gap-2">
		<Columns3 class="size-3.5 text-muted-foreground" />
		<span>{t('viewBlocksFull')}</span>
	</span>
	{#if uiStore.weekViewMode === 'blocks'}
		<Check class="size-3.5 text-primary" />
	{/if}
</button>
