<script lang="ts">
  import Control from "#features/dashboard/control.component.svelte";
  import Viewer from "#features/viewer/viewer.component.svelte";
  import ActiveTimer from "#features/dashboard/active-timer.component.svelte";
  import SessionTimeline from "#features/dashboard/session-timeline.component.svelte";
  import DisplaySelector from "#features/dashboard/display-selector.component.svelte";
  import UpdateModal from "#shared/ui/update-modal.component.svelte";
  import { onMount } from "svelte";
  import { getApiBaseUrl, serverStatus, appSettings, fetchWithPin } from "#shared/api/api";
  import { SettingsState } from "#features/settings/settings.state.svelte";
  import { isTauriEnvironment } from "#shared/platform/tauri";
  import { updateChecker } from "./update-checker.svelte";

  const settings = new SettingsState();

  let {
    apiBase = getApiBaseUrl(),
    isTauri: isTauriInitial = false,
  }: {
    apiBase?: string;
    isTauri?: boolean;
  } = $props();

  let isTauri = $derived(
    isTauriInitial &&
      isTauriEnvironment(),
  );

  let status = $state<"starting" | "running" | "error">("starting");
  let errorMessage = $state("Server synchronization timeout");
  let controlComponent = $state<any>();
  let showUpdateModal = $state(false);

  onMount(() => {
    const unsubscribe = serverStatus.subscribe((v) => {
      status = v;
    });

    // Check for updates once the app launches
    updateChecker.checkForUpdate();

    fetchWithPin(`${apiBase}/settings`)
      .then((response) => {
        if (response.ok) return response.json();
        throw new Error("Failed to fetch settings");
      })
      .then((data) => appSettings.set(data))
      .catch((err) => console.error("Failed to refresh dashboard settings:", err));

    return () => {
      unsubscribe();
    };
  });
</script>

<div class="h-screen bg-[#020617] text-white flex flex-col overflow-hidden">
  <section class="flex-1 flex flex-col p-3 lg:p-4 overflow-hidden min-h-0">
    {#if status === "error"}
      <div class="flex-1 flex flex-col items-center justify-center p-4">
        <div
          class="rounded bg-red-900/50 p-6 text-red-200 border border-red-700/50 max-w-sm w-full shadow-2xl"
        >
          <p class="font-bold text-lg mb-2">Connection Error</p>
          <p
            class="text-xs opacity-80 leading-relaxed font-mono bg-black/40 p-3 rounded mb-6"
          >
            {errorMessage}
          </p>
          <button
            class="w-full py-2.5 bg-red-600 hover:bg-red-500 rounded transition-colors font-bold text-sm"
            onclick={() => window.location.reload()}
          >
            RETRY
          </button>
        </div>
      </div>
    {:else}
      <header
        class="shrink-0 mb-4 flex h-12 items-center justify-between rounded-lg bg-gray-800/40 border border-gray-700/30 px-4 shadow-sm"
      >
        <div class="flex items-center gap-4">
          <span
            class="h-2 w-2 rounded-full shadow-[0_0_10px_rgba(34,197,94,0.8)] animate-pulse {status ===
            'running'
              ? 'bg-green-500'
              : 'bg-yellow-500'}"
          ></span>
          <span
            class="text-[11px] font-bold uppercase tracking-widest {status ===
            'running'
              ? 'text-green-400'
              : 'text-yellow-400'}"
            >{status === "running" ? "Online" : "Connecting"}</span
          >
        </div>
        <span class="flex items-center gap-2">
          {#if updateChecker.showBadge}
            <button
              onclick={() => (showUpdateModal = true)}
              class="shrink-0 whitespace-nowrap rounded px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition-all shadow-lg shadow-emerald-900/30"
            >
              <span class="sm:hidden">Update v{updateChecker.latestVersion}</span>
              <span class="hidden sm:inline">New version available: v{updateChecker.latestVersion}</span>
            </button>
          {/if}
          <a
            href="/settings"
            class="ml-2 shrink-0 whitespace-nowrap rounded px-2 py-1 text-xs font-semibold bg-gray-700 hover:bg-gray-600 text-white"
          >
            Settings
          </a>
        </span>
      </header>

      {#if isTauri}
        <div class="shrink-0 mb-3">
          <DisplaySelector isLoading={status !== "running"} />
        </div>
      {/if}

      <div
        class="flex-1 flex flex-col lg:flex-row gap-2 overflow-hidden min-h-0"
      >
        <div class="shrink-0 lg:flex-1 flex flex-col gap-2 overflow-hidden min-h-0">
          <div
            class="flex flex-col gap-2 rounded border border-gray-700/60 bg-gray-800/60 p-2 shadow-lg lg:flex-1 lg:min-h-0 justify-between"
          >
            <div
              class="relative w-full overflow-hidden rounded shadow-inner bg-black/20 aspect-video lg:flex-1 lg:min-h-0"
            >
              <Viewer
                allowFullscreen={false}
                isLoading={status !== "running"}
                showProgressBar={settings.showProgressBar}
                showSecondaryClock={settings.showSecondaryClock}
                showClockSeconds={settings.showClockSeconds}
                showClockDate={settings.showClockDate}
                clockDateFormat={settings.clockDateFormat}
                clockColor={settings.clockColor}
                timerNormalColor={settings.timerNormalColor}
                timerWarningColor={settings.timerWarningColor}
                timerOvertimeColor={settings.timerOvertimeColor}
                timerWarningThreshold={settings.timerWarningThreshold}
                timerAllowOvertime={settings.timerAllowOvertime}
              />
            </div>

            <div class="shrink-0">
              <ActiveTimer
                {apiBase}
                isLoading={status !== "running"}
              />
            </div>

            {#if settings.showSessionTimeline}
              <SessionTimeline {apiBase} />
            {/if}
          </div>
        </div>

        <div
          class="w-px bg-gray-700/30 hidden lg:block"
          aria-hidden="true"
        ></div>

        <div class="flex-1 flex flex-col min-h-0 overflow-hidden">
          <Control
            bind:this={controlComponent}
            {apiBase}
            isLoading={status !== "running"}
          />
        </div>
      </div>
    {/if}
  </section>
</div>

<UpdateModal bind:open={showUpdateModal} />
