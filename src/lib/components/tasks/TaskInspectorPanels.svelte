<script lang="ts">
	import ArrowLeft from 'lucide-svelte/icons/arrow-left';
	import Check from 'lucide-svelte/icons/check';
	import ChevronRight from 'lucide-svelte/icons/chevron-right';
	import Kanban from 'lucide-svelte/icons/kanban';
	import List from 'lucide-svelte/icons/list';
	import Minus from 'lucide-svelte/icons/minus';
	import Plus from 'lucide-svelte/icons/plus';
	import {
		Select,
		SelectContent,
		SelectItem,
		SelectTrigger
	} from '$lib/components/ui/select';
	import { TASK_COLORS } from '$lib/domain/colors';
	import { formatMinutes, formatMinutes24Input, parseDateKey } from '$lib/domain/dates';
	import {
		computeReminderEpochMs,
		ensureNotificationPermission
	} from '$lib/domain/notifications';
	import { buildRRule, parseRRule, WEEKDAY_TINY } from '$lib/domain/recurrence';
	import type { RecurrenceRule, Task } from '$lib/domain/types';
	import { i18n, t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { DEFAULT_SPACE_VALUE, uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';

	export type TaskInspectorPanel = 'time' | 'color' | 'link' | 'reminder' | 'repeat';

	interface Props {
		task: Task;
		isRoot: boolean;
		activePanel: TaskInspectorPanel | null;
		activeRule: RecurrenceRule | null;
		editScope: 'single' | 'future' | 'all';
		draftStartTime: string;
		onClosePanel: () => void;
	}

	let {
		task,
		isRoot,
		activePanel,
		activeRule,
		editScope,
		draftStartTime,
		onClosePanel
	}: Props = $props();

	const DURATION_PRESETS = [
		{ mins: 30, labelKey: 'duration30m' },
		{ mins: 60, labelKey: 'duration1h' },
		{ mins: 90, labelKey: 'duration90m' },
		{ mins: 120, labelKey: 'duration2h' }
	] as const;

	const WEEKDAY_CHIPS = [
		{ day: 1, es: 'L', en: 'M' },
		{ day: 2, es: 'M', en: 'T' },
		{ day: 3, es: 'X', en: 'W' },
		{ day: 4, es: 'J', en: 'T' },
		{ day: 5, es: 'V', en: 'F' },
		{ day: 6, es: 'S', en: 'S' },
		{ day: 0, es: 'D', en: 'S' }
	];

	const menuRowClass =
		'flex w-full min-h-11 sm:min-h-8 items-center justify-between gap-2 rounded-lg px-2.5 py-2 sm:py-1.5 text-left text-xs font-medium transition-colors cursor-pointer';
	const destructiveRowClass =
		'flex w-full min-h-11 sm:min-h-8 items-center rounded-lg px-2.5 py-2 sm:py-1.5 text-left text-xs font-medium text-destructive transition-colors hover:bg-destructive/10 cursor-pointer';

	let repeatSubview = $state<'presets' | 'custom'>('presets');
	let customHoursInput = $state('0');
	let customMinutesInput = $state('0');
	let selectedLinkSpaceValue = $state<string>(DEFAULT_SPACE_VALUE);
	let customColorInputEl = $state<HTMLInputElement | null>(null);
	let lastPanelKey = '';

	function syncCustomDurationInputs(durationMinutes: number | null) {
		if (!durationMinutes || durationMinutes <= 0) {
			customHoursInput = '0';
			customMinutesInput = '0';
			return;
		}
		customHoursInput = String(Math.floor(durationMinutes / 60));
		customMinutesInput = String(durationMinutes % 60);
	}

	$effect(() => {
		const key = `${task.id}:${activePanel ?? ''}`;
		if (key !== lastPanelKey) {
			lastPanelKey = key;
			repeatSubview = 'presets';
			syncCustomDurationInputs(task.durationMinutes);
			if (task.linkedSpaceId) {
				selectedLinkSpaceValue = task.linkedSpaceId;
			} else if (task.linkedListId) {
				const linkedList = plannerStore.allLists.find((l) => l.id === task.linkedListId);
				selectedLinkSpaceValue = linkedList?.spaceId ?? DEFAULT_SPACE_VALUE;
			} else {
				selectedLinkSpaceValue = uiStore.activeSpaceId ?? DEFAULT_SPACE_VALUE;
			}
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
	const reminderMinuteOfDay = $derived.by(() => {
		if (task.reminderAt === null) return null;
		const d = new Date(task.reminderAt);
		return d.getHours() * 60 + d.getMinutes();
	});
	const reminderTimeInput = $derived(
		reminderMinuteOfDay !== null ? formatMinutes24Input(reminderMinuteOfDay) : ''
	);
	const startTimeFormatted = $derived(
		task.startMinute !== null ? formatMinutes(task.startMinute, uiStore.timeFormat) : ''
	);

	const hasMultipleSpaces = $derived(plannerStore.spaces.length > 0);
	const targetLinkSpaceId = $derived(
		hasMultipleSpaces && selectedLinkSpaceValue !== DEFAULT_SPACE_VALUE
			? selectedLinkSpaceValue
			: null
	);
	const selectedLinkSpaceLabel = $derived(
		targetLinkSpaceId === null
			? t('principalSpace')
			: (plannerStore.spaces.find((s) => s.id === targetLinkSpaceId)?.title ?? t('principalSpace'))
	);
	const listsForLinkSpace = $derived(
		plannerStore.allLists.filter((l) => (l.spaceId ?? null) === targetLinkSpaceId)
	);
	const displayColorHex = $derived((task.color ?? '#3b82f6').toUpperCase());

	async function setStartTime(timeStr: string) {
		if (!task.scheduledDate) return;
		if (!timeStr) {
			await plannerStore.updateTask(task.id, { startMinute: null }, editScope);
			return;
		}
		const [hh, mm] = timeStr.split(':').map(Number);
		if (Number.isNaN(hh) || Number.isNaN(mm)) return;
		const startMinute = hh * 60 + mm;
		const durationMinutes = task.durationMinutes ?? 60;
		await plannerStore.updateTask(task.id, { startMinute, durationMinutes }, editScope);
	}

	async function setDuration(minutes: number | null) {
		if (minutes === null) {
			onClosePanel();
			await plannerStore.updateTask(
				task.id,
				{ startMinute: null, durationMinutes: null },
				editScope
			);
			return;
		}
		syncCustomDurationInputs(minutes);
		onClosePanel();
		await plannerStore.updateTask(task.id, { durationMinutes: minutes }, editScope);
	}

	async function commitCustomDuration() {
		const rawHours = Math.trunc(Number(customHoursInput));
		const rawMinutes = Math.trunc(Number(customMinutesInput));
		const hours = Number.isFinite(rawHours) ? Math.max(0, Math.min(24, rawHours)) : 0;
		const minutes = Number.isFinite(rawMinutes) ? Math.max(0, Math.min(59, rawMinutes)) : 0;
		const total = hours * 60 + minutes;
		if (total < 1) {
			syncCustomDurationInputs(task.durationMinutes);
			return;
		}
		const clamped = Math.min(1440, total);
		syncCustomDurationInputs(clamped);
		await plannerStore.updateTask(task.id, { durationMinutes: clamped }, editScope);
	}

	async function setReminderByMinute(minuteOfDay: number, closeAfter = true) {
		if (!task.scheduledDate) return;
		void ensureNotificationPermission();
		const reminderAt = computeReminderEpochMs(task.scheduledDate, minuteOfDay);
		if (closeAfter) onClosePanel();
		await plannerStore.updateTask(task.id, { reminderAt });
	}

	async function setReminderFromInput(timeStr: string) {
		if (!task.scheduledDate) return;
		if (!timeStr) {
			await plannerStore.updateTask(task.id, { reminderAt: null });
			return;
		}
		const [hh, mm] = timeStr.split(':').map(Number);
		if (Number.isNaN(hh) || Number.isNaN(mm)) return;
		await setReminderByMinute(hh * 60 + mm, false);
	}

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

{#if activePanel === 'time' && isRoot}
	<div class="space-y-1">
		{#if task.scheduledDate}
			<div class="flex min-h-11 sm:min-h-8 items-center justify-between gap-2 px-2.5 py-1.5">
				<span class="text-xs font-medium text-muted-foreground">{t('startTimeLabel')}</span>
				<input
					type="time"
					value={draftStartTime}
					onchange={(e) => void setStartTime((e.currentTarget as HTMLInputElement).value)}
					class="h-7 rounded-md border border-input bg-background px-2 font-mono text-xs outline-none focus:border-foreground/45"
				/>
			</div>
			<div class="border-t border-border/60"></div>
		{/if}

		{#each DURATION_PRESETS as preset (preset.mins)}
			{@const isSelected = task.durationMinutes === preset.mins}
			<button
				type="button"
				onclick={() => void setDuration(preset.mins)}
				class={cn(
					menuRowClass,
					isSelected ? 'bg-secondary text-foreground' : 'text-foreground/85 hover:bg-accent'
				)}
			>
				<span>{t(preset.labelKey)}</span>
				{#if isSelected}
					<Check class="size-3.5 shrink-0" />
				{/if}
			</button>
		{/each}

		<div class="border-t border-border/60"></div>

		<div class="flex min-h-11 sm:min-h-8 items-center justify-between gap-2 px-2.5 py-1.5">
			<span class="text-xs font-medium text-muted-foreground">{t('custom')}</span>
			<div class="flex items-center gap-1.5">
				<div class="flex items-center gap-1">
					<input
						type="number"
						min="0"
						max="24"
						inputmode="numeric"
						aria-label="h"
						bind:value={customHoursInput}
						onblur={() => void commitCustomDuration()}
						onkeydown={(e) => {
							if (e.key === 'Enter') {
								e.preventDefault();
								void commitCustomDuration();
								onClosePanel();
							}
						}}
						class="h-7 w-11 rounded-md border border-input bg-background px-1.5 text-center font-mono text-xs outline-none [appearance:textfield] focus:border-foreground/45 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
					/>
					<span class="text-[11px] text-muted-foreground">h</span>
				</div>
				<div class="flex items-center gap-1">
					<input
						type="number"
						min="0"
						max="59"
						inputmode="numeric"
						aria-label="m"
						bind:value={customMinutesInput}
						onblur={() => void commitCustomDuration()}
						onkeydown={(e) => {
							if (e.key === 'Enter') {
								e.preventDefault();
								void commitCustomDuration();
								onClosePanel();
							}
						}}
						class="h-7 w-11 rounded-md border border-input bg-background px-1.5 text-center font-mono text-xs outline-none [appearance:textfield] focus:border-foreground/45 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
					/>
					<span class="text-[11px] text-muted-foreground">m</span>
				</div>
			</div>
		</div>

		{#if task.startMinute !== null || task.durationMinutes !== null}
			<div class="border-t border-border/60 pt-1">
				<button type="button" onclick={() => void setDuration(null)} class={destructiveRowClass}>
					{t('removeSchedule')}
				</button>
			</div>
		{/if}
	</div>
{:else if activePanel === 'reminder' && isRoot && task.scheduledDate}
	<div class="space-y-1">
		{#if task.startMinute !== null}
			{@const startMin = task.startMinute}
			{@const presets = [
				{ mins: startMin, label: `${t('reminderAtTime')} (${startTimeFormatted})` },
				{ mins: Math.max(0, startMin - 10), label: t('reminder10mBefore') },
				{ mins: Math.max(0, startMin - 30), label: t('reminder30mBefore') }
			]}
			{#each presets as preset (preset.label)}
				{@const isSelected = reminderMinuteOfDay === preset.mins}
				<button
					type="button"
					onclick={() => void setReminderByMinute(preset.mins)}
					class={cn(
						menuRowClass,
						isSelected ? 'bg-secondary text-foreground' : 'text-foreground/85 hover:bg-accent'
					)}
				>
					<span>{preset.label}</span>
					{#if isSelected}
						<Check class="size-3.5 shrink-0" />
					{/if}
				</button>
			{/each}
			<div class="border-t border-border/60"></div>
		{/if}

		<div class="flex min-h-11 sm:min-h-8 items-center justify-between gap-2 px-2.5 py-1.5">
			<span class="text-xs font-medium text-muted-foreground">{t('fixedTimeLabel')}</span>
			<input
				type="time"
				value={reminderTimeInput}
				onchange={(e) => void setReminderFromInput((e.currentTarget as HTMLInputElement).value)}
				class="h-7 rounded-md border border-input bg-background px-2 font-mono text-xs outline-none focus:border-foreground/45"
			/>
		</div>

		{#if task.reminderAt !== null}
			<div class="border-t border-border/60 pt-1">
				<button
					type="button"
					onclick={() => {
						onClosePanel();
						void plannerStore.updateTask(task.id, { reminderAt: null });
					}}
					class={destructiveRowClass}
				>
					{t('removeReminder')}
				</button>
			</div>
		{/if}
	</div>
{:else if activePanel === 'repeat' && isRoot && task.scheduledDate}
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
{:else if activePanel === 'link' && isRoot && task.scheduledDate}
	<div class="space-y-2">
		{#if hasMultipleSpaces}
			<Select
				type="single"
				value={selectedLinkSpaceValue}
				onValueChange={(val) => {
					if (val) selectedLinkSpaceValue = val;
				}}
			>
				<SelectTrigger class="w-full rounded-lg">
					<span class="flex min-w-0 items-center gap-2">
						<Kanban class="size-3.5 shrink-0 text-muted-foreground" />
						<span class="truncate">{selectedLinkSpaceLabel}</span>
					</span>
				</SelectTrigger>
				<SelectContent class="z-[70] max-h-52 overflow-y-auto">
					<SelectItem value={DEFAULT_SPACE_VALUE}>{t('principalSpace')}</SelectItem>
					{#each plannerStore.spaces as space (space.id)}
						<SelectItem value={space.id}>{space.title}</SelectItem>
					{/each}
				</SelectContent>
			</Select>

			{#if targetLinkSpaceId !== null}
				{@const isBoardLinked = task.linkedSpaceId === targetLinkSpaceId}
				<button
					type="button"
					onclick={() => {
						onClosePanel();
						void plannerStore.linkTaskToSpace(task.id, targetLinkSpaceId, editScope);
					}}
					class={cn(
						menuRowClass,
						isBoardLinked ? 'bg-secondary text-foreground' : 'text-foreground/85 hover:bg-accent'
					)}
				>
					<span class="flex min-w-0 items-center gap-2">
						<Kanban class="size-3.5 shrink-0 text-muted-foreground" />
						<span class="truncate">{t('linkWholeBoard')}</span>
					</span>
					{#if isBoardLinked}
						<Check class="size-3.5 shrink-0" />
					{/if}
				</button>
			{/if}
		{/if}

		{#if listsForLinkSpace.length === 0}
			<p class="py-3 text-center text-xs text-muted-foreground">{t('noListsInSpace')}</p>
		{:else}
			<div class="max-h-48 space-y-0.5 overflow-y-auto">
				{#each listsForLinkSpace as list (list.id)}
					{@const isCurrent = task.linkedListId === list.id}
					<button
						type="button"
						onclick={() => {
							onClosePanel();
							void plannerStore.linkTaskToList(task.id, list.id, editScope);
						}}
						class={cn(
							menuRowClass,
							isCurrent ? 'bg-secondary text-foreground' : 'text-foreground/85 hover:bg-accent'
						)}
					>
						<span class="flex min-w-0 items-center gap-2">
							<List class="size-3.5 shrink-0 text-muted-foreground" />
							<span class="truncate">{list.title}</span>
						</span>
						{#if isCurrent}
							<Check class="size-3.5 shrink-0" />
						{/if}
					</button>
				{/each}
			</div>
		{/if}

		{#if task.linkedListId || task.linkedSpaceId}
			<div class="border-t border-border/60 pt-1">
				<button
					type="button"
					onclick={() => {
						onClosePanel();
						void plannerStore.linkTaskToList(task.id, null, editScope);
					}}
					class={destructiveRowClass}
				>
					{t('unlink')}
				</button>
			</div>
		{/if}
	</div>
{:else if activePanel === 'color'}
	<div class="space-y-3">
		<div class="grid grid-cols-5 gap-2.5 px-1 pt-0.5">
			{#each TASK_COLORS as preset (preset.id)}
				{@const isSelected = task.color?.toLowerCase() === preset.hex.toLowerCase()}
				<button
					type="button"
					title={preset.label}
					aria-label={preset.label}
					style="background-color: {preset.hex}"
					onclick={() => {
						onClosePanel();
						void plannerStore.updateTask(task.id, { color: preset.hex }, editScope);
					}}
					class={cn(
						'mx-auto flex size-10 sm:size-7 items-center justify-center rounded-full cursor-pointer transition-transform hover:scale-105',
						isSelected && 'ring-2 ring-foreground/60 ring-offset-2 ring-offset-background'
					)}
				>
					{#if isSelected}
						<Check class="size-3.5 text-white drop-shadow-xs" />
					{/if}
				</button>
			{/each}
		</div>

		<div class="border-t border-border/60"></div>

		<div class="flex items-center justify-between gap-2 px-1">
			<span class="text-xs font-medium text-muted-foreground">{t('custom')}</span>
			<button
				type="button"
				onclick={() => customColorInputEl?.click()}
				class="inline-flex h-7 items-center gap-1.5 rounded-full border border-border bg-background px-2.5 text-xs font-mono text-foreground/85 hover:bg-accent cursor-pointer"
			>
				<span
					class="size-3 rounded-full border border-black/10"
					style="background-color: {displayColorHex}"
				></span>
				<span>{displayColorHex}</span>
			</button>
			<input
				bind:this={customColorInputEl}
				type="color"
				value={displayColorHex}
				onchange={(e) => {
					const hex = (e.currentTarget as HTMLInputElement).value;
					void plannerStore.updateTask(task.id, { color: hex }, editScope);
				}}
				class="sr-only"
				tabindex="-1"
				aria-hidden="true"
			/>
		</div>

		{#if task.color !== null}
			<div class="border-t border-border/60 pt-1">
				<button
					type="button"
					onclick={() => {
						onClosePanel();
						void plannerStore.updateTask(task.id, { color: null }, editScope);
					}}
					class={destructiveRowClass}
				>
					{t('noColor')}
				</button>
			</div>
		{/if}
	</div>
{/if}
