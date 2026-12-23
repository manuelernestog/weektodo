<script lang="ts">
	import { t, type TranslationKey } from '$lib/i18n';

	const isMac =
		typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
	const modKey = isMac ? '⌘' : 'Ctrl';
	const altKey = isMac ? '⌥ Option' : 'Alt';

	interface ShortcutItem {
		labelKey: TranslationKey;
		combos: string[][];
	}

	const navigationShortcuts: ShortcutItem[] = [
		{ labelKey: 'shortcutLayoutWeek', combos: [['1']] },
		{ labelKey: 'shortcutLayoutSplit', combos: [['2']] },
		{ labelKey: 'shortcutLayoutLists', combos: [['3']] },
		{ labelKey: 'shortcutToggleWeekView', combos: [['V']] },
		{ labelKey: 'shortcutGoToday', combos: [['T']] },
		{ labelKey: 'shortcutChangeWeek', combos: [[altKey, '←'], [altKey, '→']] },
		{ labelKey: 'shortcutSwitchBoards', combos: [['Ctrl', 'Tab'], ['Ctrl', 'Shift', 'Tab']] }
	];

	const toolShortcuts: ShortcutItem[] = [
		{ labelKey: 'shortcutToggleAddKind', combos: [[modKey, 'E']] },
		{ labelKey: 'shortcutSearch', combos: [[modKey, 'K'], ['/']] },
		{ labelKey: 'shortcutAiAssistant', combos: [[modKey, 'J']] },
		{ labelKey: 'shortcutSettings', combos: [[modKey, ',']] },
		{ labelKey: 'shortcutZoom', combos: [[modKey, '+'], [modKey, '-'], [modKey, '0']] },
		{ labelKey: 'shortcutPrint', combos: [[modKey, 'P']] },
		{ labelKey: 'shortcutCloseModal', combos: [['Esc']] }
	];
</script>

{#snippet shortcutGroup(titleKey: TranslationKey, items: ShortcutItem[])}
	<div class="space-y-2">
		<h4 class="text-[11px] font-medium text-muted-foreground">{t(titleKey)}</h4>
		<div class="divide-y rounded-lg border bg-card">
			{#each items as item (item.labelKey)}
				<div class="flex items-center justify-between gap-3 px-3.5 py-2.5">
					<span class="text-xs font-medium text-foreground">{t(item.labelKey)}</span>
					<div class="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
						{#each item.combos as combo, comboIdx (comboIdx)}
							{#if comboIdx > 0}
								<span class="text-[10px] text-muted-foreground">/</span>
							{/if}
							<span class="inline-flex items-center gap-0.5">
								{#each combo as key, keyIdx (keyIdx)}
									{#if keyIdx > 0}
										<span class="text-[10px] text-muted-foreground/70">+</span>
									{/if}
									<kbd
										class="inline-flex h-5 min-w-5 items-center justify-center rounded border border-border/80 bg-muted/60 px-1.5 font-mono text-[11px] font-medium text-foreground shadow-[0_1px_0_0_rgba(0,0,0,0.06)]"
									>
										{key}
									</kbd>
								{/each}
							</span>
						{/each}
					</div>
				</div>
			{/each}
		</div>
	</div>
{/snippet}

<div class="space-y-4">
	<h3 class="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
		{t('sectionShortcuts')}
	</h3>

	{@render shortcutGroup('shortcutsGroupNavigation', navigationShortcuts)}
	{@render shortcutGroup('shortcutsGroupTools', toolShortcuts)}
</div>
