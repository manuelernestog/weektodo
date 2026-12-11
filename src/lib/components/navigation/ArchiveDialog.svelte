<script lang="ts">
	import { cubicIn, cubicOut } from 'svelte/easing';
	import { fade, fly } from 'svelte/transition';
	import Archive from 'lucide-svelte/icons/archive';
	import ArchiveRestore from 'lucide-svelte/icons/archive-restore';
	import Search from 'lucide-svelte/icons/search';
	import Trash2 from 'lucide-svelte/icons/trash-2';
	import X from 'lucide-svelte/icons/x';
	import { Button } from '$lib/components/ui/button';
	import { pushBackLayer } from '$lib/domain/back-navigation';
	import { t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';

	type ArchiveTab = 'lists' | 'spaces';
	let activeTab = $state<ArchiveTab>('lists');
	let searchQuery = $state('');

	$effect(() => {
		if (uiStore.archiveOpen) {
			void plannerStore.refreshArchive();
			return pushBackLayer('archive-dialog', () => uiStore.closeArchive());
		} else {
			searchQuery = '';
		}
	});

	const showSearch = $derived(
		activeTab === 'lists'
			? plannerStore.archivedLists.length > 8
			: plannerStore.archivedSpaces.length > 8
	);

	const normalizedQuery = $derived(searchQuery.trim().toLowerCase());

	const filteredLists = $derived.by(() => {
		if (!showSearch || !normalizedQuery) return plannerStore.archivedLists;
		return plannerStore.archivedLists.filter(
			(list) =>
				list.title.toLowerCase().includes(normalizedQuery) ||
				resolveSpaceName(list.spaceId).toLowerCase().includes(normalizedQuery)
		);
	});

	const filteredSpaces = $derived.by(() => {
		if (!showSearch || !normalizedQuery) return plannerStore.archivedSpaces;
		return plannerStore.archivedSpaces.filter((space) =>
			space.title.toLowerCase().includes(normalizedQuery)
		);
	});

	function handleWindowKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && uiStore.archiveOpen) {
			event.preventDefault();
			uiStore.closeArchive();
		}
	}

	function resolveSpaceName(spaceId: string | null): string {
		if (spaceId === null) return t('principalSpace');
		return (
			plannerStore.spaces.find((s) => s.id === spaceId)?.title ??
			plannerStore.archivedSpaces.find((s) => s.id === spaceId)?.title ??
			t('principalSpace')
		);
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if uiStore.archiveOpen}
	<div class="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
		<button
			type="button"
			aria-label={t('close')}
			onclick={() => uiStore.closeArchive()}
			in:fade={{ duration: uiStore.isMobile ? 200 : 110 }}
			out:fade={{ duration: uiStore.isMobile ? 170 : 90 }}
			class="fixed inset-0 bg-black/45 sm:bg-black/35 sm:backdrop-blur-[1px]"
		></button>

		<div
			role="dialog"
			aria-modal="true"
			aria-label={t('archiveTitle')}
			in:fly={{ y: uiStore.isMobile ? 320 : 0, duration: uiStore.isMobile ? 240 : 110, opacity: uiStore.isMobile ? 1 : 0, easing: cubicOut }}
			out:fly={{ y: uiStore.isMobile ? 320 : 0, duration: uiStore.isMobile ? 190 : 90, opacity: uiStore.isMobile ? 1 : 0, easing: cubicIn }}
			class="relative z-10 flex max-h-[84dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t bg-background shadow-2xl sm:h-[440px] sm:max-w-lg sm:rounded-xl sm:border"
		>
			<header class="flex shrink-0 items-center justify-between border-b px-4 py-3 sm:px-5">
				<div class="flex items-center gap-2">
					<Archive class="size-4 text-muted-foreground" />
					<h2 class="text-sm font-semibold">{t('archiveTitle')}</h2>
				</div>
				<Button
					variant="ghost"
					size="icon"
					class="size-8"
					aria-label={t('close')}
					onclick={() => uiStore.closeArchive()}
				>
					<X class="size-4" />
				</Button>
			</header>

			<div class="flex shrink-0 gap-1 border-b bg-muted/20 px-4 py-2">
				<button
					type="button"
					onclick={() => {
						activeTab = 'lists';
						searchQuery = '';
					}}
					class={cn(
						'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
						activeTab === 'lists'
							? 'bg-background text-foreground shadow-xs'
							: 'text-muted-foreground hover:text-foreground'
					)}
				>
					<span>{t('archivedListsTab')}</span>
					<span class="font-mono text-[11px] text-muted-foreground tabular-nums">
						{plannerStore.archivedLists.length}
					</span>
				</button>
				<button
					type="button"
					onclick={() => {
						activeTab = 'spaces';
						searchQuery = '';
					}}
					class={cn(
						'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
						activeTab === 'spaces'
							? 'bg-background text-foreground shadow-xs'
							: 'text-muted-foreground hover:text-foreground'
					)}
				>
					<span>{t('archivedSpacesTab')}</span>
					<span class="font-mono text-[11px] text-muted-foreground tabular-nums">
						{plannerStore.archivedSpaces.length}
					</span>
				</button>
			</div>

			{#if showSearch}
				<div class="shrink-0 border-b bg-background px-4 py-2">
					<div class="flex h-8 items-center gap-2 rounded-lg border border-input bg-muted/30 px-2.5 transition-colors focus-within:border-foreground/45 focus-within:bg-background">
						<Search class="size-3.5 shrink-0 text-muted-foreground" />
						<input
							type="text"
							bind:value={searchQuery}
							placeholder={t('archiveSearchPlaceholder')}
							class="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground/75"
						/>
						{#if searchQuery.length > 0}
							<button
								type="button"
								aria-label={t('close')}
								onclick={() => (searchQuery = '')}
								class="inline-flex size-4 items-center justify-center rounded text-muted-foreground hover:text-foreground cursor-pointer"
							>
								<X class="size-3" />
							</button>
						{/if}
					</div>
				</div>
			{/if}

			<div class="hover-scrollbar min-h-0 flex-1 overflow-y-auto p-4">
				{#if activeTab === 'lists'}
					{#if plannerStore.archivedLists.length === 0}
						<div class="flex h-full min-h-40 flex-col items-center justify-center text-center text-xs text-muted-foreground">
							<Archive class="mb-2 size-6 opacity-35" />
							<p>{t('archiveEmptyLists')}</p>
						</div>
					{:else if filteredLists.length === 0}
						<div class="flex h-full min-h-40 flex-col items-center justify-center text-center text-xs text-muted-foreground">
							<Search class="mb-2 size-5 opacity-35" />
							<p>{t('archiveNoResults')}</p>
						</div>
					{:else}
						<div class="divide-y rounded-lg border bg-card">
							{#each filteredLists as list (list.id)}
								<div class="flex items-center justify-between gap-3 px-3.5 py-2.5">
									<div class="min-w-0 flex-1">
										<p class="truncate text-xs font-medium text-foreground">{list.title}</p>
										<p class="truncate text-[11px] text-muted-foreground">
											{resolveSpaceName(list.spaceId)}
										</p>
									</div>
									<div class="flex shrink-0 items-center gap-1">
										<Button
											variant="ghost"
											size="sm"
											class="h-7 gap-1 px-2 text-xs"
											onclick={() => void plannerStore.unarchiveList(list.id)}
										>
											<ArchiveRestore class="size-3.5" />
											<span>{t('restore')}</span>
										</Button>
										<Button
											variant="ghost"
											size="icon"
											class="size-7 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
											aria-label={t('deletePermanently')}
											title={t('deletePermanently')}
											onclick={() => void plannerStore.deleteArchivedList(list.id)}
										>
											<Trash2 class="size-3.5" />
										</Button>
									</div>
								</div>
							{/each}
						</div>
					{/if}
				{:else if plannerStore.archivedSpaces.length === 0}
					<div class="flex h-full min-h-40 flex-col items-center justify-center text-center text-xs text-muted-foreground">
						<Archive class="mb-2 size-6 opacity-35" />
						<p>{t('archiveEmptySpaces')}</p>
					</div>
				{:else if filteredSpaces.length === 0}
					<div class="flex h-full min-h-40 flex-col items-center justify-center text-center text-xs text-muted-foreground">
						<Search class="mb-2 size-5 opacity-35" />
						<p>{t('archiveNoResults')}</p>
					</div>
				{:else}
					<div class="divide-y rounded-lg border bg-card">
						{#each filteredSpaces as space (space.id)}
							<div class="flex items-center justify-between gap-3 px-3.5 py-2.5">
								<p class="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
									{space.title}
								</p>
								<div class="flex shrink-0 items-center gap-1">
									<Button
										variant="ghost"
										size="sm"
										class="h-7 gap-1 px-2 text-xs"
										onclick={() => void plannerStore.unarchiveSpace(space.id)}
									>
										<ArchiveRestore class="size-3.5" />
										<span>{t('restore')}</span>
									</Button>
									<Button
										variant="ghost"
										size="icon"
										class="size-7 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
										aria-label={t('deletePermanently')}
										title={t('deletePermanently')}
										onclick={() => void plannerStore.deleteArchivedSpace(space.id)}
									>
										<Trash2 class="size-3.5" />
									</Button>
								</div>
							</div>
						{/each}
					</div>
				{/if}
			</div>
		</div>
	</div>
{/if}
