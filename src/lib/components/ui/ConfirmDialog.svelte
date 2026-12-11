<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { createBackLayerId, pushBackLayer } from '$lib/domain/back-navigation';
	import { t } from '$lib/i18n';
	import { cn } from '$lib/utils';

	interface Props {
		open: boolean;
		title: string;
		description: string;
		confirmLabel: string;
		cancelLabel?: string;
		confirmVariant?: 'default' | 'destructive';
		titleClass?: string;
		busy?: boolean;
		zIndexClass?: string;
		onCancel: () => void;
		onConfirm: () => void;
	}

	let {
		open,
		title,
		description,
		confirmLabel,
		cancelLabel = t('cancel'),
		confirmVariant = 'default',
		titleClass = '',
		busy = false,
		zIndexClass = 'z-50',
		onCancel,
		onConfirm
	}: Props = $props();

	const backLayerId = createBackLayerId('confirm-dialog');

	$effect(() => {
		if (!open) return;
		return pushBackLayer(backLayerId, () => {
			if (!busy) onCancel();
		});
	});

	function handleWindowKeydown(event: KeyboardEvent) {
		if (!open || busy || event.key !== 'Escape') return;
		event.preventDefault();
		event.stopImmediatePropagation();
		onCancel();
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if open}
	<div class={cn('fixed inset-0 flex items-center justify-center p-4', zIndexClass)}>
		<button
			type="button"
			aria-label={cancelLabel}
			onclick={() => {
				if (!busy) onCancel();
			}}
			class="fixed inset-0 bg-black/45 sm:backdrop-blur-[1px]"
		></button>

		<div
			role="alertdialog"
			aria-modal="true"
			aria-label={title}
			class="relative z-10 w-full max-w-sm space-y-3 rounded-xl border bg-background p-4 shadow-2xl"
		>
			<div class="space-y-1">
				<h4 class={cn('text-sm font-semibold', titleClass)}>{title}</h4>
				<p class="text-xs leading-relaxed text-muted-foreground">{description}</p>
			</div>
			<div class="flex justify-end gap-2">
				<Button
					variant="ghost"
					size="sm"
					class="h-8 text-xs"
					disabled={busy}
					onclick={onCancel}
				>
					{cancelLabel}
				</Button>
				<Button
					variant={confirmVariant}
					size="sm"
					class="h-8 text-xs"
					disabled={busy}
					onclick={onConfirm}
				>
					{confirmLabel}
				</Button>
			</div>
		</div>
	</div>
{/if}
