<script lang="ts">
	import Check from 'lucide-svelte/icons/check';
	import Eraser from 'lucide-svelte/icons/eraser';
	import Send from 'lucide-svelte/icons/send';
	import Settings from 'lucide-svelte/icons/settings';
	import Sparkles from 'lucide-svelte/icons/sparkles';
	import X from 'lucide-svelte/icons/x';
	import { describeAiAction, PROVIDER_DEFAULTS } from '$lib/ai/client';
	import type { AiChatMessage, AiProposedAction } from '$lib/ai/types';
	import { Button } from '$lib/components/ui/button';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { i18n, t } from '$lib/i18n';
	import { aiStore } from '$lib/stores/ai.svelte';
	import { plannerStore } from '$lib/stores/planner.svelte';
	import { uiStore } from '$lib/stores/ui.svelte';
	import { cn } from '$lib/utils';

	let promptInput = $state('');
	let inputEl = $state<HTMLTextAreaElement | null>(null);
	let messagesContainer = $state<HTMLElement | null>(null);

	function describeActionForMessage(action: AiProposedAction, msg: AiChatMessage): string {
		return describeAiAction(action, {
			getTaskTitle: (id: string) =>
				plannerStore.getTaskByIdFromCache(id)?.title ?? msg.resolvedTitles?.[id] ?? null,
			getListTitle: (id: string) =>
				plannerStore.getListTitleById(id) ?? msg.resolvedTitles?.[id] ?? null,
			locale: i18n.locale,
			timeFormat: uiStore.timeFormat
		});
	}

	$effect(() => {
		if (uiStore.aiOpen) {
			queueMicrotask(() => {
				inputEl?.focus();
			});
		}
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

	function handleWindowKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && uiStore.aiOpen) {
			uiStore.closeAi();
		}
	}

	async function submitPrompt(raw?: string) {
		const text = (raw ?? promptInput).trim();
		if (!text || aiStore.isLoading) return;
		if (!raw) promptInput = '';
		await aiStore.sendMessage(text);
	}

	function handleTextareaKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter' && !event.shiftKey) {
			event.preventDefault();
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
			class="fixed inset-0 bg-black/35 backdrop-blur-[1px]"
		></button>

		<div
			role="dialog"
			aria-modal="true"
			aria-label={t('aiAssistant')}
			class="relative z-10 flex max-h-[85dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t bg-background shadow-2xl sm:h-[600px] sm:max-h-[85dvh] sm:max-w-xl sm:rounded-xl sm:border"
		>
			<!-- Cabecera -->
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
							uiStore.openSettings();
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

			<!-- Mensajes -->
			<div bind:this={messagesContainer} class="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
				{#if aiStore.messages.length === 0}
					<div class="space-y-4 py-6">
						<div class="space-y-1 text-center">
							<p class="text-sm font-medium">{t('aiEmptyTitle')}</p>
							<p class="text-xs leading-relaxed text-muted-foreground">{t('aiEmptyHint')}</p>
						</div>
						<div class="flex flex-col gap-2">
							{#each [t('aiPromptToday'), t('aiPromptCreateSample'), t('aiPromptScheduleToday')] as sample (sample)}
								<button
									type="button"
									onclick={() => void submitPrompt(sample)}
									class="rounded-lg border bg-card px-3 py-2 text-left text-xs text-foreground transition-colors hover:bg-accent cursor-pointer"
								>
									{sample}
								</button>
							{/each}
						</div>
					</div>
				{:else}
					{#each aiStore.messages as msg (msg.id)}
						{#if msg.role === 'user'}
							<div class="flex justify-end">
								<div class="max-w-[85%] rounded-xl bg-primary px-3 py-2 text-xs text-primary-foreground">
									<p class="whitespace-pre-wrap">{msg.content}</p>
								</div>
							</div>
						{:else}
							<div class="space-y-2">
								{#if !msg.actions || msg.actions.length === 0}
									<div class="rounded-xl border bg-card px-3 py-2.5 text-xs leading-relaxed">
										<p class="whitespace-pre-wrap">{msg.content}</p>
									</div>
								{/if}

								{#if msg.actions && msg.actions.length > 0}
									{@const selected = msg.selectedIndices ?? []}
									<div class="space-y-2 rounded-xl border bg-muted/30 p-3">
										<div class="flex items-center justify-between gap-2">
											<span class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
												{t('aiProposedActions')} ({msg.actions.length})
											</span>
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

										<div class="space-y-1.5">
											{#each msg.actions as action, idx (`${msg.id}-${idx}`)}
												{@const checked = selected.includes(idx)}
												<div
													class={cn(
														'flex items-start gap-2 rounded-lg border bg-background px-2.5 py-2 text-xs',
														action.type === 'delete_task' && 'border-destructive/30'
													)}
												>
													<div class="pt-0.5">
														<Checkbox
															{checked}
															disabled={Boolean(msg.applied || msg.applying || msg.cancelled)}
															onCheckedChange={() => aiStore.toggleActionSelection(msg.id, idx)}
														/>
													</div>
													<span
														class={cn(
															'min-w-0 flex-1 leading-snug',
															action.type === 'delete_task' && 'text-destructive',
															msg.cancelled && 'opacity-55 line-through'
														)}
													>
														{describeActionForMessage(action, msg)}
													</span>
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
							<span>{t('aiThinking')}</span>
						</div>
					{/if}
				{/if}

				{#if aiStore.error}
					<div class="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
						{aiStore.error}
					</div>
				{/if}
			</div>

			<!-- Entrada -->
			<form
				onsubmit={(e) => {
					e.preventDefault();
					void submitPrompt();
				}}
				class="shrink-0 border-t bg-background p-3"
			>
				<div class="flex items-end gap-2 rounded-lg border bg-card p-2">
					<textarea
						bind:this={inputEl}
						bind:value={promptInput}
						rows={2}
						placeholder={t('aiInputPlaceholder')}
						onkeydown={handleTextareaKeydown}
						class="min-h-[38px] max-h-28 min-w-0 flex-1 resize-none bg-transparent text-xs outline-none placeholder:text-muted-foreground/70"
					></textarea>
					<Button
						type="submit"
						size="icon"
						class="size-8 shrink-0"
						aria-label={t('aiSend')}
						disabled={aiStore.isLoading || !promptInput.trim()}
					>
						<Send class="size-3.5" />
					</Button>
				</div>
			</form>
		</div>
	</div>
{/if}
