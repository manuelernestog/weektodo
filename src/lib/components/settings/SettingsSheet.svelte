<script lang="ts">
  import ArrowRight from "lucide-svelte/icons/arrow-right";
  import Bell from "lucide-svelte/icons/bell";
  import Check from "lucide-svelte/icons/check";
  import Cloud from "lucide-svelte/icons/cloud";
  import Copy from "lucide-svelte/icons/copy";
  import Database from "lucide-svelte/icons/database";
  import Download from "lucide-svelte/icons/download";
  import ExternalLink from "lucide-svelte/icons/external-link";
  import Eye from "lucide-svelte/icons/eye";
  import EyeOff from "lucide-svelte/icons/eye-off";
  import FolderOpen from "lucide-svelte/icons/folder-open";
  import Heart from "lucide-svelte/icons/heart";
  import Info from "lucide-svelte/icons/info";
  import Moon from "lucide-svelte/icons/moon";
  import RefreshCw from "lucide-svelte/icons/refresh-cw";
  import ShieldCheck from "lucide-svelte/icons/shield-check";
  import SlidersHorizontal from "lucide-svelte/icons/sliders-horizontal";
  import Sparkles from "lucide-svelte/icons/sparkles";
  import Sun from "lucide-svelte/icons/sun";
  import Trash2 from "lucide-svelte/icons/trash-2";
  import Upload from "lucide-svelte/icons/upload";
  import Workflow from "lucide-svelte/icons/workflow";
  import X from "lucide-svelte/icons/x";
  import Zap from "lucide-svelte/icons/zap";
  import appLogo from "$lib/assets/weektodo-logo.png";
  import { PROVIDER_DEFAULTS } from "$lib/ai/client";
  import { mcpStore } from "$lib/ai/mcp.svelte";
  import type { AiProviderId } from "$lib/ai/types";
  import { Button } from "$lib/components/ui/button";
  import { Switch } from "$lib/components/ui/switch";
  import { isTauriRuntime } from "$lib/db";
  import { APP_INFO } from "$lib/domain/app-info";
  import { isAutostartEnabled, setAutostartEnabled } from "$lib/domain/autostart";
  import { ACCENT_COLORS } from "$lib/domain/colors";
  import { formatHourLabel, todayDateKey } from "$lib/domain/dates";
  import { sendTaskReminder } from "$lib/domain/notifications";
  import { i18n, t, type TranslationKey } from "$lib/i18n";
  import { aiStore } from "$lib/stores/ai.svelte";
  import { plannerStore } from "$lib/stores/planner.svelte";
  import { syncStore, type SyncProviderId } from "$lib/stores/sync.svelte";
  import { uiStore } from "$lib/stores/ui.svelte";
  import { pickSyncFolder } from "$lib/sync/local-folder-adapter";
  import { cn } from "$lib/utils";

  type SectionId = "general" | "appearance" | "behavior" | "sync" | "ai" | "data" | "plus" | "about";

  const SECTIONS: { id: SectionId; labelKey: TranslationKey; icon: typeof SlidersHorizontal }[] = [
    { id: "general", labelKey: "sectionGeneral", icon: SlidersHorizontal },
    { id: "appearance", labelKey: "sectionAppearance", icon: Eye },
    { id: "behavior", labelKey: "sectionBehavior", icon: Workflow },
    { id: "sync", labelKey: "sectionSync", icon: Cloud },
    { id: "ai", labelKey: "sectionAi", icon: Sparkles },
    { id: "data", labelKey: "sectionData", icon: Database },
    { id: "plus", labelKey: "sectionPlus", icon: Zap },
    { id: "about", labelKey: "sectionAbout", icon: Info },
  ];

  let activeSection = $state<SectionId>("general");
  let aiPreviewCloud = $state(false);
  let aiTestMessage = $state<string | null>(null);
  let aiTestIsError = $state(false);
  let aiTesting = $state(false);
  let aiDetecting = $state(false);
  let statusMessage = $state<string | null>(null);
  let statusIsError = $state(false);
  let configMessage = $state<string | null>(null);
  let configIsError = $state(false);
  let notifMessage = $state<string | null>(null);
  let autostartEnabled = $state(false);
  let autostartBusy = $state(false);
  let fileInput = $state<HTMLInputElement | null>(null);
  let configFileInput = $state<HTMLInputElement | null>(null);

  let activeSyncProvider = $state<SyncProviderId | "weektodo_cloud">(syncStore.provider ?? "local_folder");
  let draftSyncFolder = $state(syncStore.folderPath);
  let draftWebDavUrl = $state(syncStore.webdavUrl);
  let draftWebDavUser = $state(syncStore.webdavUsername);
  let draftWebDavPass = $state(syncStore.webdavPassword);
  let draftGdriveClientId = $state(syncStore.gdriveClientId);
  let draftGdriveClientSecret = $state(syncStore.gdriveClientSecret);
  let draftSyncPassphrase = $state(syncStore.passphrase);
  let showSyncPassphrase = $state(false);
  let webdavTestMessage = $state<string | null>(null);
  let webdavTestIsError = $state(false);
  let webdavTesting = $state(false);

  let confirmClearAllOpen = $state(false);
  let clearingAll = $state(false);
  let draftMcpPort = $state(String(mcpStore.port));
  let mcpCopied = $state<"url" | "config" | "stdio" | null>(null);

  const showAutostartOption = isTauriRuntime();

  async function copyMcpText(kind: "url" | "config" | "stdio", value: string) {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    await navigator.clipboard.writeText(value);
    mcpCopied = kind;
    setTimeout(() => {
      if (mcpCopied === kind) mcpCopied = null;
    }, 1800);
  }

  $effect(() => {
    if (uiStore.settingsOpen) {
      activeSyncProvider = syncStore.provider ?? "local_folder";
      draftSyncFolder = syncStore.folderPath;
      draftWebDavUrl = syncStore.webdavUrl;
      draftWebDavUser = syncStore.webdavUsername;
      draftWebDavPass = syncStore.webdavPassword;
      draftGdriveClientId = syncStore.gdriveClientId;
      draftGdriveClientSecret = syncStore.gdriveClientSecret;
      draftSyncPassphrase = syncStore.passphrase;
      draftMcpPort = String(mcpStore.port);
      aiPreviewCloud = false;
      webdavTestMessage = null;
      if (showAutostartOption) {
        void isAutostartEnabled().then((val) => {
          autostartEnabled = val;
        });
      }
    } else {
      confirmClearAllOpen = false;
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
    const ok = await sendTaskReminder("WeekToDo", t("notificationTestSent"));
    notifMessage = ok ? t("notificationTestSent") : t("notificationDenied");
  }

  function handleWindowKeydown(event: KeyboardEvent) {
    if (event.key === "Escape" && uiStore.settingsOpen) {
      if (confirmClearAllOpen) {
        confirmClearAllOpen = false;
      } else {
        uiStore.closeSettings();
      }
    }
  }

  async function handleExport() {
    statusMessage = null;
    statusIsError = false;
    try {
      const payload = await plannerStore.exportBackup();
      const json = JSON.stringify(payload, null, 2);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `weektodo-v3-data-${todayDateKey()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      statusMessage = t("exportSuccess");
    } catch (err) {
      statusIsError = true;
      statusMessage = err instanceof Error ? err.message : t("importInvalid");
    }
  }

  async function handleFileChange(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    statusMessage = null;
    statusIsError = false;
    try {
      const text = await file.text();
      const result = await plannerStore.importBackup(text);
      statusMessage = `${t("importSuccess")}: ${result.lists} listas · ${result.tasks} tareas`;
    } catch (err) {
      statusIsError = true;
      statusMessage = err instanceof Error ? err.message : t("importInvalid");
    } finally {
      input.value = "";
    }
  }

  function handleExportConfig() {
    configMessage = null;
    configIsError = false;
    try {
      const payload = uiStore.exportPreferences(i18n.locale);
      const json = JSON.stringify(payload, null, 2);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `weektodo-settings-${todayDateKey()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      configMessage = t("exportAppConfigSuccess");
    } catch (err) {
      configIsError = true;
      configMessage = err instanceof Error ? err.message : t("importAppConfigInvalid");
    }
  }

  async function handleConfigFileChange(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    configMessage = null;
    configIsError = false;
    try {
      const text = await file.text();
      uiStore.importPreferences(text, (nextLocale) => i18n.setLocale(nextLocale));
      await plannerStore.refreshWeek();
      configMessage = t("importAppConfigSuccess");
    } catch {
      configIsError = true;
      configMessage = t("importAppConfigInvalid");
    } finally {
      input.value = "";
    }
  }

  async function handlePickSyncFolder() {
    const selected = await pickSyncFolder();
    if (selected) {
      draftSyncFolder = selected;
    }
  }

  async function handleSaveSync(event: SubmitEvent) {
    event.preventDefault();
    if (activeSyncProvider === "local_folder") {
      await syncStore.configureLocalFolder(draftSyncFolder, draftSyncPassphrase);
    } else if (activeSyncProvider === "webdav") {
      await syncStore.configureWebDav(draftWebDavUrl, draftWebDavUser, draftWebDavPass, draftSyncPassphrase);
    } else if (activeSyncProvider === "google_drive" && syncStore.isGoogleConnected) {
      await syncStore.configureGoogleDrivePassphrase(draftSyncPassphrase);
    }
  }

  async function handleTestWebDav() {
    webdavTesting = true;
    webdavTestMessage = null;
    webdavTestIsError = false;
    try {
      await syncStore.testWebDav(draftWebDavUrl, draftWebDavUser, draftWebDavPass);
      webdavTestMessage = t("syncTestSuccess");
    } catch (err) {
      webdavTestIsError = true;
      webdavTestMessage = err instanceof Error ? err.message : String(err);
    } finally {
      webdavTesting = false;
    }
  }

  async function handleConnectGoogleDrive() {
    await syncStore.connectGoogleDrive(draftGdriveClientId, draftGdriveClientSecret, draftSyncPassphrase);
  }

  async function handleDetectAiModels() {
    aiDetecting = true;
    aiTestMessage = null;
    aiTestIsError = false;
    try {
      const models = await aiStore.detectModels();
      if (models.length > 0) {
        aiTestMessage = `${t("aiModelsFound")}: ${models.slice(0, 3).join(", ")}`;
      }
    } catch (err) {
      aiTestIsError = true;
      aiTestMessage = err instanceof Error ? err.message : String(err);
    } finally {
      aiDetecting = false;
    }
  }

  async function handleTestAiConnection() {
    aiTesting = true;
    aiTestMessage = null;
    aiTestIsError = false;
    try {
      const info = await aiStore.testConnection();
      aiTestMessage = `${t("aiTestSuccess")}: ${info}`;
    } catch (err) {
      aiTestIsError = true;
      aiTestMessage = err instanceof Error ? err.message : String(err);
    } finally {
      aiTesting = false;
    }
  }

  async function handleConfirmClearAll() {
    clearingAll = true;
    statusMessage = null;
    statusIsError = false;
    try {
      await plannerStore.clearAllData();
      confirmClearAllOpen = false;
      statusMessage = t("clearAllDataSuccess");
    } catch (err) {
      confirmClearAllOpen = false;
      statusIsError = true;
      statusMessage = err instanceof Error ? err.message : String(err);
    } finally {
      clearingAll = false;
    }
  }

  function formatSyncTimestamp(ts: number | null): string {
    if (!ts) return t("syncNever");
    return new Date(ts).toLocaleString();
  }
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if uiStore.settingsOpen}
  <div class="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
    <button
      type="button"
      aria-label={t("close")}
      onclick={() => uiStore.closeSettings()}
      class="fixed inset-0 bg-black/35 backdrop-blur-[1px]"
    ></button>

    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("settingsTitle")}
      class="relative z-10 flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t bg-background shadow-2xl sm:h-[500px] sm:max-h-[85dvh] sm:max-w-2xl sm:rounded-xl sm:border"
    >
      <header class="flex shrink-0 items-center justify-between border-b px-4 py-3 sm:px-5">
        <h2 class="text-sm font-semibold">{t("settingsTitle")}</h2>
        <Button variant="ghost" size="icon" class="size-8" aria-label={t("close")} onclick={() => uiStore.closeSettings()}>
          <X class="size-4" />
        </Button>
      </header>

      <!-- Mobile: tabs horizontales de sección -->
      <nav class="flex shrink-0 gap-1 overflow-x-auto border-b bg-muted/20 px-3 py-2 sm:hidden">
        {#each SECTIONS as section (section.id)}
          {@const Icon = section.icon}
          <button
            type="button"
            onclick={() => (activeSection = section.id)}
            class={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer",
              activeSection === section.id ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon class="size-3.5" />
            {t(section.labelKey)}
          </button>
        {/each}
      </nav>

      <div class="flex min-h-0 flex-1">
        <!-- Desktop: menú lateral de secciones -->
        <aside class="hidden w-48 shrink-0 flex-col gap-1 border-r bg-muted/20 p-2.5 sm:flex">
          {#each SECTIONS.slice(0, 6) as section (section.id)}
            {@const Icon = section.icon}
            <button
              type="button"
              onclick={() => (activeSection = section.id)}
              class={cn(
                "flex items-center gap-2.5 rounded-md px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer",
                activeSection === section.id
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              <Icon class="size-3.5 shrink-0" />
              <span class="truncate">{t(section.labelKey)}</span>
            </button>
          {/each}

          <div class="mt-auto space-y-1 border-t pt-2">
            {#each SECTIONS.slice(6) as section (section.id)}
              {@const Icon = section.icon}
              <button
                type="button"
                onclick={() => (activeSection = section.id)}
                class={cn(
                  "flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer",
                  activeSection === section.id
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                <Icon class="size-3.5 shrink-0" />
                <span class="min-w-0 flex-1 truncate">{t(section.labelKey)}</span>
                {#if section.id === "about"}
                  <span
                    class={cn(
                      "shrink-0 text-[10px] font-normal",
                      activeSection === section.id ? "text-primary-foreground/80" : "text-muted-foreground/70",
                    )}
                  >
                    v{APP_INFO.version}
                  </span>
                {/if}
              </button>
            {/each}
          </div>
        </aside>

        <!-- Contenido de la sección activa -->
        <div class="flex-1 overflow-y-auto p-4 sm:p-5">
          {#if activeSection === "general"}
            <div class="space-y-3">
              <h3 class="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                {t("sectionGeneral")}
              </h3>
              <div class="divide-y rounded-lg border bg-card">
                <div class="flex items-center justify-between gap-3 p-3.5">
                  <span class="text-xs font-medium">{t("language")}</span>
                  <div class="inline-flex rounded-md border bg-muted/40 p-0.5">
                    <Button
                      variant={i18n.locale === "es" ? "secondary" : "ghost"}
                      size="sm"
                      class="h-7 px-2.5 text-xs"
                      onclick={() => i18n.setLocale("es")}
                    >
                      Español
                    </Button>
                    <Button
                      variant={i18n.locale === "en" ? "secondary" : "ghost"}
                      size="sm"
                      class="h-7 px-2.5 text-xs"
                      onclick={() => i18n.setLocale("en")}
                    >
                      English
                    </Button>
                  </div>
                </div>

                <div class="flex items-center justify-between gap-3 p-3.5">
                  <span class="text-xs font-medium">{t("weekStartsOn")}</span>
                  <div class="inline-flex rounded-md border bg-muted/40 p-0.5">
                    <Button
                      variant={uiStore.weekStartsOn === 1 ? "secondary" : "ghost"}
                      size="sm"
                      class="h-7 px-2.5 text-xs"
                      onclick={() => {
                        uiStore.setWeekStartsOn(1);
                        void plannerStore.refreshWeek();
                      }}
                    >
                      {t("monday")}
                    </Button>
                    <Button
                      variant={uiStore.weekStartsOn === 0 ? "secondary" : "ghost"}
                      size="sm"
                      class="h-7 px-2.5 text-xs"
                      onclick={() => {
                        uiStore.setWeekStartsOn(0);
                        void plannerStore.refreshWeek();
                      }}
                    >
                      {t("sunday")}
                    </Button>
                  </div>
                </div>

                <div class="flex items-center justify-between gap-3 p-3.5">
                  <span class="text-xs font-medium">{t("timeFormat")}</span>
                  <div class="inline-flex rounded-md border bg-muted/40 p-0.5">
                    <Button
                      variant={uiStore.timeFormat === "24h" ? "secondary" : "ghost"}
                      size="sm"
                      class="h-7 px-2.5 text-xs"
                      onclick={() => uiStore.setTimeFormat("24h")}
                    >
                      24h
                    </Button>
                    <Button
                      variant={uiStore.timeFormat === "12h" ? "secondary" : "ghost"}
                      size="sm"
                      class="h-7 px-2.5 text-xs"
                      onclick={() => uiStore.setTimeFormat("12h")}
                    >
                      12h
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          {:else if activeSection === "appearance"}
            {@const orderedWeekdays = uiStore.weekStartsOn === 0 ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6, 0]}
            {@const dayChips =
              i18n.locale === "es" ? ["D", "L", "M", "X", "J", "V", "S"] : ["S", "M", "T", "W", "T", "F", "S"]}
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
                  <div class="space-y-0.5">
                    <span class="text-xs font-medium">{t("compactTasks")}</span>
                    <p class="text-[11px] text-muted-foreground">{t("compactTasksDesc")}</p>
                  </div>
                  <Switch
                    checked={uiStore.compactTasks}
                    onCheckedChange={(val) => uiStore.setCompactTasks(Boolean(val))}
                  />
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
                              preset.id === "amber" || (preset.id === "neutral" && uiStore.darkMode)
                                ? "text-neutral-900"
                                : "text-white",
                            )}
                          />
                        {/if}
                      </button>
                    {/each}
                  </div>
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
                        onchange={(e) =>
                          uiStore.setBoardColumnsCount(Number((e.currentTarget as HTMLSelectElement).value))}
                        class="h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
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
                        class="h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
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
                        class="h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
                      >
                        {#each Array.from({ length: 23 }, (_, i) => i + 1) as hour (hour)}
                          <option value={hour}>{formatHourLabel(hour, uiStore.timeFormat)}</option>
                        {/each}
                      </select>
                    </label>
                  </div>
                </div>
              </div>
            </div>
          {:else if activeSection === "behavior"}
            <div class="space-y-4">
              <h3 class="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                {t("sectionBehavior")}
              </h3>
              <div class="divide-y rounded-lg border bg-card">
                <div class="flex items-start justify-between gap-3 p-3.5">
                  <div class="space-y-0.5">
                    <div class="text-xs font-medium">{t("autoRollover")}</div>
                    <p class="text-[11px] text-muted-foreground">{t("autoRolloverDesc")}</p>
                  </div>
                  <Switch checked={uiStore.autoRollover} onCheckedChange={(val) => uiStore.setAutoRollover(Boolean(val))} />
                </div>

                <div class="flex items-start justify-between gap-3 p-3.5">
                  <div class="space-y-0.5">
                    <div class="text-xs font-medium">{t("startupSummaryNotif")}</div>
                    <p class="text-[11px] text-muted-foreground">{t("startupSummaryNotifDesc")}</p>
                  </div>
                  <Switch
                    checked={uiStore.startupSummaryNotification}
                    onCheckedChange={(val) => uiStore.setStartupSummaryNotification(Boolean(val))}
                  />
                </div>

                {#if showAutostartOption}
                  <div class="flex items-start justify-between gap-3 p-3.5">
                    <div class="space-y-0.5">
                      <div class="text-xs font-medium">{t("launchAtStartup")}</div>
                      <p class="text-[11px] text-muted-foreground">{t("launchAtStartupDesc")}</p>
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
                  <div class="text-xs font-medium">{t("notificationsSection")}</div>
                  <Button variant="outline" size="sm" class="h-7 text-xs" onclick={() => void handleTestNotification()}>
                    <Bell class="size-3.5" />
                    {t("testNotification")}
                  </Button>
                </div>
                {#if notifMessage}
                  <p class="mt-2 text-[11px] text-muted-foreground">{notifMessage}</p>
                {/if}
              </div>

              <div class="rounded-lg border bg-card p-3.5">
                <div class="text-xs font-medium">{t("shortcutsTitle")}</div>
                <p class="mt-1 text-[11px] text-muted-foreground">{t("shortcutsHint")}</p>
              </div>
            </div>
          {:else if activeSection === "sync"}
            <div class="space-y-4">
              <div>
                <h3 class="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  {t("syncTitle")}
                </h3>
                <p class="mt-1 text-[11px] text-muted-foreground">{t("syncDesc")}</p>
              </div>

              <!-- Estado actual -->
              <div class="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-3.5">
                <div class="space-y-1">
                  <div class="flex items-center gap-2 text-xs font-medium">
                    <span class={cn("size-2 rounded-full", syncStore.enabled ? "bg-emerald-500" : "bg-muted-foreground/40")}
                    ></span>
                    <span>
                      {syncStore.enabled ? t("syncStatusActive") : t("syncStatusInactive")}
                    </span>
                    {#if syncStore.enabled && syncStore.provider}
                      <span class="rounded bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        {syncStore.provider === "local_folder"
                          ? t("syncTabLocalFolder")
                          : syncStore.provider === "webdav"
                            ? t("syncTabWebDav")
                            : t("syncTabGoogleDrive")}
                      </span>
                    {/if}
                  </div>
                  <p class="text-[11px] text-muted-foreground">
                    {t("syncLastSynced")}: {formatSyncTimestamp(syncStore.lastSyncedAt)}
                  </p>
                  <p class="text-[11px] text-muted-foreground">
                    {t("syncPendingOps")}: {syncStore.pendingOps}
                  </p>
                </div>

                {#if syncStore.enabled}
                  <div class="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      class="h-8 text-xs"
                      disabled={syncStore.isSyncing}
                      onclick={() => void syncStore.syncNow()}
                    >
                      <RefreshCw class={cn("size-3.5", syncStore.isSyncing && "animate-spin")} />
                      {syncStore.isSyncing ? t("syncing") : t("syncNow")}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      class="h-8 text-xs text-muted-foreground"
                      onclick={() => syncStore.disableSync()}
                    >
                      {t("syncDisable")}
                    </Button>
                  </div>
                {/if}
              </div>

              <!-- Selector de proveedor -->
              <div class="inline-flex w-full rounded-lg border bg-muted/40 p-0.5">
                <button
                  type="button"
                  onclick={() => (activeSyncProvider = "weektodo_cloud")}
                  class={cn(
                    "flex-1 rounded-md px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                    activeSyncProvider === "weektodo_cloud"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("syncTabCloud")}
                </button>
                <button
                  type="button"
                  onclick={() => (activeSyncProvider = "local_folder")}
                  class={cn(
                    "flex-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                    activeSyncProvider === "local_folder"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("syncTabLocalFolder")}
                </button>
                <button
                  type="button"
                  onclick={() => (activeSyncProvider = "webdav")}
                  class={cn(
                    "flex-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                    activeSyncProvider === "webdav"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("syncTabWebDav")}
                </button>
                <button
                  type="button"
                  onclick={() => (activeSyncProvider = "google_drive")}
                  class={cn(
                    "flex-1 rounded-md px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                    activeSyncProvider === "google_drive"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("syncTabGoogleDrive")}
                </button>
              </div>

              <!-- Configuración del proveedor activo -->
              {#if activeSyncProvider === "weektodo_cloud"}
                <div class="space-y-3 rounded-lg border bg-card p-4">
                  <div class="flex items-center justify-between gap-2">
                    <div class="flex items-center gap-2">
                      <Cloud class="size-4 text-primary" />
                      <span class="text-xs font-semibold">{t("syncCloudTitle")}</span>
                    </div>
                    <span class="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
                      {t("plusIncludedBadge")} · {t("syncCloudBadge")}
                    </span>
                  </div>
                  <p class="text-xs leading-relaxed text-muted-foreground">{t("syncCloudDesc")}</p>
                  <ul class="space-y-1.5 text-xs text-muted-foreground">
                    <li class="flex items-start gap-2">
                      <span class="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary/70"></span>
                      <span>{t("syncCloudBenefit1")}</span>
                    </li>
                    <li class="flex items-start gap-2">
                      <span class="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary/70"></span>
                      <span>{t("syncCloudBenefit2")}</span>
                    </li>
                    <li class="flex items-start gap-2">
                      <span class="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary/70"></span>
                      <span>{t("syncCloudBenefit3")}</span>
                    </li>
                  </ul>
                  <div class="flex justify-end border-t pt-3">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      class="h-8 text-xs"
                      onclick={() => (activeSection = "plus")}
                    >
                      <Zap class="size-3.5 text-primary" />
                      {t("plusManageLink")}
                      <ArrowRight class="size-3.5" />
                    </Button>
                  </div>
                </div>
              {:else}
                <form onsubmit={(e) => void handleSaveSync(e)} class="space-y-3 rounded-lg border bg-card p-3.5">
                  {#if activeSyncProvider === "local_folder"}
                    <div>
                      <div class="text-xs font-medium">{t("syncProviderLocalFolder")}</div>
                      <p class="mt-0.5 text-[11px] text-muted-foreground">
                        {t("syncProviderLocalFolderDesc")}
                      </p>
                    </div>

                    <div class="flex gap-2">
                      <input
                        type="text"
                        bind:value={draftSyncFolder}
                        placeholder={t("syncFolderPlaceholder")}
                        class="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:ring-2 focus:ring-ring"
                      />
                      {#if showAutostartOption}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          class="h-8 shrink-0 text-xs"
                          onclick={() => void handlePickSyncFolder()}
                        >
                          <FolderOpen class="size-3.5" />
                          {t("syncChooseFolder")}
                        </Button>
                      {/if}
                    </div>
                    {#if !showAutostartOption}
                      <p class="text-[11px] text-muted-foreground">{t("syncDesktopOnly")}</p>
                    {/if}
                  {:else if activeSyncProvider === "webdav"}
                    <div class="space-y-2.5">
                      <div class="space-y-1">
                        <label class="block text-xs font-medium" for="webdav-url-input">
                          {t("syncWebDavUrl")}
                        </label>
                        <input
                          id="webdav-url-input"
                          type="url"
                          bind:value={draftWebDavUrl}
                          placeholder={t("syncWebDavUrlPlaceholder")}
                          class="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:ring-2 focus:ring-ring"
                        />
                      </div>
                      <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div class="space-y-1">
                          <label class="block text-xs font-medium" for="webdav-user-input">
                            {t("syncWebDavUser")}
                          </label>
                          <input
                            id="webdav-user-input"
                            type="text"
                            bind:value={draftWebDavUser}
                            class="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:ring-2 focus:ring-ring"
                          />
                        </div>
                        <div class="space-y-1">
                          <label class="block text-xs font-medium" for="webdav-pass-input">
                            {t("syncWebDavPassword")}
                          </label>
                          <input
                            id="webdav-pass-input"
                            type="password"
                            bind:value={draftWebDavPass}
                            class="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:ring-2 focus:ring-ring"
                          />
                        </div>
                      </div>
                      {#if webdavTestMessage}
                        <p
                          class={cn(
                            "rounded-md px-2.5 py-1.5 text-xs",
                            webdavTestIsError ? "bg-destructive/10 text-destructive" : "bg-secondary text-foreground",
                          )}
                        >
                          {webdavTestMessage}
                        </p>
                      {/if}
                    </div>
                  {:else}
                    <div class="space-y-2.5">
                      <div>
                        <div class="flex items-center justify-between gap-2">
                          <span class="text-xs font-medium">{t("syncTabGoogleDrive")}</span>
                          <span
                            class={cn(
                              "rounded px-1.5 py-0.5 text-[10px] font-medium",
                              syncStore.isGoogleConnected
                                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                : "bg-muted text-muted-foreground",
                            )}
                          >
                            {syncStore.isGoogleConnected ? t("syncGoogleConnected") : t("syncGoogleNotConnected")}
                          </span>
                        </div>
                        <p class="mt-0.5 text-[11px] text-muted-foreground">{t("syncGoogleDesc")}</p>
                      </div>

                      {#if !draftGdriveClientId.trim()}
                        <p class="rounded-md bg-muted px-2.5 py-1.5 text-[11px] text-muted-foreground">
                          {t("syncGoogleMissingEnv")}
                        </p>
                      {/if}

                      <details class="rounded-md border bg-muted/20 px-2.5 py-1.5">
                        <summary
                          class="cursor-pointer select-none text-[11px] font-medium text-muted-foreground hover:text-foreground"
                        >
                          {t("syncGoogleAdvanced")}
                        </summary>
                        <div class="mt-2 space-y-2 pb-1">
                          <div class="space-y-1">
                            <label class="block text-xs font-medium" for="gdrive-client-id-input">
                              {t("syncGoogleClientId")}
                            </label>
                            <input
                              id="gdrive-client-id-input"
                              type="text"
                              bind:value={draftGdriveClientId}
                              placeholder="xxxx.apps.googleusercontent.com"
                              class="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:ring-2 focus:ring-ring"
                            />
                          </div>
                          <div class="space-y-1">
                            <label class="block text-xs font-medium" for="gdrive-client-secret-input">
                              {t("syncGoogleClientSecret")}
                            </label>
                            <input
                              id="gdrive-client-secret-input"
                              type="password"
                              bind:value={draftGdriveClientSecret}
                              class="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:ring-2 focus:ring-ring"
                            />
                            <p class="text-[11px] text-muted-foreground">
                              {t("syncGoogleCredentialsHint")}
                            </p>
                          </div>
                        </div>
                      </details>
                    </div>
                  {/if}

                  <!-- Contraseña E2EE compartida para cualquier proveedor -->
                  <div class="space-y-1.5 border-t pt-3">
                    <label class="block text-xs font-medium" for="sync-passphrase-input">
                      {t("syncPassphraseLabel")}
                    </label>
                    <div class="flex gap-1.5">
                      <input
                        id="sync-passphrase-input"
                        type={showSyncPassphrase ? "text" : "password"}
                        bind:value={draftSyncPassphrase}
                        placeholder={t("syncPassphrasePlaceholder")}
                        class="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:ring-2 focus:ring-ring"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        class="size-8 shrink-0"
                        aria-label={t("close")}
                        onclick={() => (showSyncPassphrase = !showSyncPassphrase)}
                      >
                        {#if showSyncPassphrase}
                          <EyeOff class="size-3.5" />
                        {:else}
                          <Eye class="size-3.5" />
                        {/if}
                      </Button>
                    </div>
                    <p class="text-[11px] text-muted-foreground">{t("syncPassphraseHint")}</p>
                  </div>

                  {#if syncStore.lastError}
                    <p class="rounded-md bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
                      {syncStore.lastError}
                    </p>
                  {/if}

                  <div class="flex flex-wrap justify-end gap-2">
                    {#if activeSyncProvider === "local_folder"}
                      <Button
                        type="submit"
                        size="sm"
                        class="h-8 text-xs"
                        disabled={syncStore.isSyncing || !draftSyncFolder.trim()}
                      >
                        {syncStore.isSyncing ? t("syncing") : t("syncEnable")}
                      </Button>
                    {:else if activeSyncProvider === "webdav"}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        class="h-8 text-xs"
                        disabled={webdavTesting || !draftWebDavUrl.trim()}
                        onclick={() => void handleTestWebDav()}
                      >
                        {t("syncTestConnection")}
                      </Button>
                      <Button
                        type="submit"
                        size="sm"
                        class="h-8 text-xs"
                        disabled={syncStore.isSyncing || !draftWebDavUrl.trim()}
                      >
                        {syncStore.isSyncing ? t("syncing") : t("syncEnable")}
                      </Button>
                    {:else}
                      <Button
                        type="button"
                        variant={syncStore.isGoogleConnected ? "outline" : "default"}
                        size="sm"
                        class="h-8 text-xs"
                        disabled={syncStore.isSyncing || !draftGdriveClientId.trim()}
                        onclick={() => void handleConnectGoogleDrive()}
                      >
                        {syncStore.isGoogleConnected ? t("syncGoogleReconnect") : t("syncGoogleConnect")}
                      </Button>
                      {#if syncStore.isGoogleConnected}
                        <Button type="submit" size="sm" class="h-8 text-xs" disabled={syncStore.isSyncing}>
                          {syncStore.isSyncing ? t("syncing") : t("syncEnable")}
                        </Button>
                      {/if}
                    {/if}
                  </div>
                </form>
              {/if}
            </div>
          {:else if activeSection === "ai"}
            {@const providers: AiProviderId[] = ["lmstudio", "ollama", "openai", "gemini", "anthropic"]}
            <div class="space-y-4">
              <div>
                <h3 class="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  {t("sectionAi")}
                </h3>
                <p class="mt-1 text-[11px] text-muted-foreground">{t("aiDesc")}</p>
              </div>

              <div class="space-y-3 rounded-lg border bg-card p-3.5">
                <div class="space-y-1.5">
                  <span class="block text-xs font-medium">{t("aiProvider")}</span>
                  <div class="flex flex-wrap gap-1.5">
                    <Button
                      type="button"
                      variant={aiPreviewCloud ? "secondary" : "outline"}
                      size="sm"
                      class="h-7 px-2.5 text-xs"
                      onclick={() => {
                        aiTestMessage = null;
                        aiPreviewCloud = true;
                      }}
                    >
                      <Sparkles class="size-3 text-primary" />
                      {t("aiProviderCloud")}
                    </Button>
                    {#each providers as provId (provId)}
                      <Button
                        type="button"
                        variant={!aiPreviewCloud && aiStore.config.provider === provId ? "secondary" : "outline"}
                        size="sm"
                        class="h-7 px-2.5 text-xs"
                        onclick={() => {
                          aiPreviewCloud = false;
                          aiTestMessage = null;
                          aiStore.setProvider(provId);
                        }}
                      >
                        {PROVIDER_DEFAULTS[provId].label}
                      </Button>
                    {/each}
                  </div>
                </div>

                {#if aiPreviewCloud}
                  <div class="space-y-3 border-t pt-3">
                    <div class="flex items-center justify-between gap-2">
                      <div class="flex items-center gap-2">
                        <Sparkles class="size-4 text-primary" />
                        <span class="text-xs font-semibold">{t("aiCloudTitle")}</span>
                      </div>
                      <span class="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
                        {t("plusIncludedBadge")} · {t("plusBadge")}
                      </span>
                    </div>
                    <p class="text-xs leading-relaxed text-muted-foreground">{t("aiCloudDesc")}</p>
                    <ul class="space-y-1.5 text-xs text-muted-foreground">
                      <li class="flex items-start gap-2">
                        <span class="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary/70"></span>
                        <span>{t("aiCloudBenefit1")}</span>
                      </li>
                      <li class="flex items-start gap-2">
                        <span class="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary/70"></span>
                        <span>{t("aiCloudBenefit2")}</span>
                      </li>
                      <li class="flex items-start gap-2">
                        <span class="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary/70"></span>
                        <span>{t("aiCloudBenefit3")}</span>
                      </li>
                    </ul>
                    <div class="flex justify-end border-t pt-3">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        class="h-8 text-xs"
                        onclick={() => (activeSection = "plus")}
                      >
                        <Zap class="size-3.5 text-primary" />
                        {t("plusManageLink")}
                        <ArrowRight class="size-3.5" />
                      </Button>
                    </div>
                  </div>
                {:else}
                  {#if aiStore.config.provider === "lmstudio" || aiStore.config.provider === "ollama" || aiStore.config.provider === "openai"}
                    <div class="space-y-1">
                      <label class="block text-xs font-medium" for="ai-baseurl-input">
                        {t("aiBaseUrl")}
                      </label>
                      <input
                        id="ai-baseurl-input"
                        type="url"
                        value={aiStore.config.baseUrl}
                        oninput={(e) => aiStore.updateConfig({ baseUrl: (e.currentTarget as HTMLInputElement).value })}
                        class="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:ring-2 focus:ring-ring"
                      />
                    </div>
                  {/if}

                  <div class="space-y-1">
                    <div class="flex items-center justify-between gap-2">
                      <label class="block text-xs font-medium" for="ai-model-input">
                        {t("aiModel")}
                      </label>
                      {#if aiStore.config.provider === "lmstudio" || aiStore.config.provider === "ollama" || aiStore.config.provider === "openai"}
                        <button
                          type="button"
                          disabled={aiDetecting}
                          onclick={() => void handleDetectAiModels()}
                          class="text-[11px] font-medium text-primary hover:underline cursor-pointer disabled:opacity-50"
                        >
                          {t("aiDetectModels")}
                        </button>
                      {/if}
                    </div>
                    <input
                      id="ai-model-input"
                      type="text"
                      value={aiStore.config.model}
                      oninput={(e) => aiStore.updateConfig({ model: (e.currentTarget as HTMLInputElement).value })}
                      class="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:ring-2 focus:ring-ring"
                    />
                    {#if aiStore.availableModels.length > 0}
                      <div class="flex flex-wrap gap-1 pt-1">
                        {#each aiStore.availableModels.slice(0, 8) as modelName (modelName)}
                          <button
                            type="button"
                            onclick={() => aiStore.updateConfig({ model: modelName })}
                            class={cn(
                              "rounded border px-2 py-0.5 text-[10px] transition-colors cursor-pointer",
                              aiStore.config.model === modelName
                                ? "border-primary/40 bg-secondary font-medium text-foreground"
                                : "bg-background text-muted-foreground hover:text-foreground"
                            )}
                          >
                            {modelName}
                          </button>
                        {/each}
                      </div>
                    {/if}
                  </div>

                  <div class="space-y-1">
                    <label class="block text-xs font-medium" for="ai-apikey-input">
                      {PROVIDER_DEFAULTS[aiStore.config.provider].requiresKey
                        ? t("aiApiKey")
                        : t("aiApiKeyOptional")}
                    </label>
                    <input
                      id="ai-apikey-input"
                      type="password"
                      value={aiStore.config.apiKey}
                      oninput={(e) => aiStore.updateConfig({ apiKey: (e.currentTarget as HTMLInputElement).value })}
                      class="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>

                  {#if aiTestMessage}
                    <p
                      class={cn(
                        "rounded-md px-2.5 py-1.5 text-xs",
                        aiTestIsError ? "bg-destructive/10 text-destructive" : "bg-secondary text-foreground"
                      )}
                    >
                      {aiTestMessage}
                    </p>
                  {/if}

                  <div class="flex justify-end">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      class="h-8 text-xs"
                      disabled={aiTesting}
                      onclick={() => void handleTestAiConnection()}
                    >
                      {t("aiTestConnection")}
                    </Button>
                  </div>
                {/if}
              </div>

              {#if showAutostartOption}
                <!-- Servidor MCP local para clientes externos -->
                <div class="space-y-3 rounded-lg border bg-card p-3.5">
                  <div class="flex items-start justify-between gap-3">
                    <div>
                      <div class="flex items-center gap-2">
                        <span class="text-xs font-medium">{t("mcpTitle")}</span>
                        <span
                          class={cn(
                            "rounded-full px-2 py-0.5 text-[10px] font-medium",
                            mcpStore.running
                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                              : "bg-muted text-muted-foreground"
                          )}
                        >
                          {mcpStore.running ? t("mcpRunning") : t("mcpStopped")}
                        </span>
                      </div>
                      <p class="mt-0.5 text-[11px] text-muted-foreground">{t("mcpDesc")}</p>
                    </div>
                    <Switch
                      checked={mcpStore.enabled}
                      disabled={mcpStore.busy}
                      onCheckedChange={(v) => void mcpStore.setEnabled(v)}
                    />
                  </div>

                  <div class="grid gap-3 sm:grid-cols-[100px_minmax(0,1fr)]">
                    <div class="space-y-1.5">
                      <label class="block text-xs font-medium" for="mcp-port-input">
                        {t("mcpPort")}
                      </label>
                      <input
                        id="mcp-port-input"
                        type="number"
                        min={1024}
                        max={65535}
                        value={draftMcpPort}
                        oninput={(e) => (draftMcpPort = (e.currentTarget as HTMLInputElement).value)}
                        onblur={() => {
                          const parsed = Number(draftMcpPort);
                          if (Number.isInteger(parsed)) void mcpStore.setPort(parsed);
                        }}
                        class="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:ring-2 focus:ring-ring"
                      />
                    </div>

                    <div class="min-w-0 space-y-1.5">
                      <span class="block text-xs font-medium">{t("mcpEndpoint")}</span>
                      <div class="flex min-w-0 items-center gap-1.5">
                        <code class="min-w-0 flex-1 truncate rounded-md border bg-muted/40 px-2.5 py-1.5 text-[11px]">
                          {mcpStore.url}
                        </code>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          class="size-8 shrink-0"
                          title={mcpCopied === "url" ? t("mcpCopied") : t("mcpCopyUrl")}
                          aria-label={t("mcpCopyUrl")}
                          onclick={() => void copyMcpText("url", mcpStore.url)}
                        >
                          {#if mcpCopied === "url"}
                            <Check class="size-3.5 text-emerald-600 dark:text-emerald-400" />
                          {:else}
                            <Copy class="size-3.5" />
                          {/if}
                        </Button>
                      </div>
                    </div>
                  </div>

                  <div class="space-y-1.5">
                    <div class="flex items-center justify-between">
                      <span class="text-[11px] font-medium text-muted-foreground">mcpServers JSON</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        class="h-6 px-2 text-[11px]"
                        onclick={() => void copyMcpText("config", mcpStore.getClientConfigJson())}
                      >
                        {#if mcpCopied === "config"}
                          <Check class="size-3" />
                          {t("mcpCopied")}
                        {:else}
                          <Copy class="size-3" />
                          {t("mcpCopyConfig")}
                        {/if}
                      </Button>
                    </div>
                    <pre class="overflow-x-auto rounded-md border bg-muted/40 p-2.5 text-[11px] leading-relaxed">{mcpStore.getClientConfigJson()}</pre>
                  </div>

                  <div class="space-y-1">
                    <p class="text-[11px] text-muted-foreground">{t("mcpStdioHint")}</p>
                    <div class="flex items-center gap-1.5">
                      <code class="min-w-0 flex-1 truncate rounded-md border bg-muted/40 px-2.5 py-1 text-[11px]">
                        {mcpStore.getStdioBridgeCommand()}
                      </code>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        class="h-7 shrink-0 px-2 text-[11px]"
                        onclick={() => void copyMcpText("stdio", mcpStore.getStdioBridgeCommand())}
                      >
                        {#if mcpCopied === "stdio"}
                          <Check class="size-3" />
                        {:else}
                          <Copy class="size-3" />
                        {/if}
                      </Button>
                    </div>
                  </div>

                  {#if mcpStore.error}
                    <p class="rounded-md bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
                      {mcpStore.error}
                    </p>
                  {/if}
                </div>
              {/if}
            </div>
          {:else if activeSection === "plus"}
            <div class="space-y-4">
              <div class="flex items-start justify-between gap-2">
                <div>
                  <div class="flex items-center gap-2">
                    <h3 class="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      {t("plusTitle")}
                    </h3>
                    <span class="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
                      {t("plusBadge")}
                    </span>
                  </div>
                  <p class="mt-1 text-[11px] text-muted-foreground">{t("plusSubtitle")}</p>
                </div>
              </div>

              <!-- Tarjeta principal de suscripción unificada -->
              <div class="space-y-4 rounded-xl border border-primary/25 bg-card p-4 shadow-xs">
                <div class="flex items-center justify-between gap-2 border-b pb-3">
                  <div class="flex items-center gap-2">
                    <div class="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <Zap class="size-4" />
                    </div>
                    <div>
                      <div class="text-xs font-semibold">{t("plusPlanLabel")}</div>
                      <div class="text-[11px] text-muted-foreground">{t("plusPriceHint")}</div>
                    </div>
                  </div>
                </div>

                <div class="grid gap-3 sm:grid-cols-2">
                  <div class="space-y-1.5 rounded-lg border bg-muted/20 p-3">
                    <div class="flex items-center gap-2">
                      <Cloud class="size-3.5 text-primary" />
                      <span class="text-xs font-semibold">{t("plusCloudTitle")}</span>
                    </div>
                    <p class="text-[11px] leading-relaxed text-muted-foreground">{t("plusCloudDesc")}</p>
                  </div>

                  <div class="space-y-1.5 rounded-lg border bg-muted/20 p-3">
                    <div class="flex items-center gap-2">
                      <Sparkles class="size-3.5 text-primary" />
                      <span class="text-xs font-semibold">{t("plusAiTitle")}</span>
                    </div>
                    <p class="text-[11px] leading-relaxed text-muted-foreground">{t("plusAiDesc")}</p>
                  </div>
                </div>

                <div class="space-y-2 border-t pt-3">
                  <Button type="button" size="sm" class="h-8 w-full text-xs" disabled>
                    <Zap class="size-3.5" />
                    {t("plusSubscribeBtn")} · {t("plusBadge")}
                  </Button>
                  <p class="text-center text-[11px] text-muted-foreground">{t("plusComingSoonHint")}</p>
                </div>
              </div>

              <!-- Garantía local-first -->
              <div class="flex items-start gap-2.5 rounded-lg border bg-muted/20 p-3.5">
                <ShieldCheck class="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div class="space-y-0.5">
                  <div class="text-xs font-medium">{t("plusOpenSourceTitle")}</div>
                  <p class="text-[11px] leading-relaxed text-muted-foreground">{t("plusOpenSourceDesc")}</p>
                </div>
              </div>
            </div>
          {:else if activeSection === "about"}
            <div class="space-y-4">
              <div class="flex items-center gap-3">
                <img
                  src={appLogo}
                  alt={APP_INFO.name}
                  class="size-11 shrink-0 rounded-xl object-contain"
                />
                <div class="min-w-0">
                  <h3 class="text-sm font-semibold text-foreground">
                    {APP_INFO.name}
                  </h3>
                  <p class="mt-0.5 text-[11px] text-muted-foreground">{t("aboutTagline")}</p>
                </div>
              </div>

              <div class="divide-y rounded-lg border bg-card">
                <div class="flex items-center justify-between gap-3 p-3.5">
                  <span class="text-xs font-medium">{t("aboutVersion")}</span>
                  <span class="rounded-md bg-muted px-2 py-0.5 font-mono text-[11px] text-foreground">
                    v{APP_INFO.version}
                  </span>
                </div>

                <div class="flex items-center justify-between gap-3 p-3.5">
                  <span class="text-xs font-medium">{t("aboutDeveloper")}</span>
                  <span class="text-xs text-muted-foreground">{APP_INFO.developer}</span>
                </div>

                <div class="flex items-center justify-between gap-3 p-3.5">
                  <span class="text-xs font-medium">{t("aboutLicense")}</span>
                  <span class="text-xs text-muted-foreground">{APP_INFO.license}</span>
                </div>
              </div>

              <div class="space-y-3 rounded-lg border bg-card p-3.5">
                <p class="text-[11px] leading-relaxed text-muted-foreground">{t("aboutDonateHint")}</p>
                <div class="flex flex-wrap items-center gap-1.5">
                  <a
                    href={APP_INFO.repositoryUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    class="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-md border border-input bg-background px-2.5 text-[11px] font-medium transition-colors hover:bg-accent hover:text-accent-foreground"
                  >
                    <span>{t("aboutRepository")}</span>
                    <ExternalLink class="size-3 text-muted-foreground" />
                  </a>

                  <a
                    href={APP_INFO.donateUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    class="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-md bg-primary px-2.5 text-[11px] font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                  >
                    <Heart class="size-3" />
                    <span>{t("aboutDonate")}</span>
                  </a>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    class="h-7 gap-1 whitespace-nowrap px-2.5 text-[11px]"
                    onclick={() => (activeSection = "plus")}
                  >
                    <Zap class="size-3 text-primary" />
                    {t("sectionPlus")}
                  </Button>
                </div>
              </div>
            </div>
          {:else}
            <div class="space-y-4">
              <h3 class="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                {t("sectionData")}
              </h3>

              <!-- Respaldo de datos de usuario (v3 y v2) -->
              <div class="space-y-3 rounded-lg border bg-card p-3.5">
                <div>
                  <div class="text-xs font-medium">{t("portability")}</div>
                  <p class="mt-0.5 text-[11px] text-muted-foreground">{t("portabilityDesc")}</p>
                </div>

                <div class="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" class="h-8 text-xs" onclick={() => void handleExport()}>
                    <Download class="size-3.5" />
                    {t("exportJson")}
                  </Button>
                  <Button variant="outline" size="sm" class="h-8 text-xs" onclick={() => fileInput?.click()}>
                    <Upload class="size-3.5" />
                    {t("importJson")}
                  </Button>
                  <input
                    bind:this={fileInput}
                    type="file"
                    accept=".json,.wtdb,application/json"
                    onchange={(e) => void handleFileChange(e)}
                    class="hidden"
                  />
                </div>

                {#if statusMessage}
                  <p
                    class="rounded-md px-2.5 py-1.5 text-xs {statusIsError
                      ? 'bg-destructive/10 text-destructive'
                      : 'bg-secondary text-foreground'}"
                  >
                    {statusMessage}
                  </p>
                {/if}
              </div>

              <!-- Exportar / importar preferencias de la aplicación -->
              <div class="space-y-3 rounded-lg border bg-card p-3.5">
                <div>
                  <div class="text-xs font-medium">{t("appConfigTitle")}</div>
                  <p class="mt-0.5 text-[11px] text-muted-foreground">{t("appConfigDesc")}</p>
                </div>

                <div class="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" class="h-8 text-xs" onclick={() => handleExportConfig()}>
                    <Download class="size-3.5" />
                    {t("exportAppConfig")}
                  </Button>
                  <Button variant="outline" size="sm" class="h-8 text-xs" onclick={() => configFileInput?.click()}>
                    <Upload class="size-3.5" />
                    {t("importAppConfig")}
                  </Button>
                  <input
                    bind:this={configFileInput}
                    type="file"
                    accept=".json,application/json"
                    onchange={(e) => void handleConfigFileChange(e)}
                    class="hidden"
                  />
                </div>

                {#if configMessage}
                  <p
                    class="rounded-md px-2.5 py-1.5 text-xs {configIsError
                      ? 'bg-destructive/10 text-destructive'
                      : 'bg-secondary text-foreground'}"
                  >
                    {configMessage}
                  </p>
                {/if}
              </div>

              <!-- Zona de peligro: borrar todos los datos -->
              <div
                class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-card p-3.5"
              >
                <div class="min-w-0 flex-1 space-y-0.5">
                  <div class="text-xs font-medium text-destructive">{t("dangerZoneTitle")}</div>
                  <p class="text-[11px] text-muted-foreground">{t("dangerZoneDesc")}</p>
                </div>
                <Button
                  variant="destructive"
                  size="sm"
                  class="h-8 shrink-0 text-xs"
                  onclick={() => (confirmClearAllOpen = true)}
                >
                  <Trash2 class="size-3.5" />
                  {t("clearAllDataBtn")}
                </Button>
              </div>
            </div>
          {/if}
        </div>
      </div>
    </div>
  </div>

  {#if confirmClearAllOpen}
    <div class="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <button
        type="button"
        aria-label={t("cancel")}
        onclick={() => {
          if (!clearingAll) confirmClearAllOpen = false;
        }}
        class="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
      ></button>

      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={t("clearAllDataTitle")}
        class="relative z-10 w-full max-w-sm rounded-xl border bg-background p-5 shadow-2xl"
      >
        <h3 class="text-sm font-semibold text-destructive">{t("clearAllDataTitle")}</h3>
        <p class="mt-2 text-xs leading-relaxed text-muted-foreground">
          {t("clearAllDataConfirmDesc")}
        </p>
        <div class="mt-4 flex justify-end gap-2">
          <Button
            variant="ghost"
            size="sm"
            class="h-8 text-xs"
            disabled={clearingAll}
            onclick={() => (confirmClearAllOpen = false)}
          >
            {t("cancel")}
          </Button>
          <Button
            variant="destructive"
            size="sm"
            class="h-8 text-xs"
            disabled={clearingAll}
            onclick={() => void handleConfirmClearAll()}
          >
            {t("clearAllDataConfirmBtn")}
          </Button>
        </div>
      </div>
    </div>
  {/if}
{/if}
