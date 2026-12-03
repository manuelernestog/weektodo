<script lang="ts">
	import Archive from 'lucide-svelte/icons/archive';
	import Check from 'lucide-svelte/icons/check';
	import Pencil from 'lucide-svelte/icons/pencil';
	import Plus from 'lucide-svelte/icons/plus';
	import Trash2 from 'lucide-svelte/icons/trash-2';
	import X from 'lucide-svelte/icons/x';
	import type { Space } from '$lib/domain/types';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn, focusOnMount } from '$lib/utils';

	interface Props {
		onClose?: () => void;
	}

	let { onClose }: Props = $props();

	let creatingSpace = $state(false);
	let newSpaceTitle = $state('');
	let editingSpaceId = $state<string | null>(null);
	let editingSpaceTitle = $state('');

	export function cancelInline(): boolean {
		if (editingSpaceId !== null) {
			editingSpaceId = null;
			editingSpaceTitle = '';
			return true;
		}
		if (creatingSpace) {
			creatingSpace = false;
			newSpaceTitle = '';
			return true;
		}
		return false;
	}

	async function handleCreateSpace(event: SubmitEvent) {
		event.preventDefault();
		const title = newSpaceTitle.trim();
		if (!title) return;
		newSpaceTitle = '';
		creatingSpace = false;
		await plannerStore.createSpace(title);
		onClose?.();
	}

	function startEditSpace(space: Space) {
		creatingSpace = false;
		editingSpaceId = space.id;
		editingSpaceTitle = space.title;
	}

	async function handleSaveSpaceEdit(event: SubmitEvent, spaceId: string) {
		event.preventDefault();
		const title = editingSpaceTitle.trim();
		const current = plannerStore.spaces.find((s) => s.id === spaceId);
		editingSpaceId = null;
		editingSpaceTitle = '';
		if (!title || title === current?.title) return;
		await plannerStore.updateSpace(spaceId, title);
	}
</script>

<button
	type="button"
	role="menuitem"
	onclick={() => {
		void plannerStore.setActiveSpace(null);
		onClose?.();
	}}
	class={cn(
		'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors hover:bg-accent cursor-pointer',
		uiStore.activeSpaceId === null && 'bg-accent/60 font-medium'
	)}
>
	<span class="truncate">{t('principalSpace')}</span>
	{#if uiStore.activeSpaceId === null}
		<Check class="size-3.5 shrink-0 text-primary" />
	{/if}
</button>

{#each plannerStore.spaces as space (space.id)}
	{#if editingSpaceId === space.id}
		<form
			onsubmit={(e) => void handleSaveSpaceEdit(e, space.id)}
			class="my-0.5 flex items-center gap-1 rounded-lg bg-accent/40 px-1.5 py-1"
		>
			<input
				type="text"
				bind:value={editingSpaceTitle}
				placeholder={t('newSpacePlaceholder')}
				use:focusOnMount
				onkeydown={(e) => {
					if (e.key === 'Escape') {
						e.stopPropagation();
						editingSpaceId = null;
						editingSpaceTitle = '';
					}
				}}
				class="h-6 min-w-0 flex-1 rounded border border-input bg-background px-2 text-xs outline-none focus:border-foreground/45"
			/>
			<button
				type="submit"
				aria-label={t('saveSpace')}
				class="inline-flex size-6 shrink-0 items-center justify-center rounded text-foreground hover:bg-accent cursor-pointer"
			>
				<Check class="size-3.5" />
			</button>
			<button
				type="button"
				aria-label={t('cancel')}
				onclick={() => {
					editingSpaceId = null;
					editingSpaceTitle = '';
				}}
				class="inline-flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
			>
				<X class="size-3.5" />
			</button>
		</form>
	{:else}
		<div
			class={cn(
				'group/space flex items-center gap-1 rounded-lg px-1.5 transition-colors hover:bg-accent',
				uiStore.activeSpaceId === space.id && 'bg-accent/60 font-medium'
			)}
		>
			<button
				type="button"
				role="menuitem"
				onclick={() => {
					void plannerStore.setActiveSpace(space.id);
					onClose?.();
				}}
				class="flex min-w-0 flex-1 items-center justify-between gap-2 py-1.5 pl-1 text-left text-xs cursor-pointer"
			>
				<span class="truncate">{space.title}</span>
				{#if uiStore.activeSpaceId === space.id}
					<Check class="size-3.5 shrink-0 text-primary" />
				{/if}
			</button>
			<div class="flex shrink-0 items-center gap-0.5 sm:hidden sm:group-hover/space:flex sm:group-focus-within/space:flex">
				<button
					type="button"
					title={t('renameSpace')}
					aria-label={t('renameSpace')}
					onclick={() => startEditSpace(space)}
					class="inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-background/80 hover:text-foreground cursor-pointer"
				>
					<Pencil class="size-3" />
				</button>
				<button
					type="button"
					title={t('archiveSpace')}
					aria-label={t('archiveSpace')}
					onclick={() => {
						void plannerStore.archiveSpace(space.id);
						onClose?.();
					}}
					class="inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-background/80 hover:text-foreground cursor-pointer"
				>
					<Archive class="size-3" />
				</button>
				<button
					type="button"
					title={t('deleteSpace')}
					aria-label={t('deleteSpace')}
					onclick={() => {
						uiStore.requestDeleteSpace(space.id);
						onClose?.();
					}}
					class="inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-destructive/15 hover:text-destructive cursor-pointer"
				>
					<Trash2 class="size-3" />
				</button>
			</div>
		</div>
	{/if}
{/each}

<div class="my-1 border-t border-border/60"></div>

{#if creatingSpace}
	<form onsubmit={(e) => void handleCreateSpace(e)} class="flex items-center gap-1 px-1 py-0.5">
		<input
			type="text"
			bind:value={newSpaceTitle}
			placeholder={t('newSpacePlaceholder')}
			use:focusOnMount
			onkeydown={(e) => {
				if (e.key === 'Escape') {
					e.stopPropagation();
					creatingSpace = false;
					newSpaceTitle = '';
				}
			}}
			class="h-7 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs outline-none focus:border-foreground/45"
		/>
		<button
			type="submit"
			aria-label={t('saveSpace')}
			class="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-secondary text-secondary-foreground hover:bg-secondary/80 cursor-pointer"
		>
			<Check class="size-3.5" />
		</button>
		<button
			type="button"
			aria-label={t('cancel')}
			onclick={() => {
				creatingSpace = false;
				newSpaceTitle = '';
			}}
			class="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
		>
			<X class="size-3.5" />
		</button>
	</form>
{:else}
	<button
		type="button"
		onclick={() => {
			editingSpaceId = null;
			creatingSpace = true;
			newSpaceTitle = '';
		}}
		class="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer"
	>
		<Plus class="size-3.5" />
		<span>{t('newSpaceButton')}</span>
	</button>
{/if}
