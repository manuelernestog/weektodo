<script lang="ts">
	import Cloud from 'lucide-svelte/icons/cloud';
	import ShieldCheck from 'lucide-svelte/icons/shield-check';
	import Sparkles from 'lucide-svelte/icons/sparkles';
	import Zap from 'lucide-svelte/icons/zap';
	import { Button } from '$lib/components/ui/button';
	import { t } from '$lib/i18n';
</script>

<div class="space-y-4">
	<div class="flex items-start justify-between gap-2">
		<div>
			<div class="flex items-center gap-2">
				<h3 class="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
					{t('plusTitle')}
				</h3>
				<span class="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
					{t('plusBadge')}
				</span>
			</div>
			<p class="mt-1 text-[11px] text-muted-foreground">{t('plusSubtitle')}</p>
		</div>
	</div>

	<div class="space-y-4 rounded-xl border border-primary/25 bg-card p-4 shadow-xs">
		<div class="flex items-center justify-between gap-2 border-b pb-3">
			<div class="flex items-center gap-2">
				<div class="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
					<Zap class="size-4" />
				</div>
				<div>
					<div class="text-xs font-semibold">{t('plusPlanLabel')}</div>
					<div class="text-[11px] text-muted-foreground">{t('plusPriceHint')}</div>
				</div>
			</div>
		</div>

		<div class="grid gap-3 sm:grid-cols-2">
			<div class="space-y-1.5 rounded-lg border bg-muted/20 p-3">
				<div class="flex items-center gap-2">
					<Cloud class="size-3.5 text-primary" />
					<span class="text-xs font-semibold">{t('plusCloudTitle')}</span>
				</div>
				<p class="text-[11px] leading-relaxed text-muted-foreground">{t('plusCloudDesc')}</p>
			</div>

			<div class="space-y-1.5 rounded-lg border bg-muted/20 p-3">
				<div class="flex items-center gap-2">
					<Sparkles class="size-3.5 text-primary" />
					<span class="text-xs font-semibold">{t('plusAiTitle')}</span>
				</div>
				<p class="text-[11px] leading-relaxed text-muted-foreground">{t('plusAiDesc')}</p>
			</div>
		</div>

		<div class="space-y-2 border-t pt-3">
			<Button type="button" size="sm" class="h-8 w-full text-xs" disabled>
				<Zap class="size-3.5" />
				{t('plusSubscribeBtn')} · {t('plusBadge')}
			</Button>
			<p class="text-center text-[11px] text-muted-foreground">{t('plusComingSoonHint')}</p>
		</div>
	</div>

	<div class="flex items-start gap-2.5 rounded-lg border bg-muted/20 p-3.5">
		<ShieldCheck class="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
		<div class="space-y-0.5">
			<div class="text-xs font-medium">{t('plusOpenSourceTitle')}</div>
			<p class="text-[11px] leading-relaxed text-muted-foreground">{t('plusOpenSourceDesc')}</p>
		</div>
	</div>
</div>
