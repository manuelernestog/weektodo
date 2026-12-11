<script lang="ts">
	import ArrowLeft from 'lucide-svelte/icons/arrow-left';
	import Check from 'lucide-svelte/icons/check';
	import ChevronRight from 'lucide-svelte/icons/chevron-right';
	import Minus from 'lucide-svelte/icons/minus';
	import Plus from 'lucide-svelte/icons/plus';
	import { parseDateKey } from '$lib/domain/dates';
	import { buildRRule, parseRRule, WEEKDAY_TINY } from '$lib/domain/recurrence';
	import type { RecurrenceRule, Task } from '$lib/domain/types';
	import { i18n, t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { cn } from '$lib/utils';

	interface Props {
		task: Task;
		activeRule: RecurrenceRule | null;
		menuRowClass: string;
		destructiveRowClass: string;
		onClosePanel: () => void;
	}

	let { task, activeRule, menuRowClass, destructiveRowClass, onClosePanel }: Props = $props();

	const WEEKDAY_CHIPS = [
		{ day: 1 },
		{ day: 2 },
		{ day: 3 },
		{ day: 4 },
		{ day: 5 },
		{ day: 6 },
		{ day: 0 }
	];

	let repeatSubview = $state<'presets' | 'custom'>('presets');
	let lastTaskId = '';

	$effect(() => {
		if (task.id !== lastTaskId) {
			lastTaskId = task.id;
			repeatSubview = 'presets';
		}
	});

	const parsedRule = $derived(activeRule ? parseRRule(activeRule.rrule) : null);
	const isWeekdaysRule = $derived.by(() => {
		if (!parsedRule || parsedRule.freq !== 'WEEKLY') return false;
		const sorted = [...parsedRule.byDay].sort((a, b) => a - b);
		return (
			sorted.length === 5 &&
			sorted[0] === 1 &&
			sorted[1] === 2 &&
			sorted[2] === 3 &&
			sorted[3] === 4 &&
			sorted[4] === 5
		);
	});
	const repeatUnitLabel = $derived.by(() => {
		if (!parsedRule) return '';
		const plural = parsedRule.interval !== 1;
		switch (parsedRule.freq) {
			case 'DAILY':
				return t(plural ? 'repeatUnitDays' : 'repeatUnitDay');
			case 'WEEKLY':
				return t(plural ? 'repeatUnitWeeks' : 'repeatUnitWeek');
			case 'MONTHLY':
				return t(plural ? 'repeatUnitMonths' : 'repeatUnitMonth');
			case 'YEARLY':
				return t(plural ? 'repeatUnitYears' : 'repeatUnitYear');
		}
	});

	async function applyRecurrencePreset(
		preset: 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly',
		closeAfter = true
	) {
		const interval = parsedRule?.interval ?? 1;
		const endDate = activeRule?.endDate ?? null;
		let rrule: string;
		if (preset === 'daily') {
			rrule = buildRRule({ freq: 'DAILY', interval, byDay: [] });
		} else if (preset === 'weekdays') {
			rrule = buildRRule({ freq: 'WEEKLY', interval, byDay: [1, 2, 3, 4, 5] });
		} else if (preset === 'weekly') {
			const dow = task.scheduledDate ? parseDateKey(task.scheduledDate).getDay() : new Date().getDay();
			const existing =
				parsedRule?.freq === 'WEEKLY' && !isWeekdaysRule && parsedRule.byDay.length > 0
					? parsedRule.byDay
					: [dow];
			rrule = buildRRule({ freq: 'WEEKLY', interval, byDay: existing });
		} else if (preset === 'monthly') {
			rrule = buildRRule({ freq: 'MONTHLY', interval, byDay: [] });
		} else {
			rrule = buildRRule({ freq: 'YEARLY', interval, byDay: [] });
		}
		if (closeAfter) onClosePanel();
		await plannerStore.setTaskRecurrence(task.id, rrule, endDate);
	}

	async function openCustomRepeat() {
		if (!activeRule) {
			await applyRecurrencePreset('weekly', false);
		}
		repeatSubview = 'custom';
	}

	async function toggleWeeklyDay(dayNum: number) {
		const current = parsedRule?.freq === 'WEEKLY' ? [...parsedRule.byDay] : [];
		const exists = current.includes(dayNum);
		const next = exists ? current.filter((d) => d !== dayNum) : [...current, dayNum];
		if (next.length === 0) return;
		await plannerStore.setTaskRecurrence(
			task.id,
			buildRRule({ freq: 'WEEKLY', interval: parsedRule?.interval ?? 1, byDay: next }),
			activeRule?.endDate ?? null
		);
	}

	function clampRepeatInterval(value: number): number {
		if (!Number.isFinite(value) || value < 1) return 1;
		return Math.min(999, Math.trunc(value));
	}

	async function setRepeatInterval(nextInterval: number) {
		if (!parsedRule) return;
		const interval = clampRepeatInterval(nextInterval);
		if (interval === parsedRule.interval) return;
		await plannerStore.setTaskRecurrence(
			task.id,
			buildRRule({ ...parsedRule, interval }),
			activeRule?.endDate ?? null
		);
	}

	function handleIntervalInputChange(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const interval = clampRepeatInterval(Number(input.value));
		input.value = String(interval);
		void setRepeatInterval(interval);
	}

	async function setRepeatEndDate(endDate: string) {
		if (!activeRule) return;
		await plannerStore.setTaskRecurrence(task.id, activeRule.rrule, endDate || null);
	}
</script>

{#if repeatSubview === 'presets'}
	<div class="space-y-1">
		{#each [
			{ id: 'daily', labelKey: 'repeatDaily', active: parsedRule?.freq === 'DAILY' },
			{ id: 'weekdays', labelKey: 'repeatWeekdays', active: isWeekdaysRule },
			{
				id: 'weekly',
				labelKey: 'repeatWeekly',
				active: parsedRule?.freq === 'WEEKLY' && !isWeekdaysRule
			},
			{ id: 'monthly', labelKey: 'repeatMonthly', active: parsedRule?.freq === 'MONTHLY' },
			{ id: 'yearly', labelKey: 'repeatYearly', active: parsedRule?.freq === 'YEARLY' }
		] as const as preset (preset.id)}
			<button
				type="button"
				onclick={() => void applyRecurrencePreset(preset.id)}
				class={cn(
					menuRowClass,
					preset.active ? 'bg-secondary text-foreground' : 'text-foreground/85 hover:bg-accent'
				)}
			>
				<span>{t(preset.labelKey)}</span>
				{#if preset.active}
					<Check class="size-3.5 shrink-0" />
				{/if}
			</button>
		{/each}

		<div class="border-t border-border/60"></div>

		<button
			type="button"
			onclick={() => void openCustomRepeat()}
			class={cn(menuRowClass, 'text-foreground/85 hover:bg-accent')}
		>
			<span>{t('customize')}</span>
			<ChevronRight class="size-3.5 text-muted-foreground" />
		</button>

		{#if activeRule}
			<div class="border-t border-border/60 pt-1">
				<button
					type="button"
					onclick={() => {
						const ruleId = activeRule.id;
						onClosePanel();
						void plannerStore.deleteRecurrenceSeries(ruleId);
					}}
					class={destructiveRowClass}
				>
					{t('deleteSeries')}
				</button>
			</div>
		{/if}
	</div>
{:else}
	<div class="space-y-3">
		<div class="flex items-center justify-between border-b border-border/60 pb-2">
			<button
				type="button"
				onclick={() => (repeatSubview = 'presets')}
				class="inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
			>
				<ArrowLeft class="size-3.5" />
				<span>{t('repeat')}</span>
			</button>
			<button
				type="button"
				onclick={onClosePanel}
				class="rounded-md px-2 py-0.5 text-xs font-semibold text-foreground hover:bg-accent cursor-pointer"
			>
				{t('done')}
			</button>
		</div>

		{#if parsedRule}
			<div class="grid grid-cols-4 rounded-lg border bg-muted/40 p-0.5">
				{#each [
					{ preset: 'daily' as const, freq: 'DAILY' as const, labelKey: 'repeatUnitDay' as const },
					{ preset: 'weekly' as const, freq: 'WEEKLY' as const, labelKey: 'repeatUnitWeek' as const },
					{ preset: 'monthly' as const, freq: 'MONTHLY' as const, labelKey: 'repeatUnitMonth' as const },
					{ preset: 'yearly' as const, freq: 'YEARLY' as const, labelKey: 'repeatUnitYear' as const }
				] as item (item.freq)}
					<button
						type="button"
						onclick={() => void applyRecurrencePreset(item.preset, false)}
						class={cn(
							'rounded-md py-1 text-center text-xs font-medium capitalize transition-colors cursor-pointer',
							parsedRule.freq === item.freq
								? 'bg-background text-foreground shadow-xs'
								: 'text-muted-foreground hover:text-foreground'
						)}
					>
						{t(item.labelKey)}
					</button>
				{/each}
			</div>

			<div class="flex items-center justify-between gap-2 px-1">
				<span class="text-xs text-muted-foreground">{t('repeatEvery')}</span>
				<div class="flex items-center gap-2">
					<div class="inline-flex h-7 items-center overflow-hidden rounded-full border border-input bg-background">
						<button
							type="button"
							aria-label={t('repeatIntervalDecrease')}
							disabled={parsedRule.interval <= 1}
							onclick={() => void setRepeatInterval(parsedRule.interval - 1)}
							class="flex h-full w-7 items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
						>
							<Minus class="size-3" />
						</button>
						<input
							type="number"
							min="1"
							max="999"
							inputmode="numeric"
							value={parsedRule.interval}
							onchange={handleIntervalInputChange}
							aria-label={t('repeatEvery')}
							class="h-full w-8 bg-transparent text-center text-xs tabular-nums outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
						/>
						<button
							type="button"
							aria-label={t('repeatIntervalIncrease')}
							disabled={parsedRule.interval >= 999}
							onclick={() => void setRepeatInterval(parsedRule.interval + 1)}
							class="flex h-full w-7 items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
						>
							<Plus class="size-3" />
						</button>
					</div>
					<span class="text-xs text-muted-foreground">{repeatUnitLabel}</span>
				</div>
			</div>

			{#if parsedRule.freq === 'WEEKLY'}
				<div class="grid grid-cols-7 gap-1 px-1">
					{#each WEEKDAY_CHIPS as chip (chip.day)}
						{@const selected = parsedRule.byDay.includes(chip.day)}
						<button
							type="button"
							onclick={() => void toggleWeeklyDay(chip.day)}
							class={cn(
								'mx-auto flex size-8 sm:size-7 items-center justify-center rounded-full border text-xs font-medium transition-colors cursor-pointer',
								selected
									? 'border-primary bg-primary text-primary-foreground'
									: 'border-border bg-background text-muted-foreground hover:text-foreground'
							)}
						>
							{WEEKDAY_TINY[i18n.locale][chip.day]}
						</button>
					{/each}
				</div>
			{/if}

			{#if activeRule}
				<div class="flex items-center justify-between gap-2 px-1">
					<span class="text-xs text-muted-foreground">{t('repeatUntil')}</span>
					<input
						type="date"
						value={activeRule.endDate ?? ''}
						onchange={(e) => void setRepeatEndDate((e.currentTarget as HTMLInputElement).value)}
						class="h-7 rounded-md border border-input bg-background px-2 text-xs outline-none focus:border-foreground/45"
					/>
				</div>

				<div class="border-t border-border/60 pt-1">
					<button
						type="button"
						onclick={() => {
							const ruleId = activeRule.id;
							onClosePanel();
							void plannerStore.deleteRecurrenceSeries(ruleId);
						}}
						class={destructiveRowClass}
					>
						{t('deleteSeries')}
					</button>
				</div>
			{/if}
		{/if}
	</div>
{/if}
