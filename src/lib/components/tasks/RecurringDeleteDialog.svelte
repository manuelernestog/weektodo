<script lang="ts">
	import Repeat from 'lucide-svelte/icons/repeat';
	import X from 'lucide-svelte/icons/x';
	import { Button } from '$lib/components/ui/button';
	import { pushBackLayer } from '$lib/domain/back-navigation';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';

	const task = $derived(
		uiStore.pendingRecurringDeleteTaskId
			? plannerStore.getTaskByIdFromCache(uiStore.pendingRecurringDeleteTaskId)
			: null
	);

	function handleWindowKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && uiStore.pendingRecurringDeleteTaskId !== null) {
			event.preventDefault();
			event.stopImmediatePropagation();
			uiStore.clearRecurringDelete();
		}
	}

	$effect(() => {
		if (uiStore.pendingRecurringDeleteTaskId === null) return;
		return pushBackLayer('recurring-delete', () => uiStore.clearRecurringDelete());
	});
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if uiStore.pendingRecurringDeleteTaskId}
	{@const targetId = uiStore.pendingRecurringDeleteTaskId}
	<div class="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
		<button
			type="button"
			aria-label={t('cancel')}
			onclick={() => uiStore.clearRecurringDelete()}
			class="fixed inset-0 bg-black/35 backdrop-blur-[1px]"
		></button>

		<div
			role="alertdialog"
			aria-modal="true"
			aria-label={t('deleteRecurringTitle')}
			class="relative z-10 w-full rounded-t-2xl border-t bg-background p-5 shadow-2xl sm:max-w-sm sm:rounded-xl sm:border"
		>
			<div class="flex items-start justify-between gap-2">
				<div class="flex items-center gap-2">
					<Repeat class="size-4 text-muted-foreground" />
					<h2 class="text-sm font-semibold">{t('deleteRecurringTitle')}</h2>
				</div>
				<button
					type="button"
					aria-label={t('close')}
					onclick={() => uiStore.clearRecurringDelete()}
					class="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
				>
					<X class="size-4" />
				</button>
			</div>

			{#if task}
				<p class="mt-2 truncate text-xs font-medium text-foreground">{task.title}</p>
			{/if}
			<p class="mt-1 text-xs text-muted-foreground">{t('deleteRecurringDesc')}</p>

			<div class="mt-4 flex flex-col gap-2">
				<Button
					variant="outline"
					size="sm"
					class="w-full justify-start text-xs"
					onclick={() => void plannerStore.deleteRecurringOccurrence(targetId, 'single')}
				>
					{t('deleteRecurringSingle')}
				</Button>
				<Button
					variant="outline"
					size="sm"
					class="w-full justify-start text-xs text-destructive hover:text-destructive"
					onclick={() => void plannerStore.deleteRecurringOccurrence(targetId, 'future')}
				>
					{t('deleteRecurringFuture')}
				</Button>
				<Button
					variant="destructive"
					size="sm"
					class="w-full justify-start text-xs"
					onclick={() => void plannerStore.deleteRecurringOccurrence(targetId, 'all')}
				>
					{t('deleteRecurringAll')}
				</Button>
				<Button
					variant="ghost"
					size="sm"
					class="w-full text-xs"
					onclick={() => uiStore.clearRecurringDelete()}
				>
					{t('cancel')}
				</Button>
			</div>
		</div>
	</div>
{/if}
