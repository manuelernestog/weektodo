<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { i18n, t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
</script>

<div class="space-y-3">
	<h3 class="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
		{t('sectionGeneral')}
	</h3>
	<div class="divide-y rounded-lg border bg-card">
		<div class="flex items-center justify-between gap-3 p-3.5">
			<span class="text-xs font-medium">{t('language')}</span>
			<div class="inline-flex rounded-md border bg-muted/40 p-0.5">
				<Button
					variant={i18n.locale === 'es' ? 'secondary' : 'ghost'}
					size="sm"
					class="h-7 px-2.5 text-xs"
					onclick={() => i18n.setLocale('es')}
				>
					Español
				</Button>
				<Button
					variant={i18n.locale === 'en' ? 'secondary' : 'ghost'}
					size="sm"
					class="h-7 px-2.5 text-xs"
					onclick={() => i18n.setLocale('en')}
				>
					English
				</Button>
			</div>
		</div>

		<div class="flex items-center justify-between gap-3 p-3.5">
			<span class="text-xs font-medium">{t('weekStartsOn')}</span>
			<div class="inline-flex rounded-md border bg-muted/40 p-0.5">
				<Button
					variant={uiStore.weekStartsOn === 1 ? 'secondary' : 'ghost'}
					size="sm"
					class="h-7 px-2.5 text-xs"
					onclick={() => {
						uiStore.setWeekStartsOn(1);
						void plannerStore.refreshWeek();
					}}
				>
					{t('monday')}
				</Button>
				<Button
					variant={uiStore.weekStartsOn === 0 ? 'secondary' : 'ghost'}
					size="sm"
					class="h-7 px-2.5 text-xs"
					onclick={() => {
						uiStore.setWeekStartsOn(0);
						void plannerStore.refreshWeek();
					}}
				>
					{t('sunday')}
				</Button>
			</div>
		</div>

		<div class="flex items-center justify-between gap-3 p-3.5">
			<span class="text-xs font-medium">{t('timeFormat')}</span>
			<div class="inline-flex rounded-md border bg-muted/40 p-0.5">
				<Button
					variant={uiStore.timeFormat === '24h' ? 'secondary' : 'ghost'}
					size="sm"
					class="h-7 px-2.5 text-xs"
					onclick={() => uiStore.setTimeFormat('24h')}
				>
					24h
				</Button>
				<Button
					variant={uiStore.timeFormat === '12h' ? 'secondary' : 'ghost'}
					size="sm"
					class="h-7 px-2.5 text-xs"
					onclick={() => uiStore.setTimeFormat('12h')}
				>
					12h
				</Button>
			</div>
		</div>
	</div>
</div>
