<script lang="ts">
  import { onMount } from "svelte";
  import {
    getApiBaseUrl,
    getPin,
    type TimerSessionData,
  } from "#shared/api/api";
  import {
    buildSessionSegments,
    getSessionScale,
    getSessionStart,
    getSessionTotals,
    type SessionSegment,
  } from "#features/dashboard/session-timeline.logic";

  let {
    apiBase = getApiBaseUrl(),
  }: {
    apiBase?: string;
  } = $props();

  let session = $state<TimerSessionData>({ anchorAt: null, runs: [] });
  let now = $state(Date.now());
  let connecting = $state(true);
  let hoveredSegmentIndex = $state<number | null>(null);
  let track: HTMLDivElement;
  let trackWidth = $state(0);
  let resizeVersion = $state(0);

  const segments = $derived(buildSessionSegments(session, now));
  const renderedSegments = $derived(
    segments.map((segment, index) => ({
      segment,
      index,
      durationMinutes: Math.floor(segmentDuration(segment) / 60),
      joinsPrevious: continuesAsOvertime(segments[index - 1], segment),
      joinsNext: continuesAsOvertime(segment, segments[index + 1]),
    })),
  );
  const sessionStart = $derived(getSessionStart(session));
  const scale = $derived(
    sessionStart === null ? 30 * 60 * 1000 : getSessionScale(sessionStart, now),
  );
  const totals = $derived(getSessionTotals(segments, now));
  let isScaling = $state(false);
  let lastScale: number | null = null;

  $effect(() => {
    const currentScale = scale;
    if (lastScale !== null && currentScale !== lastScale) {
      isScaling = true;
      const timeout = window.setTimeout(() => {
        isScaling = false;
      }, 550);
      lastScale = currentScale;
      return () => window.clearTimeout(timeout);
    }
    lastScale = currentScale;
  });
  const tooltip = $derived.by(() => {
    if (hoveredSegmentIndex === null || sessionStart === null) return null;
    const segment = segments[hoveredSegmentIndex];
    if (!segment) return null;

    if (segment.type === "idle") {
      const end = segment.end ?? now;
      const duration = Math.max(0, (end - segment.start) / 1000);
      return {
        kind: "idle" as const,
        title: "Idle",
        start: segment.start,
        end,
        isActive: segment.end === undefined,
        runSeconds: 0,
        overtimeSeconds: 0,
        durationSeconds: duration,
        centerPercent: Math.min(
          100,
          Math.max(0, (((segment.start + end) / 2 - sessionStart) / scale) * 100),
        ),
      };
    }

    if (segment.type === "paused") {
      const end = segment.end ?? now;
      const duration = Math.max(0, (end - segment.start) / 1000);
      return {
        kind: "paused" as const,
        title: segment.timerName,
        start: segment.start,
        end,
        isActive: segment.end === undefined,
        runSeconds: 0,
        overtimeSeconds: 0,
        durationSeconds: duration,
        centerPercent: Math.min(
          100,
          Math.max(0, (((segment.start + end) / 2 - sessionStart) / scale) * 100),
        ),
      };
    }

    const previous = segments[hoveredSegmentIndex - 1];
    const next = segments[hoveredSegmentIndex + 1];
    const runningSeg =
      segment.type === "running"
        ? segment
        : continuesAsOvertime(previous, segment)
          ? previous
          : undefined;
    const overtimeSeg =
      segment.type === "overtime"
        ? segment
        : continuesAsOvertime(segment, next)
          ? next
          : undefined;

    const groupStart = runningSeg?.start ?? segment.start;
    const groupEndSegment = overtimeSeg ?? runningSeg ?? segment;
    const groupEnd = groupEndSegment.end ?? now;
    const runSeconds = runningSeg ? segmentDuration(runningSeg) : 0;
    const overtimeSeconds = overtimeSeg ? segmentDuration(overtimeSeg) : 0;

    return {
      kind: overtimeSeg ? ("overtime" as const) : ("running" as const),
      title: segment.timerName,
      start: groupStart,
      end: groupEnd,
      isActive: groupEndSegment.end === undefined,
      runSeconds,
      overtimeSeconds,
      durationSeconds: runSeconds + overtimeSeconds,
      centerPercent: Math.min(
        100,
        Math.max(0, (((groupStart + groupEnd) / 2 - sessionStart) / scale) * 100),
      ),
    };
  });

  function receiveSession(nextSession: TimerSessionData) {
    connecting = false;
    session = nextSession;
  }

  function formatTime(timestamp: number) {
    const date = new Date(timestamp);
    return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  }

  function formatDuration(seconds: number) {
    const total = Math.max(0, Math.floor(seconds));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    if (hours > 0) return `${hours}h ${minutes}m`;
    if (minutes > 0 && secs > 0) return `${minutes}m ${secs}s`;
    if (minutes > 0) return `${minutes}m`;
    return `${secs}s`;
  }

  function segmentDuration(segment: SessionSegment) {
    return Math.max(0, ((segment.end ?? now) - segment.start) / 1000);
  }

  function labelFits(segment: SessionSegment) {
    resizeVersion;
    const minutes = Math.floor(segmentDuration(segment) / 60);
    if (minutes < 1 || trackWidth === 0) return false;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) return false;
    context.font = "600 11px sans-serif";
    const labelWidth = context.measureText(`${minutes}m`).width + 8;
    const segmentWidth =
      (((segment.end ?? now) - segment.start) / scale) * trackWidth;
    return segmentWidth >= labelWidth;
  }

  function segmentStyle(
    segment: SessionSegment,
    joinsPrevious: boolean,
    joinsNext: boolean,
  ) {
    const left =
      ((segment.start - (sessionStart ?? segment.start)) / scale) * 100;
    const width = (((segment.end ?? now) - segment.start) / scale) * 100;
    const leftInset = joinsPrevious ? 0 : 1;
    const rightInset = joinsNext ? 0 : 1;
    return `left:calc(${left}% + ${leftInset}px);width:calc(${width}% - ${leftInset + rightInset}px);min-width:4px`;
  }

  function continuesAsOvertime(
    previous: SessionSegment | undefined,
    next: SessionSegment | undefined,
  ) {
    return (
      previous?.type === "running" &&
      next?.type === "overtime" &&
      previous.timerName === next.timerName &&
      previous.end === next.start
    );
  }

  function segmentClass(segment: SessionSegment) {
    if (segment.type === "running") return "bg-green-600 text-white";
    if (segment.type === "overtime") return "bg-red-600 text-white";
    if (segment.type === "paused") return "bg-amber-500 text-gray-950";
    return "bg-gray-500/30 text-gray-100 idle-segment";
  }

  onMount(() => {
    const clock = window.setInterval(() => {
      now = Date.now();
    }, 1000);
    const measureTrack = () => {
      trackWidth = track?.getBoundingClientRect().width ?? 0;
      resizeVersion += 1;
    };
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(measureTrack);
    if (track) observer?.observe(track);
    window.addEventListener("resize", measureTrack);
    measureTrack();

    const url = new URL(`${apiBase}/timers/session/subscribe`);
    const pin = getPin();
    if (pin) url.searchParams.set("pin", pin);
    const source = new EventSource(url.toString());
    source.addEventListener("session-update", (event) => {
      try {
        receiveSession(
          JSON.parse((event as MessageEvent).data) as TimerSessionData,
        );
      } catch (error) {
        console.error("Failed to parse timer session update:", error);
      }
    });

    return () => {
      window.clearInterval(clock);
      observer?.disconnect();
      window.removeEventListener("resize", measureTrack);
      source.close();
    };
  });
