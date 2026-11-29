<script lang="ts">
	import Undo2 from 'lucide-svelte/icons/undo-2';
	import X from 'lucide-svelte/icons/x';
	import { Button } from '$lib/components/ui/button';
	import { t } from '$lib/i18n';
	import { toastStore } from '$lib/stores/toast.svelte';
</script>

{#if toastStore.current}
	<div
		role="status"
		aria-live="polite"
		class="fixed inset-x-4 bottom-16 z-50 flex items-center justify-between gap-3 rounded-lg border bg-popover px-3.5 py-2.5 text-popover-foreground shadow-lg sm:inset-x-auto sm:right-5 sm:bottom-5 sm:min-w-72"
	>
		<span class="truncate text-xs font-medium">{toastStore.current.message}</span>

		<div class="flex shrink-0 items-center gap-1">
			{#if toastStore.current.onUndo}
				<Button
					variant="secondary"
					size="sm"
					class="h-7 gap-1 px-2.5 text-xs"
					onclick={() => void toastStore.triggerUndo()}
				>
					<Undo2 class="size-3" />
					{toastStore.current.undoLabel ?? t('undo')}
				</Button>
			{/if}
			<button
				type="button"
				aria-label={t('close')}
				onclick={() => toastStore.dismiss()}
				class="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
			>
				<X class="size-3.5" />
			</button>
		</div>
	</div>
{/if}
