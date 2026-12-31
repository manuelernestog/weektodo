<script lang="ts">
	import ArrowLeft from 'lucide-svelte/icons/arrow-left';
	import ArrowRight from 'lucide-svelte/icons/arrow-right';
	import Check from 'lucide-svelte/icons/check';
	import Compass from 'lucide-svelte/icons/compass';
	import Globe from 'lucide-svelte/icons/globe';
	import Moon from 'lucide-svelte/icons/moon';
	import Sun from 'lucide-svelte/icons/sun';
	import X from 'lucide-svelte/icons/x';
	import appLogo from '$lib/assets/weektodo-logo.png';
	import { Button } from '$lib/components/ui/button';
	import {
		Select,
		SelectContent,
		SelectItem,
		SelectTrigger
	} from '$lib/components/ui/select';
	import { Switch } from '$lib/components/ui/switch';
	import { ACCENT_COLORS } from '$lib/domain/colors';
	import { pushBackLayer } from '$lib/domain/back-navigation';
	import { getOrderedWeekdays } from '$lib/domain/dates';
	import { WEEKDAY_TINY } from '$lib/domain/recurrence';
	import { i18n, isSupportedLocale, LANGUAGE_OPTIONS, t } from '$lib/i18n';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';

	let step = $state<0 | 1 | 2>(0);

	const orderedWeekdays = $derived(getOrderedWeekdays(uiStore.weekStartsOn));
	const dayChips = $derived(WEEKDAY_TINY[i18n.locale]);
	const activeLanguageLabel = $derived(
		LANGUAGE_OPTIONS.find((lang) => lang.id === i18n.locale)?.label ?? 'English'
	);

	$effect(() => {
		if (uiStore.onboardingOpen) {
			step = 0;
			return pushBackLayer('onboarding-modal', () => uiStore.completeOnboarding());
		}
	});

	function handleWindowKeydown(event: KeyboardEvent) {
		if (!uiStore.onboardingOpen) return;
		if (event.key === 'Escape') {
			event.preventDefault();
			uiStore.completeOnboarding();
		}
	}

	function finishOnboarding(startGuideAfter: boolean) {
		uiStore.completeOnboarding();
		if (startGuideAfter) {
			uiStore.startTour(0);
		}
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if uiStore.onboardingOpen}
	<div
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="onboarding-title"
	>
		<div
			class="flex w-full max-w-md flex-col overflow-hidden rounded-2xl border bg-card text-card-foreground shadow-2xl"
		>
			<div class="flex items-center justify-between border-b px-5 py-3.5">
				<div class="flex items-center gap-2.5">
					<img src={appLogo} alt="WeekToDo" class="size-7 rounded-lg object-contain" />
					<span class="text-xs font-medium text-muted-foreground">
						{t('onboardingStepCounter')
							.replace('{current}', String(step + 1))
							.replace('{total}', '3')}
					</span>
				</div>
				<div class="flex items-center gap-1.5">
					<div class="flex items-center gap-1 pr-2">
						{#each [0, 1, 2] as dot (dot)}
							<span
								class={cn(
									'h-1.5 rounded-full transition-all',
									step === dot ? 'w-4 bg-primary' : 'w-1.5 bg-muted-foreground/30'
								)}
							></span>
						{/each}
					</div>
					<button
						type="button"
						onclick={() => uiStore.completeOnboarding()}
						class="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer"
						aria-label={t('onboardingSkip')}
						title={t('onboardingSkip')}
					>
						<X class="size-4" />
					</button>
				</div>
			</div>

			<div class="p-5 sm:p-6">
				{#if step === 0}
					<div class="space-y-5">
						<div class="space-y-1.5">
							<h2 id="onboarding-title" class="text-lg font-semibold tracking-tight">
								{t('onboardingWelcomeTitle')}
							</h2>
							<p class="text-xs leading-relaxed text-muted-foreground">
								{t('onboardingWelcomeSubtitle')}
							</p>
						</div>

						<div class="space-y-2">
							<span class="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
								<Globe class="size-3.5" />
								{t('language')}
							</span>
							<Select
								type="single"
								value={i18n.locale}
								onValueChange={(val) => {
									if (isSupportedLocale(val)) {
										i18n.setLocale(val);
									}
								}}
							>
								<SelectTrigger class="w-full rounded-xl">
									<span>{activeLanguageLabel}</span>
								</SelectTrigger>
								<SelectContent class="z-[70]">
									{#each LANGUAGE_OPTIONS as lang (lang.id)}
										<SelectItem value={lang.id}>{lang.label}</SelectItem>
									{/each}
								</SelectContent>
							</Select>
						</div>
					</div>
				{:else if step === 1}
					<div class="space-y-5">
						<div class="space-y-1">
							<h2 id="onboarding-title" class="text-lg font-semibold tracking-tight">
								{t('onboardingAppearanceTitle')}
							</h2>
							<p class="text-xs leading-relaxed text-muted-foreground">
								{t('onboardingAppearanceSubtitle')}
							</p>
						</div>

						<div class="space-y-3.5">
							<div class="space-y-1.5">
								<span class="text-xs font-medium text-muted-foreground">{t('uiStyle')}</span>
								<div class="grid grid-cols-2 gap-2.5">
									<button
										type="button"
										onclick={() => uiStore.setUiStyle('paper')}
										class={cn(
											'flex flex-col gap-2 rounded-xl border p-3 text-left transition-all cursor-pointer',
											uiStore.uiStyle === 'paper'
												? 'border-primary bg-primary/5 ring-1 ring-primary/30'
												: 'border-border/80 bg-background/60 hover:bg-muted/50'
										)}
									>
										<div class="flex w-full items-center justify-between">
											<span class="text-xs font-semibold">{t('uiStylePaper')}</span>
											{#if uiStore.uiStyle === 'paper'}
												<Check class="size-3.5 text-primary" />
											{/if}
										</div>
										<div class="space-y-1.5 rounded-md border border-border/60 bg-background px-2 py-1.5">
											<div class="h-1.5 w-2/3 rounded-full bg-foreground/20"></div>
											<div class="border-b border-border/70"></div>
											<div class="border-b border-border/70 pt-1"></div>
										</div>
									</button>

									<button
										type="button"
										onclick={() => uiStore.setUiStyle('cards')}
										class={cn(
											'flex flex-col gap-2 rounded-xl border p-3 text-left transition-all cursor-pointer',
											uiStore.uiStyle === 'cards'
												? 'border-primary bg-primary/5 ring-1 ring-primary/30'
												: 'border-border/80 bg-background/60 hover:bg-muted/50'
										)}
									>
										<div class="flex w-full items-center justify-between">
											<span class="text-xs font-semibold">{t('uiStyleCards')}</span>
											{#if uiStore.uiStyle === 'cards'}
												<Check class="size-3.5 text-primary" />
											{/if}
										</div>
										<div class="space-y-1 rounded-md bg-muted/60 p-1.5">
											<div class="h-2.5 w-full rounded bg-card shadow-2xs"></div>
											<div class="h-2.5 w-4/5 rounded bg-card shadow-2xs"></div>
										</div>
									</button>
								</div>
							</div>

							<div class="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-background/60 px-3.5 py-2.5">
								<span class="text-xs font-medium">{t('theme')}</span>
								<div class="inline-flex rounded-md border bg-muted/40 p-0.5">
									<Button
										variant={!uiStore.darkMode ? 'secondary' : 'ghost'}
										size="sm"
										class="h-7 px-2.5 text-xs"
										onclick={() => uiStore.setDarkMode(false)}
									>
										<Sun class="size-3.5" />
										{t('themeLight')}
									</Button>
									<Button
										variant={uiStore.darkMode ? 'secondary' : 'ghost'}
										size="sm"
										class="h-7 px-2.5 text-xs"
										onclick={() => uiStore.setDarkMode(true)}
									>
										<Moon class="size-3.5" />
										{t('themeDark')}
									</Button>
								</div>
							</div>

							<div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-background/60 px-3.5 py-2.5">
								<span class="text-xs font-medium">{t('accentColor')}</span>
								<div class="flex items-center gap-1.5" role="radiogroup" aria-label={t('accentColor')}>
									{#each ACCENT_COLORS as preset (preset.id)}
										{@const active = uiStore.accentColor === preset.id}
										{@const swatch = uiStore.darkMode ? preset.swatchDark : preset.swatchLight}
										{@const label = t(preset.labelKey)}
										<button
											type="button"
											role="radio"
											aria-checked={active}
											aria-label={label}
											title={label}
											onclick={() => uiStore.setAccentColor(preset.id)}
											class={cn(
												'relative flex size-5 items-center justify-center rounded-full border transition-all cursor-pointer outline-none',
												active
													? 'scale-110 border-foreground/30 ring-2 ring-ring ring-offset-2 ring-offset-card'
													: 'border-border/80 hover:scale-105'
											)}
											style:background-color={swatch}
										>
											{#if active}
												<Check
													class={cn(
														'size-2.5 stroke-[2.5]',
														preset.id === 'amber' || (preset.id === 'neutral' && uiStore.darkMode)
															? 'text-neutral-900'
															: 'text-white'
													)}
												/>
											{/if}
										</button>
									{/each}
								</div>
							</div>
						</div>
					</div>
				{:else}
					<div class="space-y-5">
						<div class="space-y-1">
							<h2 id="onboarding-title" class="text-lg font-semibold tracking-tight">
								{t('onboardingWeekTitle')}
							</h2>
							<p class="text-xs leading-relaxed text-muted-foreground">
								{t('onboardingWeekSubtitle')}
							</p>
						</div>

						<div class="space-y-3">
							<div class="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-background/60 px-3.5 py-2.5">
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

							<div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-background/60 px-3.5 py-3">
								<span class="text-xs font-medium">{t('visibleWeekdays')}</span>
								<div class="flex items-center gap-1" role="group" aria-label={t('visibleWeekdays')}>
									{#each orderedWeekdays as dayNum (dayNum)}
										{@const active = uiStore.visibleDays.includes(dayNum)}
										{@const isLastActive = active && uiStore.visibleDays.length === 1}
										<button
											type="button"
											aria-pressed={active}
											disabled={isLastActive}
											onclick={() => uiStore.toggleVisibleDay(dayNum)}
											class={cn(
												'flex size-7 items-center justify-center rounded-md border text-[11px] font-medium transition-colors',
												active
													? 'border-primary bg-primary text-primary-foreground'
													: 'border-border/80 bg-muted/30 text-muted-foreground hover:bg-muted/60 hover:text-foreground',
												isLastActive ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'
											)}
										>
											{dayChips[dayNum]}
										</button>
									{/each}
								</div>
							</div>

							<div class="flex items-start justify-between gap-3 rounded-xl border border-border/80 bg-background/60 px-3.5 py-3">
								<div class="space-y-0.5">
									<div class="text-xs font-medium">{t('errorReporting')}</div>
									<p class="text-[11px] leading-relaxed text-muted-foreground">
										{t('errorReportingDesc')}
									</p>
								</div>
								<Switch
									checked={uiStore.errorReportingEnabled}
									onCheckedChange={(val) => uiStore.setErrorReportingEnabled(Boolean(val))}
								/>
							</div>
						</div>
					</div>
				{/if}
			</div>

			<div class="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/20 px-4 py-3 sm:px-5 sm:py-3.5">
				{#if step === 0}
					<Button
						type="button"
						variant="ghost"
						size="sm"
						class="h-8 text-xs text-muted-foreground"
						onclick={() => uiStore.completeOnboarding()}
					>
						{t('onboardingSkip')}
					</Button>
					<Button
						type="button"
						size="sm"
						class="h-8 gap-1.5 text-xs"
						onclick={() => (step = 1)}
					>
						<span>{t('onboardingNext')}</span>
						<ArrowRight class="size-3.5" />
					</Button>
				{:else if step === 1}
					<Button
						type="button"
						variant="ghost"
						size="sm"
						class="h-8 gap-1.5 text-xs"
						onclick={() => (step = 0)}
					>
						<ArrowLeft class="size-3.5" />
						<span>{t('onboardingBack')}</span>
					</Button>
					<Button
						type="button"
						size="sm"
						class="h-8 gap-1.5 text-xs"
						onclick={() => (step = 2)}
					>
						<span>{t('onboardingNext')}</span>
						<ArrowRight class="size-3.5" />
					</Button>
				{:else}
					<Button
						type="button"
						variant="ghost"
						size="sm"
						class="h-8 gap-1.5 text-xs"
						onclick={() => (step = 1)}
					>
						<ArrowLeft class="size-3.5" />
						<span>{t('onboardingBack')}</span>
					</Button>
					<div class="flex flex-wrap items-center justify-end gap-2">
						<Button
							type="button"
							variant="outline"
							size="sm"
							class="h-8 text-xs"
							onclick={() => finishOnboarding(false)}
						>
							{t('onboardingGoToApp')}
						</Button>
						<Button
							type="button"
							size="sm"
							class="h-8 gap-1.5 text-xs"
							onclick={() => finishOnboarding(true)}
						>
							<Compass class="size-3.5" />
							<span>{t('onboardingStartTour')}</span>
						</Button>
					</div>
				{/if}
			</div>
		</div>
	</div>
{/if}
