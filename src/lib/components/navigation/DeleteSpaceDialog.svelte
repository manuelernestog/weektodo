<script lang="ts">
	import Trash2 from 'lucide-svelte/icons/trash-2';
	import X from 'lucide-svelte/icons/x';
	import { Button } from '$lib/components/ui/button';
	import { pushBackLayer } from '$lib/domain/back-navigation';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';

	let deleting = $state(false);

	const targetSpace = $derived(
		uiStore.pendingDeleteSpaceId
			? plannerStore.spaces.find((s) => s.id === uiStore.pendingDeleteSpaceId) ?? null
			: null
	);

	const hasLists = $derived(
		uiStore.pendingDeleteSpaceId !== null &&
			plannerStore.allLists.some((l) => l.spaceId === uiStore.pendingDeleteSpaceId)
	);

	function handleWindowKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && uiStore.pendingDeleteSpaceId !== null && !deleting) {
			uiStore.clearDeleteSpace();
		}
	}

	$effect(() => {
		if (uiStore.pendingDeleteSpaceId === null) return;
		return pushBackLayer('delete-space', () => {
			if (!deleting) uiStore.clearDeleteSpace();
		});
	});

	async function handleConfirmDelete() {
		const spaceId = uiStore.pendingDeleteSpaceId;
		if (!spaceId || deleting) return;
		deleting = true;
		try {
			await plannerStore.deleteSpace(spaceId);
			uiStore.clearDeleteSpace();
		} finally {
			deleting = false;
		}
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if uiStore.pendingDeleteSpaceId}
	<div class="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
		<button
			type="button"
			aria-label={t('cancel')}
			onclick={() => {
				if (!deleting) uiStore.clearDeleteSpace();
			}}
			class="fixed inset-0 bg-black/35 backdrop-blur-[1px]"
		></button>

		<div
			role="alertdialog"
			aria-modal="true"
			aria-label={t('deleteSpaceConfirmTitle')}
			class="relative z-10 w-full rounded-t-2xl border-t bg-background p-5 shadow-2xl sm:max-w-sm sm:rounded-xl sm:border"
		>
			<div class="flex items-start justify-between gap-2">
				<div class="flex items-center gap-2 text-destructive">
					<Trash2 class="size-4 shrink-0" />
					<h2 class="text-sm font-semibold">{t('deleteSpaceConfirmTitle')}</h2>
				</div>
				<button
					type="button"
					aria-label={t('close')}
					disabled={deleting}
					onclick={() => uiStore.clearDeleteSpace()}
					class="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer disabled:opacity-50"
				>
					<X class="size-4" />
				</button>
			</div>

			{#if targetSpace}
				<p class="mt-2 truncate text-xs font-medium text-foreground">{targetSpace.title}</p>
			{/if}
			<p class="mt-1 text-xs leading-relaxed text-muted-foreground">
				{hasLists ? t('deleteSpaceConfirmDesc') : t('deleteSpaceConfirmEmptyDesc')}
			</p>

			<div class="mt-4 flex justify-end gap-2">
				<Button
					variant="ghost"
					size="sm"
					class="h-8 text-xs"
					disabled={deleting}
					onclick={() => uiStore.clearDeleteSpace()}
				>
					{t('cancel')}
				</Button>
				<Button
					variant="destructive"
					size="sm"
					class="h-8 text-xs"
					disabled={deleting}
					onclick={() => void handleConfirmDelete()}
				>
					{t('deleteSpace')}
				</Button>
			</div>
		</div>
	</div>
{/if}
