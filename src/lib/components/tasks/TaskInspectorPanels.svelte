<script lang="ts">
	import Minus from 'lucide-svelte/icons/minus';
	import Plus from 'lucide-svelte/icons/plus';
	import { Button } from '$lib/components/ui/button';
	import { TASK_COLORS } from '$lib/domain/colors';
	import { formatMinutes24Input, parseDateKey, todayDateKey } from '$lib/domain/dates';
	import {
		computeReminderEpochMs,
		ensureNotificationPermission
	} from '$lib/domain/notifications';
	import {
		buildRRule,
		formatRecurrenceSummary,
		parseRRule
	} from '$lib/domain/recurrence';
	import type { RecurrenceRule, Task } from '$lib/domain/types';
	import { i18n, t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { cn } from '$lib/utils';

	export type TaskInspectorPanel = 'move' | 'time' | 'color' | 'link' | 'reminder' | 'repeat';

	interface Props {
		task: Task;
		isRoot: boolean;
		activePanel: TaskInspectorPanel | null;
		activeRule: RecurrenceRule | null;
		editScope: 'single' | 'future' | 'all';
		draftDate: string;
		draftStartTime: string;
		placement?: 'header' | 'inline';
		onClosePanel: () => void;
	}

	let {
		task,
		isRoot,
		activePanel,
		activeRule,
		editScope,
		draftDate,
		draftStartTime,
		placement = 'header',
		onClosePanel
	}: Props = $props();

	const panelContainerClass = $derived(
		placement === 'inline'
			? 'rounded-lg border bg-muted/25 p-3'
			: 'border-b bg-muted/25 px-4 py-3'
	);

	const DURATION_PRESETS = [30, 60, 90, 120];
	const WEEKDAY_CHIPS = [
		{ day: 1, es: 'L', en: 'M' },
		{ day: 2, es: 'M', en: 'T' },
		{ day: 3, es: 'X', en: 'W' },
		{ day: 4, es: 'J', en: 'T' },
		{ day: 5, es: 'V', en: 'F' },
		{ day: 6, es: 'S', en: 'S' },
		{ day: 0, es: 'D', en: 'S' }
	];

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
	const reminderTimeInput = $derived.by(() => {
		if (task.reminderAt === null) return '';
		const d = new Date(task.reminderAt);
		return formatMinutes24Input(d.getHours() * 60 + d.getMinutes());
	});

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
		if (minutes === null && task.startMinute !== null) {
			await plannerStore.updateTask(
				task.id,
				{ startMinute: null, durationMinutes: null },
				editScope
			);
			return;
		}
		await plannerStore.updateTask(task.id, { durationMinutes: minutes }, editScope);
	}

	async function setReminderByMinute(minuteOfDay: number) {
		if (!task.scheduledDate) return;
		void ensureNotificationPermission();
		const reminderAt = computeReminderEpochMs(task.scheduledDate, minuteOfDay);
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
		await setReminderByMinute(hh * 60 + mm);
	}

	async function applyRecurrencePreset(
		preset: 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly'
	) {
		const endDate = activeRule?.endDate ?? null;
		const interval = parsedRule?.interval ?? 1;
		if (preset === 'none') {
			await plannerStore.setTaskRecurrence(task.id, null);
			return;
		}
		if (preset === 'daily') {
			await plannerStore.setTaskRecurrence(
				task.id,
				buildRRule({ freq: 'DAILY', interval, byDay: [] }),
				endDate
			);
			return;
		}
		if (preset === 'weekdays') {
			await plannerStore.setTaskRecurrence(
				task.id,
				buildRRule({ freq: 'WEEKLY', interval, byDay: [1, 2, 3, 4, 5] }),
				endDate
			);
			return;
		}
		if (preset === 'weekly') {
			const dow = task.scheduledDate ? parseDateKey(task.scheduledDate).getDay() : new Date().getDay();
			const existing =
				parsedRule?.freq === 'WEEKLY' && !isWeekdaysRule && parsedRule.byDay.length > 0
					? parsedRule.byDay
					: [dow];
			await plannerStore.setTaskRecurrence(
				task.id,
				buildRRule({ freq: 'WEEKLY', interval, byDay: existing }),
				endDate
			);
			return;
		}
		if (preset === 'monthly') {
			await plannerStore.setTaskRecurrence(
				task.id,
				buildRRule({ freq: 'MONTHLY', interval, byDay: [] }),
				endDate
			);
			return;
		}
		await plannerStore.setTaskRecurrence(
			task.id,
			buildRRule({ freq: 'YEARLY', interval, byDay: [] }),
			endDate
		);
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

	async function handleMoveToDate(dateKey: string) {
		if (!dateKey) return;
		onClosePanel();
		await plannerStore.moveTaskToDay(task.id, dateKey);
	}

	async function handleMoveToList(listId: string) {
		if (!listId) return;
		onClosePanel();
		await plannerStore.moveTaskToList(task.id, listId);
	}
</script>

{#if placement === 'header' && activePanel === 'move'}
	<div class={cn('space-y-2.5', panelContainerClass)}>
		<div class="flex flex-wrap items-center gap-2">
			<Button
				variant="outline"
				size="sm"
				class="h-7 text-xs"
				onclick={() => void handleMoveToDate(todayDateKey())}
			>
				{t('today')}
			</Button>
			<input
				type="date"
				value={draftDate}
				onchange={(e) => void handleMoveToDate((e.currentTarget as HTMLInputElement).value)}
				class="h-7 rounded-md border border-input bg-background px-2 text-xs outline-none focus:border-foreground/45"
			/>
		</div>
		{#if plannerStore.allLists.length > 0}
			<div class="flex flex-wrap gap-1.5">
				{#each plannerStore.allLists as list (list.id)}
					<Button
						variant={task.listId === list.id ? 'secondary' : 'outline'}
						size="sm"
						class="h-7 px-2 text-xs"
						disabled={task.listId === list.id}
						onclick={() => void handleMoveToList(list.id)}
					>
						{list.title}
					</Button>
				{/each}
			</div>
		{/if}
	</div>
{:else if placement === 'inline' && activePanel === 'time' && isRoot}
	<div class={cn('space-y-2.5', panelContainerClass)}>
		{#if task.scheduledDate}
			<div class="flex items-center gap-2">
				<input
					type="time"
					value={draftStartTime}
					onchange={(e) => void setStartTime((e.currentTarget as HTMLInputElement).value)}
					class="h-7 rounded-md border border-input bg-background px-2 text-xs outline-none focus:border-foreground/45"
				/>
				{#if task.startMinute !== null}
					<Button
						variant="ghost"
						size="sm"
						class="h-7 text-xs"
						onclick={() => void setStartTime('')}
					>
						{t('removeTime')}
					</Button>
				{/if}
			</div>
		{/if}
		<div class="flex flex-wrap gap-1.5">
			{#each DURATION_PRESETS as mins (mins)}
				<Button
					variant={task.durationMinutes === mins ? 'secondary' : 'outline'}
					size="sm"
					class="h-7 px-2 text-xs"
					onclick={() => void setDuration(mins)}
				>
					{mins >= 60 ? `${mins / 60}h` : `${mins}m`}
				</Button>
			{/each}
			{#if task.durationMinutes !== null && task.startMinute === null}
				<Button
					variant="ghost"
					size="sm"
					class="h-7 px-2 text-xs"
					onclick={() => void setDuration(null)}
				>
					{t('none')}
				</Button>
			{/if}
		</div>
	</div>
{:else if placement === 'inline' && activePanel === 'reminder' && isRoot && task.scheduledDate}
	<div class={cn('space-y-2.5', panelContainerClass)}>
		<div class="flex items-center justify-between">
			<span class="text-xs font-medium text-muted-foreground">{t('reminder')}</span>
			{#if task.reminderAt !== null}
				<Button
					variant="ghost"
					size="sm"
					class="h-6 px-2 text-xs"
					onclick={() => void plannerStore.updateTask(task.id, { reminderAt: null })}
				>
					{t('removeReminder')}
				</Button>
			{/if}
		</div>
		<div class="flex flex-wrap items-center gap-2">
			<input
				type="time"
				value={reminderTimeInput}
				onchange={(e) =>
					void setReminderFromInput((e.currentTarget as HTMLInputElement).value)}
				class="h-7 rounded-md border border-input bg-background px-2 text-xs outline-none focus:border-foreground/45"
			/>
			{#if task.startMinute !== null}
				{@const startMin = task.startMinute}
				<Button
					variant="outline"
					size="sm"
					class="h-7 px-2 text-xs"
					onclick={() => void setReminderByMinute(startMin)}
				>
					{t('reminderAtTime')}
				</Button>
				<Button
					variant="outline"
					size="sm"
					class="h-7 px-2 text-xs"
					onclick={() => void setReminderByMinute(Math.max(0, startMin - 10))}
				>
					{t('reminder10mBefore')}
				</Button>
				<Button
					variant="outline"
					size="sm"
					class="h-7 px-2 text-xs"
					onclick={() => void setReminderByMinute(Math.max(0, startMin - 30))}
				>
					{t('reminder30mBefore')}
				</Button>
			{/if}
		</div>
	</div>
{:else if placement === 'inline' && activePanel === 'repeat' && isRoot && task.scheduledDate}
	<div class={cn('space-y-2.5', panelContainerClass)}>
		<div class="flex items-center justify-between">
			<span class="text-xs font-medium text-muted-foreground">
				{activeRule ? formatRecurrenceSummary(activeRule.rrule, i18n.locale) : t('repeatNone')}
			</span>
			{#if activeRule}
				<Button
					variant="ghost"
					size="sm"
					class="h-6 px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
					onclick={() => {
						const ruleId = activeRule.id;
						onClosePanel();
						void plannerStore.deleteRecurrenceSeries(ruleId);
					}}
				>
					{t('deleteSeries')}
				</Button>
			{/if}
		</div>
		<div class="flex flex-wrap gap-1.5">
			<Button
				variant={!activeRule ? 'secondary' : 'outline'}
				size="sm"
				class="h-7 px-2 text-xs"
				onclick={() => void applyRecurrencePreset('none')}
			>
				{t('repeatNone')}
			</Button>
			<Button
				variant={parsedRule?.freq === 'DAILY' ? 'secondary' : 'outline'}
				size="sm"
				class="h-7 px-2 text-xs"
				onclick={() => void applyRecurrencePreset('daily')}
			>
				{t('repeatDaily')}
			</Button>
			<Button
				variant={isWeekdaysRule ? 'secondary' : 'outline'}
				size="sm"
				class="h-7 px-2 text-xs"
				onclick={() => void applyRecurrencePreset('weekdays')}
			>
				{t('repeatWeekdays')}
			</Button>
			<Button
				variant={parsedRule?.freq === 'WEEKLY' && !isWeekdaysRule ? 'secondary' : 'outline'}
				size="sm"
				class="h-7 px-2 text-xs"
				onclick={() => void applyRecurrencePreset('weekly')}
			>
				{t('repeatWeekly')}
			</Button>
			<Button
				variant={parsedRule?.freq === 'MONTHLY' ? 'secondary' : 'outline'}
				size="sm"
				class="h-7 px-2 text-xs"
				onclick={() => void applyRecurrencePreset('monthly')}
			>
				{t('repeatMonthly')}
			</Button>
			<Button
				variant={parsedRule?.freq === 'YEARLY' ? 'secondary' : 'outline'}
				size="sm"
				class="h-7 px-2 text-xs"
				onclick={() => void applyRecurrencePreset('yearly')}
			>
				{t('repeatYearly')}
			</Button>
		</div>

		{#if parsedRule?.freq === 'WEEKLY'}
			<div class="flex flex-wrap items-center gap-1.5">
				{#each WEEKDAY_CHIPS as chip (chip.day)}
					{@const selected = parsedRule.byDay.includes(chip.day)}
					<button
						type="button"
						onclick={() => void toggleWeeklyDay(chip.day)}
						class={cn(
							'flex size-7 items-center justify-center rounded-full border text-xs font-medium transition-colors cursor-pointer',
							selected
								? 'border-primary bg-primary text-primary-foreground'
								: 'bg-background text-muted-foreground hover:text-foreground'
						)}
					>
						{i18n.locale === 'es' ? chip.es : chip.en}
					</button>
				{/each}
			</div>
		{/if}

		{#if activeRule && parsedRule}
			<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-0.5">
				<div class="flex items-center gap-2">
					<span class="text-xs text-muted-foreground">{t('repeatEvery')}</span>
					<div class="inline-flex h-7 items-center overflow-hidden rounded-md border border-input bg-background">
						<button
							type="button"
							aria-label={t('repeatIntervalDecrease')}
							disabled={parsedRule.interval <= 1}
							onclick={() => void setRepeatInterval(parsedRule.interval - 1)}
							class="flex h-full w-6 items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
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
							class="h-full w-9 border-x border-input bg-transparent text-center text-xs tabular-nums outline-none [appearance:textfield] focus:bg-muted/35 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
						/>
						<button
							type="button"
							aria-label={t('repeatIntervalIncrease')}
							disabled={parsedRule.interval >= 999}
							onclick={() => void setRepeatInterval(parsedRule.interval + 1)}
							class="flex h-full w-6 items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
						>
							<Plus class="size-3" />
						</button>
					</div>
					<span class="text-xs text-muted-foreground">{repeatUnitLabel}</span>
				</div>
				<div class="flex items-center gap-2">
					<span class="text-xs text-muted-foreground">{t('repeatUntil')}</span>
					<input
						type="date"
						value={activeRule.endDate ?? ''}
						onchange={(e) =>
							void setRepeatEndDate((e.currentTarget as HTMLInputElement).value)}
						class="h-7 rounded-md border border-input bg-background px-2 text-xs outline-none focus:border-foreground/45"
					/>
				</div>
			</div>
		{/if}
	</div>
{:else if placement === 'inline' && activePanel === 'link' && isRoot && task.scheduledDate}
	<div class={cn('space-y-2.5', panelContainerClass)}>
		<div class="flex items-center justify-between">
			<span class="text-xs font-medium text-muted-foreground">{t('linkListOrSpace')}</span>
			{#if task.linkedListId || task.linkedSpaceId}
				<Button
					variant="ghost"
					size="sm"
					class="h-6 px-2 text-xs"
					onclick={() => {
						onClosePanel();
						void plannerStore.linkTaskToList(task.id, null, editScope);
					}}
				>
					{t('unlink')}
				</Button>
			{/if}
		</div>
		{#if plannerStore.allLists.length > 0}
			<div class="flex flex-wrap gap-1.5">
				{#each plannerStore.allLists as list (list.id)}
					<Button
						variant={task.linkedListId === list.id ? 'secondary' : 'outline'}
						size="sm"
						class="h-7 px-2 text-xs"
						onclick={() => {
							onClosePanel();
							void plannerStore.linkTaskToList(task.id, list.id, editScope);
						}}
					>
						{list.title}
					</Button>
				{/each}
			</div>
		{/if}
		{#if plannerStore.spaces.length > 0}
			<div class="flex flex-wrap gap-1.5 border-t pt-2">
				{#each plannerStore.spaces as space (space.id)}
					<Button
						variant={task.linkedSpaceId === space.id ? 'secondary' : 'outline'}
						size="sm"
						class="h-7 px-2 text-xs"
						onclick={() => {
							onClosePanel();
							void plannerStore.linkTaskToSpace(task.id, space.id, editScope);
						}}
					>
						{space.title}
					</Button>
				{/each}
			</div>
		{/if}
	</div>
{:else if placement === 'inline' && activePanel === 'color'}
	<div class={cn('flex flex-wrap items-center gap-2', panelContainerClass)}>
		<button
			type="button"
			title={t('noColor')}
			aria-label={t('noColor')}
			onclick={() => {
				onClosePanel();
				void plannerStore.updateTask(task.id, { color: null }, editScope);
			}}
			class={cn(
				'flex size-6 items-center justify-center rounded-full border text-[10px] text-muted-foreground cursor-pointer',
				task.color === null && 'ring-2 ring-ring ring-offset-2 ring-offset-background'
			)}
		>
			×
		</button>
		{#each TASK_COLORS as preset (preset.id)}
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
					'size-6 rounded-full cursor-pointer transition-transform hover:scale-105',
					task.color === preset.hex && 'ring-2 ring-ring ring-offset-2 ring-offset-background'
				)}
			></button>
		{/each}
	</div>
{/if}
