<script lang="ts">
	import CalendarDays from 'lucide-svelte/icons/calendar-days';
	import ChevronLeft from 'lucide-svelte/icons/chevron-left';
	import ChevronRight from 'lucide-svelte/icons/chevron-right';
	import Columns3 from 'lucide-svelte/icons/columns-3';
	import LayoutPanelTop from 'lucide-svelte/icons/layout-panel-top';
	import ListChecks from 'lucide-svelte/icons/list-checks';
	import ListTodo from 'lucide-svelte/icons/list-todo';
	import Moon from 'lucide-svelte/icons/moon';
	import RotateCcw from 'lucide-svelte/icons/rotate-ccw';
	import Sun from 'lucide-svelte/icons/sun';
	import { onMount } from 'svelte';
	import { Button } from '$lib/components/ui/button';
	import ListsPanel from '$lib/components/lists/ListsPanel.svelte';
	import TaskDetailSheet from '$lib/components/tasks/TaskDetailSheet.svelte';
	import WeekPanel from '$lib/components/week/WeekPanel.svelte';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';

	onMount(() => {
		void plannerStore.init();
	});
</script>

<div class="flex h-dvh flex-col overflow-hidden bg-background">
	<header class="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-3 sm:px-4">
		<div class="flex items-center gap-1.5">
			<span class="mr-2 text-sm font-semibold tracking-tight">WeekToDo</span>
			<Button
				variant="ghost"
				size="icon"
				aria-label="Semana anterior"
				onclick={() => void plannerStore.prevWeek()}
			>
				<ChevronLeft class="size-4" />
			</Button>
			<Button
				variant="ghost"
				size="icon"
				aria-label="Semana siguiente"
				onclick={() => void plannerStore.nextWeek()}
			>
				<ChevronRight class="size-4" />
			</Button>
			<Button
				variant="outline"
				size="sm"
				class="hidden sm:inline-flex"
				onclick={() => void plannerStore.goToToday()}
			>
				Hoy
			</Button>
			<span class="ml-1 hidden text-xs font-medium text-muted-foreground md:inline">
				{plannerStore.weekRangeLabel}
			</span>
		</div>

		<div class="flex items-center gap-1.5 sm:gap-2">
			{#if plannerStore.overdueCount > 0}
				<Button
					variant="outline"
					size="sm"
					class="h-7 px-2 text-xs"
					title="Mover tareas pendientes de días anteriores a Hoy"
					onclick={() => void plannerStore.rolloverOverdue()}
				>
					<RotateCcw class="size-3" />
					<span>{plannerStore.overdueCount}</span>
					<span class="hidden md:inline">a Hoy</span>
				</Button>
			{/if}

			<Button
				variant={uiStore.autoRollover ? 'secondary' : 'ghost'}
				size="sm"
				class="hidden h-7 px-2 text-xs lg:inline-flex"
				title="Mover automáticamente tareas atrasadas a Hoy al iniciar"
				onclick={() => uiStore.toggleAutoRollover()}
			>
				<RotateCcw class="size-3" />
				Auto-rollover
			</Button>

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

			<div class="hidden rounded-md border bg-muted/40 p-0.5 sm:inline-flex">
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

	{#if plannerStore.error}
		<div class="flex items-center justify-between border-b bg-destructive/10 px-4 py-1.5 text-xs text-destructive">
			<span>{plannerStore.error}</span>
			<button
				type="button"
				class="underline cursor-pointer"
				onclick={() => (plannerStore.error = null)}
			>
				Cerrar
			</button>
		</div>
	{/if}

	<!-- Desktop: 3 modos de layout -->
	<main class="hidden min-h-0 flex-1 flex-col sm:flex">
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

	<!-- Mobile: pestaña única + barra inferior -->
	<main class="flex min-h-0 flex-1 flex-col sm:hidden">
		{#if uiStore.mobileTab === 'week'}
			<div class="min-h-0 flex-1">
				<WeekPanel mode={uiStore.weekViewMode} />
			</div>
		{:else}
			<div class="min-h-0 flex-1">
				<ListsPanel />
			</div>
		{/if}
	</main>

	<nav class="flex h-12 shrink-0 items-center justify-around border-t bg-background sm:hidden">
		<Button
			variant={uiStore.mobileTab === 'week' ? 'secondary' : 'ghost'}
			size="sm"
			class="mx-2 flex-1"
			onclick={() => uiStore.setMobileTab('week')}
		>
			<CalendarDays class="size-4" />
			Semana
		</Button>
		<Button
			variant={uiStore.mobileTab === 'lists' ? 'secondary' : 'ghost'}
			size="sm"
			class="mx-2 flex-1"
			onclick={() => uiStore.setMobileTab('lists')}
		>
			<ListChecks class="size-4" />
			Listas
		</Button>
	</nav>

	<TaskDetailSheet />
</div>
