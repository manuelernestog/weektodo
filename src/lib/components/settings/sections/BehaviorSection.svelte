<script lang="ts">
	import Bell from 'lucide-svelte/icons/bell';
	import { Button } from '$lib/components/ui/button';
	import { Switch } from '$lib/components/ui/switch';
	import { ensureNotificationPermission, sendTaskReminder } from '$lib/domain/notifications';
	import { t } from '$lib/i18n';
	import { uiStore } from '$lib/stores/ui.svelte';

	let notifMessage = $state<string | null>(null);

	function handleDailyReminderToggle(enabled: boolean) {
		uiStore.setDailyReminderEnabled(enabled);
		if (enabled) void ensureNotificationPermission();
	}

	async function handleTestNotification() {
		notifMessage = null;
		const ok = await sendTaskReminder('WeekToDo', t('notificationTestSent'));
		notifMessage = ok ? t('notificationTestSent') : t('notificationDenied');
	}
</script>

<div class="space-y-4">
	<h3 class="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
		{t('sectionBehavior')}
	</h3>
	<div class="divide-y rounded-lg border bg-card">
		<div class="flex items-start justify-between gap-3 p-3.5">
			<div class="space-y-0.5">
				<div class="text-xs font-medium">{t('autoRollover')}</div>
				<p class="text-[11px] text-muted-foreground">{t('autoRolloverDesc')}</p>
			</div>
			<Switch
				checked={uiStore.autoRollover}
				onCheckedChange={(val) => uiStore.setAutoRollover(Boolean(val))}
			/>
		</div>

		<div class="flex items-start justify-between gap-3 p-3.5">
			<div class="space-y-0.5">
				<div class="text-xs font-medium">{t('moveCompletedToBottom')}</div>
				<p class="text-[11px] text-muted-foreground">{t('moveCompletedToBottomDesc')}</p>
			</div>
			<Switch
				checked={uiStore.moveCompletedToBottom}
				onCheckedChange={(val) => uiStore.setMoveCompletedToBottom(Boolean(val))}
			/>
		</div>

		<div class="flex items-start justify-between gap-3 p-3.5">
			<div class="space-y-0.5">
				<div class="text-xs font-medium">{t('hideCompleted')}</div>
				<p class="text-[11px] text-muted-foreground">{t('hideCompletedDesc')}</p>
			</div>
			<Switch
				checked={uiStore.hideCompleted}
				onCheckedChange={(val) => uiStore.setHideCompleted(Boolean(val))}
			/>
		</div>

		<div class="flex items-start justify-between gap-3 p-3.5">
			<div class="space-y-0.5">
				<div class="text-xs font-medium">{t('dragToSubtask')}</div>
				<p class="text-[11px] text-muted-foreground">{t('dragToSubtaskDesc')}</p>
			</div>
			<Switch
				checked={uiStore.dragToSubtask}
				onCheckedChange={(val) => uiStore.setDragToSubtask(Boolean(val))}
			/>
		</div>

		<div class="space-y-2.5 p-3.5">
			<div class="flex items-start justify-between gap-3">
				<div class="space-y-0.5">
					<div class="text-xs font-medium">{t('dailyReminderNotif')}</div>
					<p class="text-[11px] text-muted-foreground">{t('dailyReminderNotifDesc')}</p>
				</div>
				<Switch
					checked={uiStore.dailyReminderEnabled}
					onCheckedChange={(val) => handleDailyReminderToggle(Boolean(val))}
				/>
			</div>
			{#if uiStore.dailyReminderEnabled}
				<div class="flex items-center justify-between gap-3 pl-0.5">
					<label for="daily-reminder-time" class="text-[11px] text-muted-foreground">
						{t('dailyReminderTime')}
					</label>
					<input
						id="daily-reminder-time"
						type="time"
						value={uiStore.dailyReminderTime}
						onchange={(e) => uiStore.setDailyReminderTime(e.currentTarget.value)}
						class="h-7 rounded-md border border-input bg-background px-2 text-xs tabular-nums outline-none focus:border-foreground/45"
					/>
				</div>
			{/if}
		</div>
	</div>

	<div class="rounded-lg border bg-card p-3.5">
		<div class="flex items-center justify-between gap-3">
			<div class="text-xs font-medium">{t('notificationsSection')}</div>
			<Button variant="outline" size="sm" class="h-7 text-xs" onclick={() => void handleTestNotification()}>
				<Bell class="size-3.5" />
				{t('testNotification')}
			</Button>
		</div>
		{#if notifMessage}
			<p class="mt-2 text-[11px] text-muted-foreground">{notifMessage}</p>
		{/if}
	</div>
</div>
