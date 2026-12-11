<script lang="ts">
	import Check from 'lucide-svelte/icons/check';
	import TriangleAlert from 'lucide-svelte/icons/triangle-alert';
	import X from 'lucide-svelte/icons/x';
	import type { AiChatMessage } from '$lib/ai/types';
	import { Button } from '$lib/components/ui/button';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { t } from '$lib/i18n';
	import { aiStore } from '$lib/stores/ai.svelte';
	import { cn } from '$lib/utils';
	import { getActionCardDisplay, groupMessageActions } from './ai-suggestions';

	interface Props {
		msg: AiChatMessage;
	}

	let { msg }: Props = $props();

	const selected = $derived(msg.selectedIndices ?? []);
	const actionGroups = $derived(groupMessageActions(msg));
</script>

{#if msg.actions && msg.actions.length > 0}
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
