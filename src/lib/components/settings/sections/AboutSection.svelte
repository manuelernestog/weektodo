<script lang="ts">
	import ExternalLink from 'lucide-svelte/icons/external-link';
	import Heart from 'lucide-svelte/icons/heart';
	import Zap from 'lucide-svelte/icons/zap';
	import appLogo from '$lib/assets/weektodo-logo.png';
	import { Button } from '$lib/components/ui/button';
	import { APP_INFO } from '$lib/domain/app-info';
	import { t } from '$lib/i18n';

	interface Props {
		onOpenPlus: () => void;
	}

	let { onOpenPlus }: Props = $props();
</script>

<div class="space-y-4">
	<div class="flex items-center gap-3">
		<img src={appLogo} alt={APP_INFO.name} class="size-11 shrink-0 rounded-xl object-contain" />
		<div class="min-w-0">
			<h3 class="text-sm font-semibold text-foreground">{APP_INFO.name}</h3>
			<p class="mt-0.5 text-[11px] text-muted-foreground">{t('aboutTagline')}</p>
		</div>
	</div>

	<div class="divide-y rounded-lg border bg-card">
		<div class="flex items-center justify-between gap-3 p-3.5">
			<span class="text-xs font-medium">{t('aboutVersion')}</span>
			<span class="rounded-md bg-muted px-2 py-0.5 font-mono text-[11px] text-foreground">
				v{APP_INFO.version}
			</span>
		</div>

		<div class="flex items-center justify-between gap-3 p-3.5">
			<span class="text-xs font-medium">{t('aboutDeveloper')}</span>
			<span class="text-xs text-muted-foreground">{APP_INFO.developer}</span>
		</div>

		<div class="flex items-center justify-between gap-3 p-3.5">
			<span class="text-xs font-medium">{t('aboutLicense')}</span>
			<span class="text-xs text-muted-foreground">{APP_INFO.license}</span>
		</div>
	</div>

	<div class="space-y-3 rounded-lg border bg-card p-3.5">
		<p class="text-[11px] leading-relaxed text-muted-foreground">{t('aboutDonateHint')}</p>
		<div class="flex flex-wrap items-center gap-1.5">
			<a
				href={APP_INFO.repositoryUrl}
				target="_blank"
				rel="noopener noreferrer"
				class="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-md border border-input bg-background px-2.5 text-[11px] font-medium transition-colors hover:bg-accent hover:text-accent-foreground"
			>
				<span>{t('aboutRepository')}</span>
				<ExternalLink class="size-3 text-muted-foreground" />
			</a>

			<a
				href={APP_INFO.donateUrl}
				target="_blank"
				rel="noopener noreferrer"
				class="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-md bg-primary px-2.5 text-[11px] font-medium text-primary-foreground transition-colors hover:bg-primary/90"
			>
				<Heart class="size-3" />
				<span>{t('aboutDonate')}</span>
			</a>

			<Button
				type="button"
				variant="outline"
				size="sm"
				class="h-7 gap-1 whitespace-nowrap px-2.5 text-[11px]"
				onclick={onOpenPlus}
			>
				<Zap class="size-3 text-primary" />
				{t('sectionPlus')}
			</Button>
		</div>
	</div>
</div>
