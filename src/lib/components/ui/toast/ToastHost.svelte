<script lang="ts">
	import Undo2 from 'lucide-svelte/icons/undo-2';
	import X from 'lucide-svelte/icons/x';
	import { Button } from '$lib/components/ui/button';
	import { t } from '$lib/i18n';
	import { toastStore } from '$lib/stores/toast.svelte';
	import { cn } from '$lib/utils';
</script>

{#if toastStore.current}
	<div
		role={toastStore.current.variant === 'error' ? 'alert' : 'status'}
		aria-live="polite"
		class={cn(
			'fixed inset-x-4 bottom-16 z-[60] flex items-center justify-between gap-3 rounded-lg border bg-popover px-3.5 py-2.5 shadow-lg sm:inset-x-auto sm:right-5 sm:bottom-5 sm:min-w-72 sm:max-w-md',
			toastStore.current.variant === 'error'
				? 'border-destructive/40 text-destructive'
				: 'text-popover-foreground'
		)}
	>
		<span class="line-clamp-2 text-xs font-medium">{toastStore.current.message}</span>

		<div class="flex shrink-0 items-center gap-1">
			{#if toastStore.current.onAction && toastStore.current.actionLabel}
				<Button
					variant="default"
					size="sm"
					class="h-7 px-2.5 text-xs"
					onclick={() => void toastStore.triggerAction()}
				>
					{toastStore.current.actionLabel}
				</Button>
			{/if}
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