</script>

<section
  class="w-full min-w-0 shrink-0 border-t border-gray-700/50 pt-2"
  aria-label="Timer session timeline"
>
  <div class="mb-1.5 flex min-w-0 items-center justify-between gap-2">
    <span
      class="min-w-0 truncate text-[10px] font-bold uppercase tracking-widest text-gray-400"
    >
      Session
    </span>
  </div>

  <div class="relative w-full min-w-0">
    {#if tooltip}
      <div
        role="tooltip"
        class="pointer-events-none absolute bottom-full z-30 mb-2 min-w-[168px] max-w-[240px] -translate-x-1/2 rounded-md border border-gray-600/80 bg-gray-950/95 px-2.5 py-2 text-[11px] leading-snug text-gray-200 shadow-xl backdrop-blur-sm tabular-nums"
        style={`left:clamp(84px, ${tooltip.centerPercent}%, calc(100% - 84px))`}
      >
        <div class="mb-1 flex items-center gap-1.5 font-semibold text-white">
          <span
            class={`h-2 w-2 shrink-0 rounded-full ${tooltip.kind === "overtime"
              ? "bg-red-500"
              : tooltip.kind === "running"
                ? "bg-green-500"
                : tooltip.kind === "paused"
                  ? "bg-amber-400"
                  : "bg-gray-400"}`}
          ></span>
          <span class="truncate">{tooltip.title}</span>
        </div>

        <div class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[10px]">
          <span class="text-gray-400">Time</span>
          <span class="text-right text-gray-100">
            {formatTime(tooltip.start)}–{formatTime(tooltip.end)}{tooltip.isActive ? " (now)" : ""}
          </span>

          {#if tooltip.kind === "idle"}
            <span class="text-gray-400">Idle</span>
            <span class="text-right text-gray-100">{formatDuration(tooltip.durationSeconds)}</span>
          {:else if tooltip.kind === "paused"}
            <span class="text-gray-400">Paused</span>
            <span class="text-right text-amber-300">{formatDuration(tooltip.durationSeconds)}</span>
          {:else}
            <span class="text-gray-400">Run</span>
            <span class="text-right text-green-400">{formatDuration(tooltip.runSeconds)}</span>
            <span class="text-gray-400">Overtime</span>
            <span class={`text-right ${tooltip.overtimeSeconds > 0 ? "text-red-400" : "text-gray-400"}`}>
              {formatDuration(tooltip.overtimeSeconds)}
            </span>
          {/if}
        </div>
      </div>
    {/if}

    <div
      bind:this={track}
      class="relative h-[22px] w-full min-w-0 overflow-hidden rounded-md bg-gray-700/45"
      aria-label="Session segments"
    >
      {#each renderedSegments as { segment, index, durationMinutes, joinsPrevious, joinsNext } (`${segment.start}-${segment.type}-${index}`)}
        <button
          type="button"
          class={`session-segment absolute inset-y-0 z-10 flex min-w-[4px] items-center justify-center overflow-hidden border-0 p-0 text-[11px] font-semibold leading-none ${segmentClass(segment)} ${joinsPrevious ? "rounded-l-none" : "rounded-l-md"} ${joinsNext ? "rounded-r-none" : "rounded-r-md"} ${segment.type === "idle" ? "idle-segment" : ""} ${isScaling ? "is-scaling" : ""} focus-visible:z-20 focus-visible:outline focus-visible:outline-1 focus-visible:outline-white`}
          style={segmentStyle(segment, joinsPrevious, joinsNext)}
          aria-label={`${segment.type === "idle" ? "Idle" : `${segment.timerName} ${segment.type}`}: ${durationMinutes} minutes${segment.type === "running" ? `, ${formatTime(segment.start)}–${formatTime(segment.end ?? now)}` : ""}`}
          onpointerenter={() => (hoveredSegmentIndex = index)}
          onpointerleave={() => (hoveredSegmentIndex = null)}
          onfocus={() => (hoveredSegmentIndex = index)}
          onblur={() => (hoveredSegmentIndex = null)}
        >
          {#if segment.type !== "idle" && labelFits(segment)}{durationMinutes}m{/if}
        </button>
      {/each}
    </div>
  </div>
</section>

<style>
  .session-segment {
    transition:
      left 1000ms linear,
      width 1000ms linear;
    will-change: left, width;
  }

  .session-segment.is-scaling {
    transition:
      left 500ms cubic-bezier(0.22, 1, 0.36, 1),
      width 500ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  @media (prefers-reduced-motion: reduce) {
    .session-segment,
    .session-segment.is-scaling {
      transition: none;
    }
  }

  .idle-segment {
    top: 0;
    bottom: 0;
    height: auto;
    background: transparent !important;
  }

  .idle-segment::after {
    position: absolute;
    top: 50%;
    left: 0;
    width: 100%;
    height: 3px;
    background: rgb(107 114 128 / 45%);
    border-radius: 9999px;
    content: "";
    transform: translateY(-50%);
  }
</style>
