<script lang="ts">
	import Plus from 'lucide-svelte/icons/plus';
	import { Button } from '$lib/components/ui/button';
	import { Select, SelectContent, SelectItem, SelectTrigger } from '$lib/components/ui/select';
	import TaskItem from '$lib/components/tasks/TaskItem.svelte';
	import {
		DEFAULT_SPACE_VALUE,
		NEW_SPACE_OPTION,
		uiStore
	} from '$lib/stores/ui.svelte';

	let selectedSpaceValue = $state<string>(DEFAULT_SPACE_VALUE);

	const selectedLabel = $derived.by(() => {
		if (selectedSpaceValue === DEFAULT_SPACE_VALUE) return 'Principal';
		const found = uiStore.spaces.find((s) => s.id === selectedSpaceValue);
		return found?.title ?? 'Principal';
	});

	function handleSpaceChange(value: string) {
		if (value === NEW_SPACE_OPTION) {
			// Placeholder Fase 0: en Fase 1 abrirá el diálogo de creación de espacio
			selectedSpaceValue = uiStore.activeSpaceId ?? DEFAULT_SPACE_VALUE;
			return;
		}
		selectedSpaceValue = value;
		uiStore.setActiveSpace(value === DEFAULT_SPACE_VALUE ? null : value);
	}
</script>

<section class="flex h-full min-h-0 flex-col bg-muted/15">
	<div class="flex items-center justify-between border-b px-4 py-2">
		<div class="flex items-center gap-2">
			<span class="text-xs font-medium text-muted-foreground">Espacio</span>
			<Select
				type="single"
				value={selectedSpaceValue}
				onValueChange={handleSpaceChange}
			>
				<SelectTrigger class="w-44">
					<span class="truncate">{selectedLabel}</span>
				</SelectTrigger>
				<SelectContent>
					<SelectItem value={DEFAULT_SPACE_VALUE} label="Principal" />
					{#each uiStore.spaces as space (space.id)}
						<SelectItem value={space.id} label={space.title} />
					{/each}
					<SelectItem value={NEW_SPACE_OPTION} label="+ Nuevo espacio" />
				</SelectContent>
			</Select>
		</div>

		<Button variant="ghost" size="sm">
			<Plus class="size-3.5" />
			Nueva lista
		</Button>
	</div>

	<div class="flex flex-1 gap-3 overflow-x-auto p-3">
		<article class="flex w-64 shrink-0 flex-col rounded-lg border bg-card p-3 shadow-xs">
			<header class="mb-2 flex items-center justify-between">
				<h3 class="text-sm font-medium">🗂 Backlog v3</h3>
				<span class="text-[11px] text-muted-foreground">3/7</span>
			</header>
			<div class="mb-2.5 h-1 w-full overflow-hidden rounded-full bg-secondary">
				<div class="h-full w-[43%] bg-primary/80"></div>
			</div>
			<div class="space-y-1">
				<TaskItem title="Diseñar migración SQLite" completed={true} />
				<TaskItem title="Capa de comandos Tool-First" />
				<TaskItem title="Motor RRULE básico" />
			</div>
		</article>

		<article class="flex w-64 shrink-0 flex-col rounded-lg border bg-card p-3 shadow-xs">
			<header class="mb-2 flex items-center justify-between">
				<h3 class="text-sm font-medium">🏠 Personal</h3>
				<span class="text-[11px] text-muted-foreground">1/3</span>
			</header>
			<div class="mb-2.5 h-1 w-full overflow-hidden rounded-full bg-secondary">
				<div class="h-full w-[33%] bg-primary/80"></div>
			</div>
			<div class="space-y-1">
				<TaskItem title="Comprar café" completed={true} />
				<TaskItem title="Llamar al dentista" />
			</div>
		</article>
	</div>
</section>
