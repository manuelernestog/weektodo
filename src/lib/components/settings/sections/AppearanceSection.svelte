<script lang="ts">
  import Check from "lucide-svelte/icons/check";
  import Moon from "lucide-svelte/icons/moon";
  import Sun from "lucide-svelte/icons/sun";
  import { Button } from "$lib/components/ui/button";
  import { Switch } from "$lib/components/ui/switch";
  import { ACCENT_COLORS } from "$lib/domain/colors";
  import { formatHourLabel } from "$lib/domain/dates";
  import { i18n, t } from "$lib/i18n";
  import { uiStore } from "$lib/stores/ui.svelte";
  import { cn } from "$lib/utils";

  const orderedWeekdays = $derived(uiStore.weekStartsOn === 0 ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6, 0]);
  const dayChips = $derived(
    i18n.locale === "es" ? ["D", "L", "M", "X", "J", "V", "S"] : ["S", "M", "T", "W", "T", "F", "S"],
  );
</script>

<div class="space-y-3">
  <h3 class="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
    {t("sectionAppearance")}
  </h3>
  <div class="divide-y rounded-lg border bg-card">
    <div class="flex items-center justify-between gap-3 p-3.5">
      <span class="text-xs font-medium">{t("uiStyle")}</span>
      <div class="inline-flex rounded-md border bg-muted/40 p-0.5">
        <Button
          variant={uiStore.uiStyle === "paper" ? "secondary" : "ghost"}
          size="sm"
          class="h-7 px-2.5 text-xs"
          onclick={() => uiStore.setUiStyle("paper")}
        >
          {t("uiStylePaper")}
        </Button>
        <Button
          variant={uiStore.uiStyle === "cards" ? "secondary" : "ghost"}
          size="sm"
          class="h-7 px-2.5 text-xs"
          onclick={() => uiStore.setUiStyle("cards")}
        >
          {t("uiStyleCards")}
        </Button>
      </div>
    </div>

    <div class="flex items-center justify-between gap-3 p-3.5">
      <span class="text-xs font-medium">{t("theme")}</span>
      <div class="inline-flex rounded-md border bg-muted/40 p-0.5">
        <Button
          variant={!uiStore.darkMode ? "secondary" : "ghost"}
          size="sm"
          class="h-7 px-2.5 text-xs"
          onclick={() => uiStore.setDarkMode(false)}
        >
          <Sun class="size-3.5" />
          {t("themeLight")}
        </Button>
        <Button
          variant={uiStore.darkMode ? "secondary" : "ghost"}
          size="sm"
          class="h-7 px-2.5 text-xs"
          onclick={() => uiStore.setDarkMode(true)}
        >
          <Moon class="size-3.5" />
          {t("themeDark")}
        </Button>
      </div>
    </div>

    <div class="flex flex-wrap items-center justify-between gap-3 p-3.5">
      <span class="text-xs font-medium">{t("accentColor")}</span>
      <div class="flex items-center gap-1.5" role="radiogroup" aria-label={t("accentColor")}>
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
              "relative flex size-6 items-center justify-center rounded-full border transition-all cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card",
              active
                ? "scale-105 border-foreground/30 ring-2 ring-ring ring-offset-2 ring-offset-card"
                : "border-border/80 hover:scale-105",
            )}
            style:background-color={swatch}
          >
            {#if active}
              <Check
                class={cn(
                  "size-3 stroke-[2.5]",
                  preset.id === "amber" || (preset.id === "neutral" && uiStore.darkMode) ? "text-neutral-900" : "text-white",
                )}
              />
            {/if}
          </button>
        {/each}
      </div>
    </div>

    <div class="flex items-center justify-between gap-3 p-3.5">
      <div class="space-y-0.5">
        <span class="text-xs font-medium">{t("compactTasks")}</span>
        <p class="text-[11px] text-muted-foreground">{t("compactTasksDesc")}</p>
      </div>
      <Switch checked={uiStore.compactTasks} onCheckedChange={(val) => uiStore.setCompactTasks(Boolean(val))} />
    </div>

    <div class="flex items-center justify-between gap-3 p-3.5">
      <span class="text-xs font-medium">{t("plannerView")}</span>
      <div class="inline-flex rounded-md border bg-muted/40 p-0.5">
        <Button
          variant={uiStore.weekViewMode === "list" ? "secondary" : "ghost"}
          size="sm"
          class="h-7 px-2.5 text-xs"
          onclick={() => uiStore.setWeekViewMode("list")}
        >
          {t("viewList")}
        </Button>
        <Button
          variant={uiStore.weekViewMode === "blocks" ? "secondary" : "ghost"}
          size="sm"
          class="h-7 px-2.5 text-xs"
          onclick={() => uiStore.setWeekViewMode("blocks")}
        >
          {t("viewBlocks")}
        </Button>
      </div>
    </div>

    <div class="flex flex-wrap items-center justify-between gap-3 p-3.5">
      <span class="text-xs font-medium">{t("visibleWeekdays")}</span>
      <div class="flex items-center gap-1">
        {#each orderedWeekdays as dayNum (dayNum)}
          {@const active = uiStore.visibleDays.includes(dayNum)}
          {@const isLastActive = active && uiStore.visibleDays.length <= 1}
          <button
            type="button"
            disabled={isLastActive}
            onclick={() => uiStore.toggleVisibleDay(dayNum)}
            class={cn(
              "flex size-7 items-center justify-center rounded-md border text-xs font-medium transition-colors",
              active
                ? "border-primary/40 bg-primary text-primary-foreground"
                : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground",
              isLastActive ? "opacity-70 cursor-not-allowed" : "cursor-pointer",
            )}
          >
            {dayChips[dayNum]}
          </button>
        {/each}
      </div>
    </div>

    <div class="flex flex-wrap items-center justify-between gap-3 p-3.5">
      <span class="text-xs font-medium">{t("boardColumns")}</span>
      <div class="flex items-center gap-2">
        <div class="inline-flex rounded-md border bg-muted/40 p-0.5">
          <Button
            variant={uiStore.boardColumnsMode === "match_days" ? "secondary" : "ghost"}
            size="sm"
            class="h-7 px-2.5 text-xs"
            onclick={() => uiStore.setBoardColumnsMode("match_days")}
          >
            {t("boardColumnsMatchDays")}
          </Button>
          <Button
            variant={uiStore.boardColumnsMode === "custom" ? "secondary" : "ghost"}
            size="sm"
            class="h-7 px-2.5 text-xs"
            onclick={() => uiStore.setBoardColumnsMode("custom")}
          >
            {t("boardColumnsCustom")}
          </Button>
        </div>
        {#if uiStore.boardColumnsMode === "custom"}
          <select
            aria-label={t("boardColumns")}
            value={uiStore.boardColumnsCount}
            onchange={(e) => uiStore.setBoardColumnsCount(Number((e.currentTarget as HTMLSelectElement).value))}
            class="h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none focus:border-foreground/45"
          >
            {#each [2, 3, 4, 5, 6, 7, 8, 9, 10] as cols (cols)}
              <option value={cols}>{cols}</option>
            {/each}
          </select>
        {/if}
      </div>
    </div>

    <div class="flex flex-wrap items-center justify-between gap-3 p-3.5">
      <span class="text-xs font-medium">{t("blocksTimeRange")}</span>
      <div class="flex items-center gap-2 text-xs">
        <label class="flex items-center gap-1.5 text-muted-foreground">
          <span>{t("startHour")}</span>
          <select
            value={uiStore.blockStartHour}
            onchange={(e) => uiStore.setBlockStartHour(Number((e.currentTarget as HTMLSelectElement).value))}
            class="h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none focus:border-foreground/45"
          >
            {#each Array.from({ length: 23 }, (_, i) => i) as hour (hour)}
              <option value={hour}>{formatHourLabel(hour, uiStore.timeFormat)}</option>
            {/each}
          </select>
        </label>
        <label class="flex items-center gap-1.5 text-muted-foreground">
          <span>{t("endHour")}</span>
          <select
            value={uiStore.blockEndHour}
            onchange={(e) => uiStore.setBlockEndHour(Number((e.currentTarget as HTMLSelectElement).value))}
            class="h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none focus:border-foreground/45"
          >
            {#each Array.from({ length: 23 }, (_, i) => i + 1) as hour (hour)}
              <option value={hour}>{formatHourLabel(hour, uiStore.timeFormat)}</option>
            {/each}
          </select>
        </label>
      </div>
    </div>

    <div class="flex items-center justify-between gap-3 p-3.5">
      <div class="space-y-0.5">
        <span class="text-xs font-medium">{t("compactBlocks")}</span>
        <p class="text-[11px] text-muted-foreground">{t("compactBlocksDesc")}</p>
      </div>
      <Switch checked={uiStore.compactBlocks} onCheckedChange={(val) => uiStore.setCompactBlocks(Boolean(val))} />
    </div>
  </div>
</div>
