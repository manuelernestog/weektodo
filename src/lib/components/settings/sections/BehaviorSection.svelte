<script lang="ts">
	import Bell from 'lucide-svelte/icons/bell';
	import { onMount } from 'svelte';
	import { Button } from '$lib/components/ui/button';
	import { Switch } from '$lib/components/ui/switch';
	import { isTauriRuntime } from '$lib/db';
	import { isAutostartEnabled, setAutostartEnabled } from '$lib/domain/autostart';
	import { sendTaskReminder } from '$lib/domain/notifications';
	import { t } from '$lib/i18n';
	import { uiStore } from '$lib/stores/ui.svelte';

	const showAutostartOption = isTauriRuntime();

	let autostartEnabled = $state(false);
	let autostartBusy = $state(false);
	let notifMessage = $state<string | null>(null);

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

		<div class="flex items-start justify-between gap-3 p-3.5">
			<div class="space-y-0.5">
				<div class="text-xs font-medium">{t('startupSummaryNotif')}</div>
				<p class="text-[11px] text-muted-foreground">{t('startupSummaryNotifDesc')}</p>
			</div>
			<Switch
				checked={uiStore.startupSummaryNotification}
				onCheckedChange={(val) => uiStore.setStartupSummaryNotification(Boolean(val))}
			/>
		</div>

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
