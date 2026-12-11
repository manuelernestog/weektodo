<script lang="ts">
	import { onDestroy } from 'svelte';
	import { cubicIn, cubicOut } from 'svelte/easing';
	import { fade, fly } from 'svelte/transition';
	import ArrowUp from 'lucide-svelte/icons/arrow-up';
	import Brain from 'lucide-svelte/icons/brain';
	import Check from 'lucide-svelte/icons/check';
	import Copy from 'lucide-svelte/icons/copy';
	import Eraser from 'lucide-svelte/icons/eraser';
	import Mic from 'lucide-svelte/icons/mic';
	import Settings from 'lucide-svelte/icons/settings';
	import Sparkles from 'lucide-svelte/icons/sparkles';
	import Square from 'lucide-svelte/icons/square';
	import TriangleAlert from 'lucide-svelte/icons/triangle-alert';
	import Undo2 from 'lucide-svelte/icons/undo-2';
	import X from 'lucide-svelte/icons/x';
	import { describeAiActionParts, PROVIDER_DEFAULTS } from '$lib/ai/client';
	import { analyzeDaySchedule, getCurrentMinuteOfDay } from '$lib/ai/schedule-analysis';
	import type { AiChatMessage, AiProposedAction } from '$lib/ai/types';
	import AiMarkdownMessage from './AiMarkdownMessage.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { isTauriRuntime } from '$lib/db';
	import { pushBackLayer } from '$lib/domain/back-navigation';
	import { formatFriendlyDateLabel, getWeekDays, todayDateKey } from '$lib/domain/dates';
	import { i18n, t } from '$lib/i18n';
	import { aiStore } from '$lib/stores/ai.svelte';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';

	type SpeechRecognitionResultLike = {
		isFinal: boolean;
		0: { transcript: string };
	};

	type SpeechRecognitionEventLike = Event & {
		results: ArrayLike<SpeechRecognitionResultLike>;
	};

	type SpeechRecognitionErrorEventLike = Event & {
		error: string;
	};

	type SpeechRecognitionInstance = {
		lang: string;
		continuous: boolean;
		interimResults: boolean;
		onresult: ((event: SpeechRecognitionEventLike) => void) | null;
		onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
		onend: (() => void) | null;
		start: () => void;
		stop: () => void;
		abort: () => void;
	};

	let promptInput = $state('');
	let inputEl = $state<HTMLTextAreaElement | null>(null);
	let messagesContainer = $state<HTMLElement | null>(null);
	let isListening = $state(false);
	let voiceHint = $state<string | null>(null);
	let copiedMessageId = $state<string | null>(null);

	const needsSetup = $derived(
		!aiStore.configured ||
			(PROVIDER_DEFAULTS[aiStore.config.provider].requiresKey && !aiStore.config.apiKey.trim())
	);
	const needsMemoryIntro = $derived(
		!needsSetup &&
			aiStore.metaLoaded &&
			aiStore.behavior.memoryEnabled &&
			!aiStore.memoryMarkdown.trim()
	);

	async function copyAssistantMessage(msg: AiChatMessage) {
		if (typeof navigator === 'undefined' || !navigator.clipboard || !msg.content) return;
		await navigator.clipboard.writeText(msg.content);
		copiedMessageId = msg.id;
		setTimeout(() => {
			if (copiedMessageId === msg.id) copiedMessageId = null;
		}, 1600);
	}

	let recognition: SpeechRecognitionInstance | null = null;
	let usingAndroidBridge = false;
	let androidRestartTimer: ReturnType<typeof setTimeout> | null = null;
	let androidSilenceTimer: ReturnType<typeof setTimeout> | null = null;
	let androidDictatedAny = false;
	let voiceBaseText = '';
	const ANDROID_SILENCE_TIMEOUT_MS = 10_000;

	type AndroidVoiceBridge = {
		isVoiceAvailable?: () => boolean;
		startVoiceInput?: (lang: string) => void;
		restartVoiceInput?: (lang: string) => void;
		stopVoiceInput?: (abort: boolean) => void;
	};

	function getAndroidVoiceBridge(): AndroidVoiceBridge | null {
		if (typeof window === 'undefined') return null;
		const bridge = (window as unknown as { WeekToDoAndroid?: AndroidVoiceBridge })
			.WeekToDoAndroid;
		return typeof bridge?.startVoiceInput === 'function' ? bridge : null;
	}

	function getSpeechRecognitionCtor(): (new () => SpeechRecognitionInstance) | null {
		if (typeof window === 'undefined') return null;
		const win = window as unknown as {
			SpeechRecognition?: new () => SpeechRecognitionInstance;
			webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
		};
		return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
	}

	function isVoiceInputAvailable(): boolean {
		// Unbundled macOS Tauri dev binaries lack a signed .app bundle, so macOS TCC
		// terminates the process with SIGABRT when WKWebView starts SpeechRecognition.
		const isMacDevTauri =
			import.meta.env.DEV &&
			isTauriRuntime() &&
			typeof navigator !== 'undefined' &&
			/Mac/i.test(navigator.platform || navigator.userAgent);
		if (isMacDevTauri) return false;
		if (getAndroidVoiceBridge()) return true;
		// Android browsers without the native Tauri bridge stall on Web Speech API.
		const isAndroid =
			typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
		if (isAndroid) return false;
		return getSpeechRecognitionCtor() !== null;
	}

	let voiceAvailable = $state(false);
	$effect(() => {
		void uiStore.aiOpen;
		voiceAvailable = isVoiceInputAvailable();
	});

	function resolveSpeechLang(): string {
		const nav = typeof navigator !== 'undefined' ? navigator.language : '';
		if (nav && nav.toLowerCase().startsWith(i18n.locale)) return nav;
		if (i18n.locale === 'es') return 'es-ES';
		if (i18n.locale === 'en') return 'en-US';
		return i18n.locale;
	}

	function applyVoiceTranscript(transcript: string) {
		const cleanTranscript = transcript.trimStart();
		if (!cleanTranscript) {
			promptInput = voiceBaseText;
			return;
		}
		const needsSpace = voiceBaseText.length > 0 && !/\s$/.test(voiceBaseText);
		promptInput = `${voiceBaseText}${needsSpace ? ' ' : ''}${cleanTranscript}`;
		queueMicrotask(() => {
			if (inputEl) {
				inputEl.scrollTop = inputEl.scrollHeight;
			}
		});
	}

	function clearAndroidVoiceTimers() {
		if (androidRestartTimer) {
			clearTimeout(androidRestartTimer);
			androidRestartTimer = null;
		}
		if (androidSilenceTimer) {
			clearTimeout(androidSilenceTimer);
			androidSilenceTimer = null;
		}
	}

	function resetAndroidSilenceTimer() {
		if (androidSilenceTimer) clearTimeout(androidSilenceTimer);
		androidSilenceTimer = setTimeout(() => {
			androidSilenceTimer = null;
			if (!usingAndroidBridge) return;
			const hadText = androidDictatedAny;
			stopVoiceInput(true);
			if (!hadText) {
				voiceHint = t('aiVoiceNoSpeech');
			}
		}, ANDROID_SILENCE_TIMEOUT_MS);
	}

	function stopVoiceInput(abort = false) {
		clearAndroidVoiceTimers();
		if (usingAndroidBridge) {
			usingAndroidBridge = false;
			getAndroidVoiceBridge()?.stopVoiceInput?.(abort);
		}
		if (typeof window !== 'undefined') {
			delete (window as unknown as { __weektodoAndroidVoice?: unknown })
				.__weektodoAndroidVoice;
		}
		if (recognition) {
			recognition.onresult = null;
			recognition.onerror = null;
			recognition.onend = null;
			try {
				if (abort) {
					recognition.abort();
				} else {
					recognition.stop();
				}
			} catch {
			}
			recognition = null;
		}
		isListening = false;
	}

	function toggleVoiceInput() {
		voiceHint = null;
		if (isListening) {
			stopVoiceInput();
			inputEl?.focus();
			return;
		}

		if (!isVoiceInputAvailable()) {
			inputEl?.focus();
			voiceHint = t('aiVoiceUnavailable');
			return;
		}

		const androidBridge = getAndroidVoiceBridge();
		if (androidBridge?.startVoiceInput) {
			voiceBaseText = promptInput;
			usingAndroidBridge = true;
			androidDictatedAny = false;
			isListening = true;
			resetAndroidSilenceTimer();
			(
				window as unknown as {
					__weektodoAndroidVoice?: (type: string, payload: string | null) => void;
				}
			).__weektodoAndroidVoice = (type, payload) => {
				if (!usingAndroidBridge) return;
				if (type === 'start') {
					isListening = true;
				} else if (type === 'partial') {
					if (payload) {
						androidDictatedAny = true;
						resetAndroidSilenceTimer();
						applyVoiceTranscript(payload);
					}
				} else if (type === 'final') {
					if (payload) {
						androidDictatedAny = true;
						resetAndroidSilenceTimer();
						applyVoiceTranscript(payload);
						voiceBaseText = promptInput;
					}
				} else if (type === 'error') {
					if (payload === 'no-speech') return;
					if (payload === 'aborted') {
						stopVoiceInput(true);
						return;
					}
					stopVoiceInput(true);
					if (payload === 'unavailable') {
						voiceHint = t('aiVoiceUnavailable');
					} else {
						inputEl?.focus();
						voiceHint = t('aiVoiceDenied');
					}
				} else if (type === 'end') {
					if (!usingAndroidBridge || !uiStore.aiOpen) {
						isListening = false;
						return;
					}
					if (androidRestartTimer) clearTimeout(androidRestartTimer);
					androidRestartTimer = setTimeout(() => {
						androidRestartTimer = null;
						if (usingAndroidBridge && uiStore.aiOpen) {
							if (typeof androidBridge.restartVoiceInput === 'function') {
								androidBridge.restartVoiceInput(resolveSpeechLang());
							} else {
								androidBridge.startVoiceInput?.(resolveSpeechLang());
							}
						}
					}, 120);
				}
			};
			androidBridge.startVoiceInput(resolveSpeechLang());
			return;
		}

		const RecognitionCtor = getSpeechRecognitionCtor();
		if (!RecognitionCtor) {
			inputEl?.focus();
			voiceHint = t('aiVoiceUnavailable');
			return;
		}

		const rec = new RecognitionCtor();
		rec.lang = resolveSpeechLang();
		// iOS Safari / mobile WebKit and Android Chrome fail or stall with continuous = true
		const isMobileSpeech =
			uiStore.isMobile ||
			(typeof navigator !== 'undefined' &&
				/iPhone|iPad|iPod|Android/i.test(navigator.userAgent));
		rec.continuous = !isMobileSpeech;
		rec.interimResults = true;
		voiceBaseText = promptInput;

		rec.onresult = (event) => {
			let transcript = '';
			for (let i = 0; i < event.results.length; i++) {
				const segment = event.results[i]?.[0]?.transcript ?? '';
				if (segment) {
					if (transcript && !/\s$/.test(transcript) && !/^\s/.test(segment)) {
						transcript += ' ';
					}
					transcript += segment;
				}
			}
			applyVoiceTranscript(transcript);
		};

		rec.onerror = (event) => {
			const code = event.error;
			stopVoiceInput();
			if (code === 'aborted') return;
			if (code === 'no-speech') {
				voiceHint = t('aiVoiceNoSpeech');
			} else {
				inputEl?.focus();
				voiceHint = t('aiVoiceDenied');
			}
		};

		rec.onend = () => {
			isListening = false;
			recognition = null;
		};

		try {
			rec.start();
			recognition = rec;
			isListening = true;
		} catch {
			stopVoiceInput();
			inputEl?.focus();
			voiceHint = t('aiVoiceDenied');
		}
	}

	function getActionCardDisplay(
		action: AiProposedAction,
		msg: AiChatMessage,
		idx: number
	): { title: string; subtitle: string | null } {
		return describeAiActionParts(
			action,
			{
				getTaskTitle: (id: string) =>
					plannerStore.getTaskByIdFromCache(id)?.title ?? msg.resolvedTitles?.[id] ?? null,
				getListTitle: (id: string) =>
					plannerStore.getListTitleById(id) ?? msg.resolvedTitles?.[id] ?? null,
				getSpaceTitle: (id: string) =>
					plannerStore.getSpaceTitleById(id) ?? msg.resolvedTitles?.[id] ?? null,
				getListSpaceTitle: (listId: string) => {
					const list = plannerStore.allLists.find((l) => l.id === listId);
					if (!list) return null;
					if (list.spaceId === null) return t('principalSpace');
					return plannerStore.getSpaceTitleById(list.spaceId) ?? msg.resolvedTitles?.[list.spaceId] ?? null;
				},
				locale: i18n.locale,
				timeFormat: uiStore.timeFormat
			},
			msg.actionDiffs?.[idx]
		);
	}

	const quickSuggestions = $derived.by(() => {
		if (!uiStore.aiOpen || aiStore.messages.length > 0) return [];
		const today = todayDateKey();
		const nowMinute = getCurrentMinuteOfDay();
		const weekDays = getWeekDays(today, uiStore.weekStartsOn, i18n.locale, uiStore.visibleDays);

		const todayUntimedCount = plannerStore.weekTasks.filter(
			(task) =>
				task.parentId === null &&
				task.kind !== 'event' &&
				!task.completed &&
				!task.isSkipped &&
				task.scheduledDate === today &&
				task.startMinute === null
		).length;

		let weekOverlapCount = 0;
		let overloadedDayCount = 0;
		for (const day of weekDays) {
			const dayTasks = plannerStore.weekTasks
				.filter((task) => task.parentId === null && !task.isSkipped && task.scheduledDate === day.dateKey)
				.map((task) => ({
					id: task.id,
					kind: task.kind,
					title: task.title,
					completed: task.completed,
					hasSpecificTime: task.startMinute !== null,
					time: null,
					startMinute: task.startMinute,
					durationMinutes: task.durationMinutes,
					reminderMinute: null,
					reminderTime: null,
					notes: task.notes,
					linkedListId: task.linkedListId,
					linkedListTitle: null,
					linkedSpaceId: task.linkedSpaceId,
					linkedSpaceTitle: null,
					isRecurring: Boolean(task.recurrenceId),
					subtasks: []
				}));
			const analysis = analyzeDaySchedule(
				{
					date: day.dateKey,
					label: day.weekdayLabel,
					isToday: day.isToday,
					taskCount: dayTasks.length,
					tasks: dayTasks
				},
				aiStore.behavior,
				{
					todayKey: today,
					nowMinute,
					timeFormat: uiStore.timeFormat
				}
			);
			weekOverlapCount += analysis.overlaps.length;
			if (analysis.overDailyLimit) overloadedDayCount++;
		}

		const items: { label: string; prompt: string; highlight?: boolean }[] = [];
		if (plannerStore.overdueCount > 0) {
			items.push({
				label: t('aiSuggestOverdue').replace('{count}', String(plannerStore.overdueCount)),
				prompt: t('aiSuggestOverduePrompt'),
				highlight: true
			});
		}
		if (todayUntimedCount > 0) {
			items.push({
				label: t('aiSuggestTodayUntimed').replace('{count}', String(todayUntimedCount)),
				prompt: t('aiSuggestTodayUntimedPrompt'),
				highlight: true
			});
		}
		if (weekOverlapCount > 0) {
			items.push({
				label: t('aiSuggestConflicts').replace('{count}', String(weekOverlapCount)),
				prompt: t('aiSuggestConflictsPrompt'),
				highlight: true
			});
		}
		if (overloadedDayCount > 0) {
			items.push({
				label: t('aiSuggestOverload').replace('{count}', String(overloadedDayCount)),
				prompt: t('aiSuggestOverloadPrompt'),
				highlight: true
			});
		}

		const evergreen: { label: string; prompt: string }[] = [
			{ label: t('aiSuggestOrganizeWeek'), prompt: t('aiSuggestOrganizeWeekPrompt') },
			{ label: t('aiSuggestOptimizeWeek'), prompt: t('aiSuggestOptimizeWeekPrompt') },
			...(plannerStore.lists.length > 0
				? [{ label: t('aiSuggestPlanList'), prompt: t('aiSuggestPlanListPrompt') }]
				: []),
			{ label: t('aiPromptToday'), prompt: t('aiPromptToday') }
		];

		for (const candidate of evergreen) {
			if (items.length >= 4) break;
			if (!items.some((item) => item.prompt === candidate.prompt)) {
				items.push(candidate);
			}
		}

		return items.slice(0, 5);
	});

	function groupMessageActions(msg: AiChatMessage): {
		key: string;
		dateLabel: string | null;
		items: { action: AiProposedAction; idx: number }[];
	}[] {
		const actions = msg.actions ?? [];
		if (actions.length === 0) return [];

		const datedCount = actions.filter((_, idx) => Boolean(msg.actionDiffs?.[idx]?.targetDate)).length;
		if (datedCount < 2) {
			return [
				{
					key: 'all',
					dateLabel: null,
					items: actions.map((action, idx) => ({ action, idx }))
				}
			];
		}

		const byDate = new Map<string, { action: AiProposedAction; idx: number }[]>();
		const other: { action: AiProposedAction; idx: number }[] = [];

		actions.forEach((action, idx) => {
			const targetDate = msg.actionDiffs?.[idx]?.targetDate;
			if (targetDate) {
				const bucket = byDate.get(targetDate);
				if (bucket) bucket.push({ action, idx });
				else byDate.set(targetDate, [{ action, idx }]);
			} else {
				other.push({ action, idx });
			}
		});

		const groups = Array.from(byDate.entries())
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([dateKey, items]) => ({
				key: dateKey,
				dateLabel: formatFriendlyDateLabel(dateKey, i18n.locale),
				items
			}));

		if (other.length > 0) {
			groups.push({
				key: 'other',
				dateLabel: t('aiOtherChanges'),
				items: other
			});
		}

		return groups;
	}

	$effect(() => {
		if (uiStore.aiOpen) {
			void aiStore.init();
			queueMicrotask(() => {
				inputEl?.focus();
			});
		} else {
			stopVoiceInput(true);
			voiceHint = null;
		}
	});

	$effect(() => {
		// Vertical auto-resize; avoid CSS field-sizing: content which overflows horizontally under page zoom
		const _text = promptInput;
		const _open = uiStore.aiOpen;
		const _zoom = uiStore.zoomLevel;
		if (!_open || !inputEl) return;
		inputEl.style.height = 'auto';
		inputEl.style.height = `${Math.min(inputEl.scrollHeight, 112)}px`;
		inputEl.style.overflowY = inputEl.scrollHeight > 112 ? 'auto' : 'hidden';
	});

	$effect(() => {
		const len = aiStore.messages.length;
		const loading = aiStore.isLoading;
		if ((len > 0 || loading) && messagesContainer) {
			queueMicrotask(() => {
				if (messagesContainer) {
					messagesContainer.scrollTop = messagesContainer.scrollHeight;
				}
			});
		}
	});

	onDestroy(() => {
		stopVoiceInput(true);
	});

	function handleWindowKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && uiStore.aiOpen) {
			uiStore.closeAi();
		}
	}

	$effect(() => {
		if (!uiStore.aiOpen) return;
		return pushBackLayer('ai-drawer', () => uiStore.closeAi());
	});

	async function submitPrompt(raw?: string) {
		if (isListening) stopVoiceInput();
		voiceHint = null;
		const text = (raw ?? promptInput).trim();
		if (!text || aiStore.isLoading) return;
		if (!raw) promptInput = '';
		await aiStore.sendMessage(text);
	}

	function handleTextareaKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter' && !event.shiftKey) {
			event.preventDefault();
			if (event.isComposing || event.keyCode === 229) return;
			void submitPrompt();
		}
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if uiStore.aiOpen}
	<div class="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
		<button
			type="button"
			aria-label={t('close')}
			onclick={() => uiStore.closeAi()}
			in:fade={{ duration: uiStore.isMobile ? 200 : 110 }}
			out:fade={{ duration: uiStore.isMobile ? 170 : 90 }}
			class="fixed inset-0 bg-black/45 sm:bg-black/35 sm:backdrop-blur-[1px]"
		></button>

		<div
			role="dialog"
			aria-modal="true"
			aria-label={t('aiAssistant')}
			in:fly={{ y: uiStore.isMobile ? 320 : 0, duration: uiStore.isMobile ? 240 : 110, opacity: uiStore.isMobile ? 1 : 0, easing: cubicOut }}
			out:fly={{ y: uiStore.isMobile ? 320 : 0, duration: uiStore.isMobile ? 190 : 90, opacity: uiStore.isMobile ? 1 : 0, easing: cubicIn }}
			class="relative z-10 flex max-h-[85dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t bg-background shadow-2xl sm:h-[600px] sm:max-h-[85dvh] sm:max-w-xl sm:rounded-xl sm:border"
		>
			<header class="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-3">
				<div class="flex min-w-0 items-center gap-2">
					<Sparkles class="size-4 shrink-0 text-primary" />
					<h2 class="truncate text-sm font-semibold">{t('aiAssistant')}</h2>
					<span class="hidden truncate rounded bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground sm:inline">
						{PROVIDER_DEFAULTS[aiStore.config.provider].label}
					</span>
				</div>
				<div class="flex items-center gap-1">
					{#if aiStore.messages.length > 0}
						<Button
							variant="ghost"
							size="icon"
							class="size-7"
							title={t('aiClearChat')}
							aria-label={t('aiClearChat')}
							onclick={() => aiStore.clearChat()}
						>
							<Eraser class="size-3.5" />
						</Button>
					{/if}
					<Button
						variant="ghost"
						size="icon"
						class="size-7"
						title={t('aiConfigure')}
						aria-label={t('aiConfigure')}
						onclick={() => {
							uiStore.closeAi();
							uiStore.openSettings('ai');
						}}
					>
						<Settings class="size-3.5" />
					</Button>
					<Button
						variant="ghost"
						size="icon"
						class="size-7"
						title={t('close')}
						aria-label={t('close')}
						onclick={() => uiStore.closeAi()}
					>
						<X class="size-4" />
					</Button>
				</div>
			</header>

			<div bind:this={messagesContainer} class="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
				{#if aiStore.messages.length === 0}
					{#if needsSetup}
						<div class="mx-auto my-6 max-w-md space-y-4 rounded-xl border bg-card p-5 text-center shadow-xs">
							<div class="mx-auto flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
								<Sparkles class="size-5" />
							</div>
							<div class="space-y-1.5">
								<p class="text-sm font-semibold">{t('aiSetupTitle')}</p>
								<p class="text-xs leading-relaxed text-muted-foreground">{t('aiSetupDesc')}</p>
							</div>
							<button
								type="button"
								onclick={() => {
									uiStore.closeAi();
									uiStore.openSettings('plus');
								}}
								class="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-[11px] font-medium text-primary transition-colors hover:bg-primary/10 cursor-pointer"
							>
								<Sparkles class="size-3.5 shrink-0" />
								<span>{t('aiSetupPlusTeaser')}</span>
							</button>
							<div class="flex flex-col gap-2 pt-1">
								<Button
									type="button"
									size="sm"
									class="h-8 text-xs"
									onclick={() => {
										aiStore.settingsTab = 'connection';
										uiStore.closeAi();
										uiStore.openSettings('ai');
									}}
								>
									<Settings class="size-3.5" />
									{t('aiConfigure')}
								</Button>
								{#if !PROVIDER_DEFAULTS[aiStore.config.provider].requiresKey}
									<button
										type="button"
										onclick={() => aiStore.markConfigured()}
										class="text-[11px] text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
									>
										{t('aiSetupUseLocal')}
									</button>
								{/if}
							</div>
						</div>
					{:else}
						<div class="space-y-4 py-6">
							{#if needsMemoryIntro}
								<div class="space-y-1.5 rounded-xl border bg-card p-4">
									<div class="flex items-center gap-2">
										<Brain class="size-3.5 shrink-0 text-muted-foreground" />
										<p class="text-xs font-semibold text-foreground">{t('aiMemoryIntroTitle')}</p>
									</div>
									<p class="text-xs leading-relaxed text-muted-foreground">
										{t('aiMemoryIntroDesc')}
									</p>
									<p class="border-l-2 border-border pl-2.5 text-[11px] leading-relaxed text-muted-foreground/85">
										{t('aiMemoryIntroExample')}
									</p>
								</div>
							{:else}
								<div class="space-y-1 text-center">
									<p class="text-sm font-medium">{t('aiEmptyTitle')}</p>
									<p class="text-xs leading-relaxed text-muted-foreground">{t('aiEmptyHint')}</p>
								</div>
							{/if}
							<div class="flex flex-col gap-2">
								{#each quickSuggestions as suggestion (suggestion.label)}
									<button
										type="button"
										onclick={() => void submitPrompt(suggestion.prompt)}
										class={cn(
											'flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors hover:bg-accent cursor-pointer',
											suggestion.highlight
												? 'border-primary/30 bg-primary/5 text-foreground'
												: 'bg-card text-foreground'
										)}
									>
										<span class="min-w-0 flex-1">{suggestion.label}</span>
										{#if suggestion.highlight}
											<Sparkles class="size-3.5 shrink-0 text-primary" />
										{/if}
									</button>
								{/each}
							</div>
						</div>
					{/if}
				{:else}
					{#each aiStore.messages as msg (msg.id)}
						{#if msg.role === 'user'}
							<div class="flex justify-end">
								<div class="max-w-[85%] rounded-xl border bg-muted/70 px-3 py-2 text-xs text-foreground">
									<p class="whitespace-pre-wrap">{msg.content}</p>
								</div>
							</div>
						{:else}
							<div class="space-y-2">
								{#if msg.content && msg.content !== '...'}
									<div class="group relative rounded-xl border bg-card py-2.5 pl-3 pr-9">
										<button
											type="button"
											title={copiedMessageId === msg.id ? t('aiCopiedReply') : t('aiCopyReply')}
											aria-label={copiedMessageId === msg.id ? t('aiCopiedReply') : t('aiCopyReply')}
											onclick={() => void copyAssistantMessage(msg)}
											class="absolute top-2 right-2 inline-flex size-6 items-center justify-center rounded-md text-muted-foreground/60 transition-colors hover:bg-accent hover:text-foreground cursor-pointer"
										>
											{#if copiedMessageId === msg.id}
												<Check class="size-3.5 text-emerald-600 dark:text-emerald-400" />
											{:else}
												<Copy class="size-3.5" />
											{/if}
										</button>
										<AiMarkdownMessage content={msg.content} />
									</div>
								{/if}

								{#if msg.memoryChange && msg.memoryChange.applied.length > 0}
									<div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/35 px-2.5 py-1.5 text-[11px]">
										<div class="flex min-w-0 flex-1 items-start gap-1.5">
											<Brain class="mt-0.5 size-3.5 shrink-0 text-primary" />
											<span
												class={cn(
													'min-w-0 text-muted-foreground',
													msg.memoryChange.undone && 'line-through opacity-60'
												)}
											>
												<strong class="font-medium text-foreground">
													{msg.memoryChange.undone ? t('aiMemoryReverted') : t('aiMemoryUpdated')}:
												</strong>
												{msg.memoryChange.applied.map((c) => c.text).join(' · ')}
											</span>
										</div>
										<div class="flex shrink-0 items-center gap-1">
											{#if !msg.memoryChange.undone}
												<button
													type="button"
													onclick={() => void aiStore.undoMemoryChange(msg.id)}
													class="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer"
												>
													<Undo2 class="size-3" />
													{t('undo')}
												</button>
											{/if}
											<button
												type="button"
												onclick={() => {
													aiStore.settingsTab = 'memory';
													uiStore.closeAi();
													uiStore.openSettings('ai');
												}}
												class="rounded px-1.5 py-0.5 text-[11px] font-medium text-primary transition-colors hover:bg-accent cursor-pointer"
											>
												{t('edit')}
											</button>
										</div>
									</div>
								{/if}

								{#if msg.actions && msg.actions.length > 0}
									{@const selected = msg.selectedIndices ?? []}
									{@const actionGroups = groupMessageActions(msg)}
									<div class="space-y-2 rounded-xl border bg-muted/30 p-3">
										<div class="flex flex-wrap items-center justify-between gap-2">
											<div class="flex flex-wrap items-center gap-1.5">
												<span class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
													{t('aiProposedActions')} ({msg.actions.length})
												</span>
												{#if msg.proposalSummary && msg.proposalSummary.conflictCount > 0 && !msg.applied && !msg.cancelled}
													<span class="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
														<TriangleAlert class="size-3" />
														{msg.proposalSummary.conflictCount}
													</span>
												{/if}
											</div>
											{#if msg.applied && msg.applySummary}
												<span class="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
													<Check class="size-3" />
													{msg.applySummary}
												</span>
											{:else if msg.cancelled}
												<span class="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
													<X class="size-3" />
													{t('aiCancelled')}
												</span>
											{/if}
										</div>

										<div class="space-y-2">
											{#each actionGroups as group (group.key)}
												<div class="space-y-1.5">
													{#if group.dateLabel}
														<div class="px-0.5 text-[11px] font-medium text-muted-foreground">
															{group.dateLabel}
														</div>
													{/if}
													{#each group.items as { action, idx } (`${msg.id}-${idx}`)}
														{@const checked = selected.includes(idx)}
														{@const diff = msg.actionDiffs?.[idx]}
														{@const warnings = msg.actionWarnings?.[idx]}
														{@const cardDisplay = getActionCardDisplay(action, msg, idx)}
														<div
															class={cn(
																'flex items-start gap-2 rounded-lg border bg-background px-2.5 py-2 text-xs',
																action.type === 'delete_task' && 'border-destructive/30',
																warnings && warnings.length > 0 && !msg.applied && !msg.cancelled && 'border-amber-500/40'
															)}
														>
															<div class="pt-0.5">
																<Checkbox
																	{checked}
																	disabled={Boolean(msg.applied || msg.applying || msg.cancelled)}
																	onCheckedChange={() => aiStore.toggleActionSelection(msg.id, idx)}
																/>
															</div>
															<div class="min-w-0 flex-1 space-y-0.5">
																<span
																	class={cn(
																		'block leading-snug',
																		action.type === 'delete_task' && 'text-destructive',
																		msg.cancelled && 'opacity-55 line-through'
																	)}
																>
																	{cardDisplay.title}
																</span>
																{#if cardDisplay.subtitle}
																	<div class="text-[11px] text-muted-foreground">
																		{cardDisplay.subtitle}
																	</div>
																{/if}
																{#if warnings && warnings.length > 0 && !msg.applied && !msg.cancelled}
																	{#each warnings as warning (warning)}
																		<div class="flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400">
																			<TriangleAlert class="size-3 shrink-0" />
																			<span>{warning}</span>
																		</div>
																	{/each}
																{/if}
															</div>
														</div>
													{/each}
												</div>
											{/each}
										</div>

										{#if !msg.applied && !msg.cancelled}
											<div class="flex items-center justify-end gap-2 pt-1">
												<Button
													variant="ghost"
													size="sm"
													class="h-7 text-xs text-muted-foreground hover:text-foreground"
													disabled={Boolean(msg.applying)}
													onclick={() => aiStore.cancelMessageActions(msg.id)}
												>
													{t('cancel')}
												</Button>
												<Button
													size="sm"
													class="h-7 text-xs"
													disabled={Boolean(msg.applying) || selected.length === 0}
													onclick={() => void aiStore.applyMessageActions(msg.id)}
												>
													<Check class="size-3.5" />
													{t('aiApplySelected')} ({selected.length})
												</Button>
											</div>
										{/if}
									</div>
								{/if}
							</div>
						{/if}
					{/each}

					{#if aiStore.isLoading}
						<div class="flex items-center gap-2 text-xs text-muted-foreground">
							<Sparkles class="size-3.5 animate-pulse" />
							<span>{aiStore.loadingStatus ?? t('aiThinking')}</span>
						</div>
					{/if}
				{/if}

				{#if aiStore.error}
					<div class="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
						{aiStore.error}
					</div>
				{/if}
			</div>

			<form
				onsubmit={(e) => {
					e.preventDefault();
					void submitPrompt();
				}}
				class="shrink-0 border-t border-border/60 bg-background/95 px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]"
			>
				{#if isListening || voiceHint}
					<div
						role="status"
						aria-live="polite"
						class="mb-2 flex items-center justify-between gap-2 px-2 text-[11px] text-muted-foreground"
					>
						<div class="flex min-w-0 items-center gap-1.5">
							{#if isListening}
								<span
									class="size-2 shrink-0 animate-pulse rounded-full bg-destructive"
									aria-hidden="true"
								></span>
								<span class="truncate font-medium text-foreground">{t('aiVoiceListening')}</span>
							{:else if voiceHint}
								<span class="leading-snug">{voiceHint}</span>
							{/if}
						</div>
						{#if !isListening && voiceHint}
							<button
								type="button"
								aria-label={t('close')}
								onclick={() => (voiceHint = null)}
								class="shrink-0 cursor-pointer rounded-full p-0.5 text-muted-foreground/80 transition-colors hover:bg-muted hover:text-foreground"
							>
								<X class="size-3" aria-hidden="true" />
							</button>
						{/if}
					</div>
				{/if}

				<div
					class={cn(
						'flex items-end gap-1.5 rounded-[24px] border border-border/80 bg-muted/40 py-1.5 pr-1.5 pl-4 shadow-xs transition-colors focus-within:border-foreground/30 focus-within:bg-card',
						isListening && 'border-destructive/50 bg-card ring-2 ring-destructive/20'
					)}
				>
					<label for="ai-prompt-input" class="sr-only">{t('aiInputPlaceholder')}</label>
					<textarea
						id="ai-prompt-input"
						name="prompt"
						bind:this={inputEl}
						bind:value={promptInput}
						rows={1}
						enterkeyhint="send"
						placeholder={t('aiInputPlaceholder')}
						onkeydown={handleTextareaKeydown}
						oninput={() => {
							if (voiceHint) voiceHint = null;
						}}
						class="min-h-8 max-h-28 w-full min-w-0 flex-1 resize-none overflow-x-hidden overflow-y-hidden bg-transparent py-1.5 text-sm leading-5 outline-none [overflow-wrap:anywhere] placeholder:truncate placeholder:text-muted-foreground/70 sm:text-[13px]"
					></textarea>

					<div class="flex shrink-0 items-center gap-1.5">
						{#if voiceAvailable}
							<Button
								type="button"
								variant={isListening ? 'destructive' : 'ghost'}
								size="icon"
								class={cn(
									'size-9 shrink-0 rounded-full transition-all sm:size-8',
									!isListening &&
										'text-muted-foreground hover:bg-background hover:text-foreground',
									isListening && 'animate-pulse shadow-sm'
								)}
								title={isListening ? t('aiVoiceStop') : t('aiVoiceStart')}
								aria-label={isListening ? t('aiVoiceStop') : t('aiVoiceStart')}
								aria-pressed={isListening}
								disabled={aiStore.isLoading}
								onclick={toggleVoiceInput}
							>
								{#if isListening}
									<Square class="size-3 fill-current" aria-hidden="true" />
								{:else}
									<Mic class="size-4" aria-hidden="true" />
								{/if}
							</Button>
						{/if}

						<Button
							type="submit"
							size="icon"
							class="size-9 shrink-0 rounded-full shadow-xs transition-transform active:scale-95 disabled:opacity-35 sm:size-8"
							title={t('aiSend')}
							aria-label={t('aiSend')}
							disabled={aiStore.isLoading || !promptInput.trim()}
						>
							<ArrowUp class="size-4" aria-hidden="true" />
						</Button>
					</div>
				</div>
			</form>
		</div>
	</div>
{/if}
