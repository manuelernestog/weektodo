<script lang="ts">
	import type { WeekViewMode } from '$lib/domain/types';
	import TaskItem from '$lib/components/tasks/TaskItem.svelte';

	interface Props {
		mode: WeekViewMode;
	}

	let { mode }: Props = $props();

	const days = [
		{ key: 'mon', label: 'Lun 30', isToday: true },
		{ key: 'tue', label: 'Mar 1', isToday: false },
		{ key: 'wed', label: 'Mié 2', isToday: false },
		{ key: 'thu', label: 'Jue 3', isToday: false },
		{ key: 'fri', label: 'Vie 4', isToday: false },
		{ key: 'sat', label: 'Sáb 5', isToday: false },
		{ key: 'sun', label: 'Dom 6', isToday: false }
	];

	const hours = ['08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00'];
</script>

<section class="flex h-full min-h-0 flex-col bg-background">
	{#if mode === 'list'}
		<div class="grid flex-1 min-h-0 grid-cols-1 divide-y overflow-auto md:grid-cols-7 md:divide-x md:divide-y-0">
			{#each days as day (day.key)}
				<div class="flex min-h-[180px] flex-col p-2.5">
					<header class="mb-2 flex items-center justify-between px-1">
						<span
							class={day.isToday
								? 'text-xs font-semibold text-primary'
								: 'text-xs font-medium text-muted-foreground'}
						>
							{day.label}
						</span>
						{#if day.isToday}
							<span class="size-1.5 rounded-full bg-primary"></span>
						{/if}
					</header>

					<div class="flex-1 space-y-1">
						{#if day.key === 'mon'}
							<TaskItem
								title="WeekToDo v3"
								timeBadge="09:00–11:00"
								linkedLabel="🗂 3/7"
							/>
							<TaskItem title="Configurar SQLite local" timeBadge="11:30" />
						{:else if day.key === 'wed'}
							<TaskItem title="Diseño vista bloques" />
						{/if}
					</div>
				</div>
			{/each}
		</div>
	{:else}
		<div class="flex flex-1 min-h-0 flex-col overflow-auto">
			<div class="grid min-w-[780px] grid-cols-[56px_repeat(7,minmax(0,1fr))] border-b bg-muted/30">
				<div class="px-2 py-1.5 text-[11px] text-muted-foreground">Sin hora</div>
				{#each days as day (day.key)}
					<div class="border-l px-2 py-1.5">
						<div class="mb-1 text-xs font-medium {day.isToday ? 'text-primary font-semibold' : 'text-muted-foreground'}">
							{day.label}
						</div>
						{#if day.key === 'wed'}
							<div class="truncate rounded border bg-card px-1.5 py-0.5 text-[11px]">
								Diseño vista bloques
							</div>
						{/if}
					</div>
				{/each}
			</div>

			<div class="grid min-w-[780px] flex-1 grid-cols-[56px_repeat(7,minmax(0,1fr))]">
				<div class="divide-y border-r bg-muted/10">
					{#each hours as hour (hour)}
						<div class="h-12 px-2 py-1 text-right font-mono text-[11px] text-muted-foreground">
							{hour}
						</div>
					{/each}
				</div>
				{#each days as day (day.key)}
					<div class="relative divide-y border-r last:border-r-0">
						{#each hours as hour (hour)}
							<div class="h-12"></div>
						{/each}
						{#if day.key === 'mon'}
							<div
								class="absolute inset-x-1 top-12 h-24 rounded-md border bg-card p-1.5 shadow-xs"
							>
								<div class="flex items-center justify-between text-xs font-medium">
									<span class="truncate">🗂 WeekToDo v3</span>
									<span class="text-[11px] text-muted-foreground">3/7</span>
								</div>
								<div class="mt-0.5 font-mono text-[11px] text-muted-foreground">09:00–11:00</div>
							</div>
						{/if}
					</div>
				{/each}
			</div>
		</div>
	{/if}
</section>
