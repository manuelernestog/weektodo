<script lang="ts">
	import { onMount } from 'svelte';
	import { Button } from '$lib/components/ui/button';
	import {
		Select,
		SelectContent,
		SelectItem,
		SelectTrigger
	} from '$lib/components/ui/select';
	import { Switch } from '$lib/components/ui/switch';
	import { isTauriRuntime } from '$lib/db';
	import { isAutostartEnabled, setAutostartEnabled } from '$lib/domain/autostart';
	import { formatHourLabel, getOrderedWeekdays } from '$lib/domain/dates';
	import { WEEKDAY_TINY } from '$lib/domain/recurrence';
	import { i18n, isSupportedLocale, LANGUAGE_OPTIONS, t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';

	const showAutostartOption = isTauriRuntime();

	let autostartEnabled = $state(false);
	let autostartBusy = $state(false);

	const activeLanguageLabel = $derived(
		LANGUAGE_OPTIONS.find((lang) => lang.id === i18n.locale)?.label ?? 'English'
	);
	const orderedWeekdays = $derived(getOrderedWeekdays(uiStore.weekStartsOn));
	const dayChips = $derived(WEEKDAY_TINY[i18n.locale]);

	onMount(() => {
		if (showAutostartOption) {
			void isAutostartEnabled().then((val) => {
				autostartEnabled = val;
			});
		}
	});

	async function handleAutostartToggle(enabled: boolean) {
		autostartBusy = true;
		try {
			autostartEnabled = await setAutostartEnabled(enabled);
		} finally {
			autostartBusy = false;
		}
	}
</script>

<div class="space-y-3">
	<h3 class="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
		{t('sectionGeneral')}
	</h3>
	<div class="divide-y rounded-lg border bg-card">
		<div class="flex items-center justify-between gap-3 p-3.5">
			<span class="text-xs font-medium">{t('language')}</span>
			<Select
				type="single"
				value={i18n.locale}
				onValueChange={(val) => {
					if (isSupportedLocale(val)) {
						i18n.setLocale(val);
					}
				}}
			>
				<SelectTrigger class="h-8 w-44 text-xs">
					<span>{activeLanguageLabel}</span>
				</SelectTrigger>
				<SelectContent class="z-[70]">
					{#each LANGUAGE_OPTIONS as lang (lang.id)}
						<SelectItem value={lang.id}>{lang.label}</SelectItem>
					{/each}
				</SelectContent>
			</Select>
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
				<Button
					variant={uiStore.weekStartsOn === 6 ? 'secondary' : 'ghost'}
					size="sm"
					class="h-7 px-2.5 text-xs"
					onclick={() => {
						uiStore.setWeekStartsOn(6);
						void plannerStore.refreshWeek();
					}}
				>
					{t('saturday')}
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

		<div class="flex flex-wrap items-center justify-between gap-3 p-3.5">
			<span class="text-xs font-medium">{t('visibleWeekdays')}</span>
			<div class="flex items-center gap-1">
				{#each orderedWeekdays as dayNum (dayNum)}
					{@const active = uiStore.visibleDays.includes(dayNum)}
					{@const isLastActive = active && uiStore.visibleDays.length <= 1}
					<button
						type="button"
						disabled={isLastActive}
						onclick={() => uiStore.toggleVisibleDay(dayNum)}
						class={cn(
							'flex size-7 items-center justify-center rounded-md border text-xs font-medium transition-colors',
							active
								? 'border-primary/40 bg-primary text-primary-foreground'
								: 'border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground',
							isLastActive ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'
						)}
					>
						{dayChips[dayNum]}
					</button>
				{/each}
			</div>
		</div>

		<div class="flex flex-wrap items-center justify-between gap-3 p-3.5">
			<span class="text-xs font-medium">{t('blocksTimeRange')}</span>
			<div class="flex items-center gap-2 text-xs">
				<label class="flex items-center gap-1.5 text-muted-foreground">
					<span>{t('startHour')}</span>
					<select
						value={uiStore.blockStartHour}
						onchange={(e) =>
							uiStore.setBlockStartHour(Number((e.currentTarget as HTMLSelectElement).value))}
						class="h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none focus:border-foreground/45"
					>
						{#each Array.from({ length: 23 }, (_, i) => i) as hour (hour)}
							<option value={hour}>{formatHourLabel(hour, uiStore.timeFormat)}</option>
						{/each}
					</select>
				</label>
				<label class="flex items-center gap-1.5 text-muted-foreground">
					<span>{t('endHour')}</span>
					<select
						value={uiStore.blockEndHour}
						onchange={(e) =>
							uiStore.setBlockEndHour(Number((e.currentTarget as HTMLSelectElement).value))}
						class="h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none focus:border-foreground/45"
					>
						{#each Array.from({ length: 23 }, (_, i) => i + 1) as hour (hour)}
							<option value={hour}>{formatHourLabel(hour, uiStore.timeFormat)}</option>
						{/each}
					</select>
				</label>
			</div>
		</div>
	</div>

	<div class="divide-y rounded-lg border bg-card">
		{#if showAutostartOption}
			<div class="flex items-start justify-between gap-3 p-3.5">
				<div class="space-y-0.5">
					<div class="text-xs font-medium">{t('launchAtStartup')}</div>
					<p class="text-[11px] text-muted-foreground">{t('launchAtStartupDesc')}</p>
				</div>
				<Switch
					checked={autostartEnabled}
					disabled={autostartBusy}
					onCheckedChange={(val) => void handleAutostartToggle(Boolean(val))}
				/>
			</div>
		{/if}

		<div class="flex items-start justify-between gap-3 p-3.5">
			<div class="space-y-0.5">
				<div class="text-xs font-medium">{t('errorReporting')}</div>
				<p class="text-[11px] text-muted-foreground">{t('errorReportingDesc')}</p>
			</div>
			<Switch
				checked={uiStore.errorReportingEnabled}
				onCheckedChange={(val) => uiStore.setErrorReportingEnabled(Boolean(val))}
			/>
		</div>
	</div>
</div>
