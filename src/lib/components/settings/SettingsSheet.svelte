<script lang="ts">
	import Cloud from 'lucide-svelte/icons/cloud';
	import Database from 'lucide-svelte/icons/database';
	import Eye from 'lucide-svelte/icons/eye';
	import Info from 'lucide-svelte/icons/info';
	import Keyboard from 'lucide-svelte/icons/keyboard';
	import SlidersHorizontal from 'lucide-svelte/icons/sliders-horizontal';
	import Sparkles from 'lucide-svelte/icons/sparkles';
	import Workflow from 'lucide-svelte/icons/workflow';
	import X from 'lucide-svelte/icons/x';
	import Zap from 'lucide-svelte/icons/zap';
	import { Button } from '$lib/components/ui/button';
	import { APP_INFO } from '$lib/domain/app-info';
	import { t, type TranslationKey } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore, type SettingsSectionId } from '$lib/stores/ui.svelte';
	import { updaterStore } from '$lib/stores/updater.svelte';
	import { cn } from '$lib/utils';
	import AboutSection from './sections/AboutSection.svelte';
	import AiSection from './sections/AiSection.svelte';
	import AppearanceSection from './sections/AppearanceSection.svelte';
	import BehaviorSection from './sections/BehaviorSection.svelte';
	import DataSection from './sections/DataSection.svelte';
	import GeneralSection from './sections/GeneralSection.svelte';
	import PlusSection from './sections/PlusSection.svelte';
	import ShortcutsSection from './sections/ShortcutsSection.svelte';
	import SyncSection from './sections/SyncSection.svelte';

	const SECTIONS: { id: SettingsSectionId; labelKey: TranslationKey; icon: typeof SlidersHorizontal }[] = [
		{ id: 'general', labelKey: 'sectionGeneral', icon: SlidersHorizontal },
		{ id: 'appearance', labelKey: 'sectionAppearance', icon: Eye },
		{ id: 'behavior', labelKey: 'sectionBehavior', icon: Workflow },
		{ id: 'shortcuts', labelKey: 'sectionShortcuts', icon: Keyboard },
		{ id: 'sync', labelKey: 'sectionSync', icon: Cloud },
		{ id: 'ai', labelKey: 'sectionAi', icon: Sparkles },
		{ id: 'data', labelKey: 'sectionData', icon: Database },
		{ id: 'plus', labelKey: 'sectionPlus', icon: Zap },
		{ id: 'about', labelKey: 'sectionAbout', icon: Info }
	];

	let statusMessage = $state<string | null>(null);
	let statusIsError = $state(false);
	let confirmClearAllOpen = $state(false);
	let clearingAll = $state(false);

	$effect(() => {
		if (!uiStore.settingsOpen) {
			confirmClearAllOpen = false;
		}
	});

	function handleWindowKeydown(event: KeyboardEvent) {
		if (event.defaultPrevented) return;
		if (event.key === 'Escape' && uiStore.settingsOpen) {
			if (confirmClearAllOpen) {
				confirmClearAllOpen = false;
			} else if (
				typeof document !== 'undefined' &&
				document.querySelector('[role="alertdialog"]') !== null
			) {
				return;
			} else {
				uiStore.closeSettings();
			}
		}
	}

	async function handleConfirmClearAll() {
		clearingAll = true;
		statusMessage = null;
		statusIsError = false;
		try {
			await plannerStore.clearAllData();
			confirmClearAllOpen = false;
			statusMessage = t('clearAllDataSuccess');
		} catch (err) {
			confirmClearAllOpen = false;
			statusIsError = true;
			statusMessage = err instanceof Error ? err.message : String(err);
		} finally {
			clearingAll = false;
		}
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if uiStore.settingsOpen}
	<div class="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
		<button
			type="button"
			aria-label={t('close')}
			onclick={() => uiStore.closeSettings()}
			class="fixed inset-0 bg-black/35 backdrop-blur-[1px]"
		></button>

		<div
			role="dialog"
			aria-modal="true"
			aria-label={t('settingsTitle')}
			class="relative z-10 flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t bg-background shadow-2xl sm:h-[500px] sm:max-h-[85dvh] sm:max-w-2xl sm:rounded-xl sm:border"
		>
			<header class="flex shrink-0 items-center justify-between border-b px-4 py-3 sm:px-5">
				<h2 class="text-sm font-semibold">{t('settingsTitle')}</h2>
				<Button
					variant="ghost"
					size="icon"
					class="size-8"
					aria-label={t('close')}
					onclick={() => uiStore.closeSettings()}
				>
					<X class="size-4" />
				</Button>
			</header>

			<nav class="flex shrink-0 gap-1 overflow-x-auto border-b bg-muted/20 px-3 py-2 sm:hidden">
				{#each SECTIONS.filter((s) => s.id !== 'shortcuts') as section (section.id)}
					{@const Icon = section.icon}
					<button
						type="button"
						onclick={() => uiStore.setSettingsSection(section.id)}
						class={cn(
							'inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer',
							uiStore.settingsSection === section.id
								? 'bg-secondary text-foreground'
								: 'text-muted-foreground hover:text-foreground'
						)}
					>
						<Icon class="size-3.5" />
						{t(section.labelKey)}
						{#if section.id === 'about' && updaterStore.status === 'available'}
							<span class="size-1.5 rounded-full bg-primary"></span>
						{/if}
					</button>
				{/each}
			</nav>

			<div class="flex min-h-0 flex-1">
				<aside class="hidden w-48 shrink-0 flex-col gap-1 border-r bg-muted/20 p-2.5 sm:flex">
					{#each SECTIONS.slice(0, 7) as section (section.id)}
						{@const Icon = section.icon}
						<button
							type="button"
							onclick={() => uiStore.setSettingsSection(section.id)}
							class={cn(
								'flex items-center gap-2.5 rounded-md px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer',
								uiStore.settingsSection === section.id
									? 'bg-primary text-primary-foreground shadow-xs'
									: 'text-muted-foreground hover:bg-accent hover:text-foreground'
							)}
						>
							<Icon class="size-3.5 shrink-0" />
							<span class="truncate">{t(section.labelKey)}</span>
						</button>
					{/each}

					<div class="mt-auto space-y-1 border-t pt-2">
						{#each SECTIONS.slice(7) as section (section.id)}
							{@const Icon = section.icon}
							<button
								type="button"
								onclick={() => uiStore.setSettingsSection(section.id)}
								class={cn(
									'flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer',
									uiStore.settingsSection === section.id
										? 'bg-primary text-primary-foreground shadow-xs'
										: 'text-muted-foreground hover:bg-accent hover:text-foreground'
								)}
							>
								<Icon class="size-3.5 shrink-0" />
								<span class="min-w-0 flex-1 truncate">{t(section.labelKey)}</span>
								{#if section.id === 'about'}
									{#if updaterStore.status === 'available'}
										<span
											class={cn(
												'size-1.5 shrink-0 rounded-full',
												uiStore.settingsSection === section.id ? 'bg-primary-foreground' : 'bg-primary'
											)}
										></span>
									{/if}
									<span
										class={cn(
											'shrink-0 text-[10px] font-normal',
											uiStore.settingsSection === section.id
												? 'text-primary-foreground/80'
												: 'text-muted-foreground/70'
										)}
									>
										v{APP_INFO.version}
									</span>
								{/if}
							</button>
						{/each}
					</div>
				</aside>

				<div class="flex-1 overflow-y-auto p-4 sm:p-5">
					{#if uiStore.settingsSection === 'general'}
						<GeneralSection />
					{:else if uiStore.settingsSection === 'appearance'}
						<AppearanceSection />
					{:else if uiStore.settingsSection === 'behavior'}
						<BehaviorSection />
					{:else if uiStore.settingsSection === 'shortcuts'}
						<ShortcutsSection />
					{:else if uiStore.settingsSection === 'sync'}
						<SyncSection onOpenPlus={() => uiStore.setSettingsSection('plus')} />
					{:else if uiStore.settingsSection === 'ai'}
						<AiSection onOpenPlus={() => uiStore.setSettingsSection('plus')} />
					{:else if uiStore.settingsSection === 'plus'}
						<PlusSection />
					{:else if uiStore.settingsSection === 'about'}
						<AboutSection onOpenPlus={() => uiStore.setSettingsSection('plus')} />
					{:else}
						<DataSection
							{statusMessage}
							{statusIsError}
							onStatus={(msg, isErr = false) => {
								statusMessage = msg;
								statusIsError = isErr;
							}}
							onRequestClearAll={() => (confirmClearAllOpen = true)}
						/>
					{/if}
				</div>
			</div>
		</div>
	</div>

	{#if confirmClearAllOpen}
		<div class="fixed inset-0 z-[60] flex items-center justify-center p-4">
			<button
				type="button"
				aria-label={t('cancel')}
				onclick={() => {
					if (!clearingAll) confirmClearAllOpen = false;
				}}
				class="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
			></button>

			<div
				role="alertdialog"
				aria-modal="true"
				aria-label={t('clearAllDataTitle')}
				class="relative z-10 w-full max-w-sm rounded-xl border bg-background p-5 shadow-2xl"
			>
				<h3 class="text-sm font-semibold text-destructive">{t('clearAllDataTitle')}</h3>
				<p class="mt-2 text-xs leading-relaxed text-muted-foreground">
					{t('clearAllDataConfirmDesc')}
				</p>
				<div class="mt-4 flex justify-end gap-2">
					<Button
						variant="ghost"
						size="sm"
						class="h-8 text-xs"
						disabled={clearingAll}
						onclick={() => (confirmClearAllOpen = false)}
					>
						{t('cancel')}
					</Button>
					<Button
						variant="destructive"
						size="sm"
						class="h-8 text-xs"
						disabled={clearingAll}
						onclick={() => void handleConfirmClearAll()}
					>
						{t('clearAllDataConfirmBtn')}
					</Button>
				</div>
			</div>
		</div>
	{/if}
{/if}
