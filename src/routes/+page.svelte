<script lang="ts">
	import CalendarDays from 'lucide-svelte/icons/calendar-days';
	import ChevronLeft from 'lucide-svelte/icons/chevron-left';
	import ChevronRight from 'lucide-svelte/icons/chevron-right';
	import Columns3 from 'lucide-svelte/icons/columns-3';
	import LayoutPanelTop from 'lucide-svelte/icons/layout-panel-top';
	import ListTodo from 'lucide-svelte/icons/list-todo';
	import Moon from 'lucide-svelte/icons/moon';
	import Sun from 'lucide-svelte/icons/sun';
	import { Button } from '$lib/components/ui/button';
	import WeekPanel from '$lib/components/week/WeekPanel.svelte';
	import ListsPanel from '$lib/components/lists/ListsPanel.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
</script>

<div class="flex h-dvh flex-col overflow-hidden bg-background">
	<header class="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-3 sm:px-4">
		<div class="flex items-center gap-1.5">
			<span class="mr-2 text-sm font-semibold tracking-tight">WeekToDo</span>
			<Button variant="ghost" size="icon" aria-label="Semana anterior">
				<ChevronLeft class="size-4" />
			</Button>
			<Button variant="ghost" size="icon" aria-label="Semana siguiente">
				<ChevronRight class="size-4" />
			</Button>
			<Button variant="outline" size="sm" class="hidden sm:inline-flex">Hoy</Button>
			<span class="ml-1 text-xs font-medium text-muted-foreground hidden md:inline">
				Nov 30 – Dic 6, 2026
			</span>
		</div>

		<div class="flex items-center gap-2">
			<div class="inline-flex rounded-md border bg-muted/40 p-0.5">
				<Button
					variant={uiStore.weekViewMode === 'list' ? 'secondary' : 'ghost'}
					size="sm"
					class="h-7 px-2.5 text-xs"
					onclick={() => uiStore.setWeekViewMode('list')}
				>
					<ListTodo class="size-3.5" />
					<span class="hidden sm:inline">Lista</span>
				</Button>
				<Button
					variant={uiStore.weekViewMode === 'blocks' ? 'secondary' : 'ghost'}
					size="sm"
					class="h-7 px-2.5 text-xs"
					onclick={() => uiStore.setWeekViewMode('blocks')}
				>
					<Columns3 class="size-3.5" />
					<span class="hidden sm:inline">Bloques</span>
				</Button>
			</div>

			<div class="hidden sm:inline-flex rounded-md border bg-muted/40 p-0.5">
				<Button
					variant={uiStore.layoutMode === 'week' ? 'secondary' : 'ghost'}
					size="sm"
					class="h-7 px-2 text-xs"
					onclick={() => uiStore.setLayoutMode('week')}
				>
					<CalendarDays class="size-3.5" />
					Semana
				</Button>
				<Button
					variant={uiStore.layoutMode === 'split' ? 'secondary' : 'ghost'}
					size="sm"
					class="h-7 px-2 text-xs"
					onclick={() => uiStore.setLayoutMode('split')}
				>
					<LayoutPanelTop class="size-3.5" />
					Dividida
				</Button>
				<Button
					variant={uiStore.layoutMode === 'lists' ? 'secondary' : 'ghost'}
					size="sm"
					class="h-7 px-2 text-xs"
					onclick={() => uiStore.setLayoutMode('lists')}
				>
					Listas
				</Button>
			</div>

			<Button
				variant="ghost"
				size="icon"
				aria-label="Cambiar tema"
				onclick={() => uiStore.toggleDarkMode()}
			>
				{#if uiStore.darkMode}
					<Sun class="size-4" />
				{:else}
					<Moon class="size-4" />
				{/if}
			</Button>
		</div>
	</header>

	<main class="flex min-h-0 flex-1 flex-col">
		{#if uiStore.layoutMode === 'week'}
			<div class="min-h-0 flex-1">
				<WeekPanel mode={uiStore.weekViewMode} />
			</div>
		{:else if uiStore.layoutMode === 'lists'}
			<div class="min-h-0 flex-1">
				<ListsPanel />
			</div>
		{:else}
			<div class="min-h-0 flex-[1.2] border-b">
				<WeekPanel mode={uiStore.weekViewMode} />
			</div>
			<div class="min-h-0 flex-1">
				<ListsPanel />
			</div>
		{/if}
	</main>
</div>
