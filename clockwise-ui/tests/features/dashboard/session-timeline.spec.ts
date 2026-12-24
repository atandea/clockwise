import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { tick } from "svelte";
import SessionTimeline from "../../../src/features/dashboard/session-timeline.component.svelte";
import {
  buildSessionSegments,
  getSessionScale,
  getSessionTotals,
} from "../../../src/features/dashboard/session-timeline.logic";
import type { TimerSessionData } from "../../../src/shared/api/api";

vi.mock("../../../src/shared/api/api", () => ({
  getApiBaseUrl: () => "http://localhost:4100/api/v1",
  getPin: () => null,
}));

const base = Date.parse("2025-01-01T10:00:00.000Z");
const at = (minutes: number) => new Date(base + minutes * 60_000).toISOString();

function sessionWith(runs: TimerSessionData["runs"]): TimerSessionData {
  return { anchorAt: at(0), runs };
}

describe("session timeline logic", () => {
  it("doubles the represented duration after 30, 60, and 120 minutes", () => {
    expect(getSessionScale(base, base + 30 * 60_000)).toBe(30 * 60_000);
    expect(getSessionScale(base, base + 30 * 60_000 + 1)).toBe(60 * 60_000);
    expect(getSessionScale(base, base + 60 * 60_000 + 1)).toBe(120 * 60_000);
    expect(getSessionScale(base, base + 120 * 60_000 + 1)).toBe(240 * 60_000);
  });

  it("starts the session at anchorAt before any timer runs", () => {
    const segments = buildSessionSegments(sessionWith([]), base + 5 * 60_000);
    expect(segments).toEqual([
      { type: "idle", start: base, timerName: "" },
    ]);
  });

  it("includes leading idle time between anchorAt and the first run", () => {
    const session = sessionWith([
      {
        id: "run-1",
        timerId: "timer-1",
        name: "Focus",
        durationSeconds: 120,
        startedAt: at(3),
        endedAt: at(5),
        intervals: [{ startedAt: at(3), endedAt: at(5), elapsedSecondsAtStart: 0 }],
      },
    ]);
    const segments = buildSessionSegments(session, base + 6 * 60_000);

    expect(segments.map(({ type, start, end }) => [
      type,
      Math.round((start - base) / 60_000),
      end === undefined ? undefined : Math.round((end - base) / 60_000),
    ])).toEqual([
      ["idle", 0, 3],
      ["running", 3, 5],
      ["idle", 5, undefined],
    ]);
  });

  it("reconstructs running, paused, resumed, stopped, and idle segments from timestamps", () => {
    const session = sessionWith([
      {
        id: "run-1",
        timerId: "timer-1",
        name: "Focus",
        durationSeconds: 600,
        startedAt: at(0),
        endedAt: at(10),
        intervals: [
          { startedAt: at(0), endedAt: at(4), elapsedSecondsAtStart: 0 },
          { startedAt: at(7), endedAt: at(10), elapsedSecondsAtStart: 240 },
        ],
      },
    ]);
    const segments = buildSessionSegments(session, base + 12 * 60_000);

    expect(segments.map(({ type, start, end }) => [
      type,
      Math.round((start - base) / 60_000),
      end === undefined ? undefined : Math.round((end - base) / 60_000),
    ])).toEqual([
      ["running", 0, 4],
      ["paused", 4, 7],
      ["running", 7, 10],
      ["idle", 10, undefined],
    ]);
  });

  it("splits overtime and totals only running and overtime time", () => {
    const segments = buildSessionSegments(sessionWith([
      {
        id: "run-1",
        timerId: "timer-1",
        name: "Focus",
        durationSeconds: 60,
        startedAt: at(0),
        intervals: [{ startedAt: at(0), elapsedSecondsAtStart: 0 }],
      },
    ]), base + 3 * 60_000);

    expect(segments.map((segment) => segment.type)).toEqual(["running", "overtime"]);
    expect(getSessionTotals(segments, base + 3 * 60_000)).toEqual({
      runningSeconds: 60,
      overtimeSeconds: 120,
    });
  });
});

describe("SessionTimeline", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("shows the active session starting at anchorAt before the first timer starts", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(at(2)));
    let updateHandler: ((event: MessageEvent) => void) | undefined;
    vi.stubGlobal("EventSource", class {
      addEventListener(name: string, handler: (event: MessageEvent) => void) {
        if (name === "session-update") updateHandler = handler;
      }
      close() {}
    });

    render(SessionTimeline, { props: { apiBase: "http://localhost:4100/api/v1" } });
    updateHandler?.({ data: JSON.stringify({ anchorAt: at(0), runs: [] }) } as MessageEvent);
    await tick();

    const formatLocalTime = (minutes: number) => new Date(base + minutes * 60_000)
      .toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
    expect(screen.getByText(`Session ${formatLocalTime(0)}–${formatLocalTime(2)}`)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Idle: 2 minutes/ })).toBeInTheDocument();
  });

  it("applies the scaling transition class when the session scale doubles", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(base + 30 * 60_000));
    let updateHandler: ((event: MessageEvent) => void) | undefined;
    vi.stubGlobal("EventSource", class {
      addEventListener(name: string, handler: (event: MessageEvent) => void) {
        if (name === "session-update") updateHandler = handler;
      }
      close() {}
    });

    render(SessionTimeline, { props: { apiBase: "http://localhost:4100/api/v1" } });
    updateHandler?.({ data: JSON.stringify({ anchorAt: at(0), runs: [] }) } as MessageEvent);
    await tick();

    const idleBar = screen.getByRole("button", { name: /Idle: 30 minutes/ });
    expect(idleBar).toHaveClass("session-segment");
    expect(idleBar).not.toHaveClass("is-scaling");

    vi.advanceTimersByTime(1000);
    await tick();
    expect(idleBar).toHaveClass("is-scaling");

    vi.advanceTimersByTime(550);
    await tick();
    expect(idleBar).not.toHaveClass("is-scaling");
  });

  it("shows session bounds and running/overtime totals", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(at(3)));
    let updateHandler: ((event: MessageEvent) => void) | undefined;
    vi.stubGlobal("EventSource", class {
      addEventListener(name: string, handler: (event: MessageEvent) => void) {
        if (name === "session-update") updateHandler = handler;
      }
      close() {}
    });

    render(SessionTimeline, { props: { apiBase: "http://localhost:4100/api/v1" } });
    updateHandler?.({
      data: JSON.stringify({
        anchorAt: at(0),
        runs: [{
          id: "run-1",
          timerId: "timer-1",
          name: "Focus",
          durationSeconds: 60,
          startedAt: at(0),
          intervals: [{ startedAt: at(0), elapsedSecondsAtStart: 0 }],
        }],
      }),
    } as MessageEvent);
    await tick();

    const formatLocalTime = (minutes: number) => new Date(base + minutes * 60_000)
      .toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
    expect(screen.getByText(`Session ${formatLocalTime(0)}–${formatLocalTime(3)}`)).toBeInTheDocument();
    expect(screen.getByText(/Running 1m\s*·\s*Over 2m/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Focus running/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Focus overtime/ })).toBeInTheDocument();
  });

  it("shows a tooltip with start/end, run time, and overtime when hovering a timer segment", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(at(3)));
    let updateHandler: ((event: MessageEvent) => void) | undefined;
    vi.stubGlobal("EventSource", class {
      addEventListener(name: string, handler: (event: MessageEvent) => void) {
        if (name === "session-update") updateHandler = handler;
      }
      close() {}
    });

    render(SessionTimeline, { props: { apiBase: "http://localhost:4100/api/v1" } });
    updateHandler?.({
      data: JSON.stringify({
        anchorAt: at(0),
        runs: [{
          id: "run-1",
          timerId: "timer-1",
          name: "Focus",
          durationSeconds: 60,
          startedAt: at(0),
          intervals: [{ startedAt: at(0), elapsedSecondsAtStart: 0 }],
        }],
      }),
    } as MessageEvent);
    await tick();

    const formatLocalTime = (minutes: number) => new Date(base + minutes * 60_000)
      .toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });

    const runningButton = screen.getByRole("button", { name: /Focus running/ });
    await fireEvent.pointerEnter(runningButton);
    const tooltip = screen.getByRole("tooltip");
    expect(tooltip).toHaveTextContent("Focus");
    expect(tooltip).toHaveTextContent(`${formatLocalTime(0)}–${formatLocalTime(3)}`);
    expect(tooltip).toHaveTextContent("Run");
    expect(tooltip).toHaveTextContent("1m");
    expect(tooltip).toHaveTextContent("Overtime");
    expect(tooltip).toHaveTextContent("2m");

    await fireEvent.pointerLeave(runningButton);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("shows a tooltip with start/end time when hovering an idle segment", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(at(5)));
    let updateHandler: ((event: MessageEvent) => void) | undefined;
    vi.stubGlobal("EventSource", class {
      addEventListener(name: string, handler: (event: MessageEvent) => void) {
        if (name === "session-update") updateHandler = handler;
      }
      close() {}
    });

    render(SessionTimeline, { props: { apiBase: "http://localhost:4100/api/v1" } });
    updateHandler?.({ data: JSON.stringify({ anchorAt: at(0), runs: [] }) } as MessageEvent);
    await tick();

    const formatLocalTime = (minutes: number) => new Date(base + minutes * 60_000)
      .toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });

    const idleButton = screen.getByRole("button", { name: /Idle: 5 minutes/ });
    await fireEvent.pointerEnter(idleButton);
    const tooltip = screen.getByRole("tooltip");
    expect(tooltip).toHaveTextContent("Idle");
    expect(tooltip).toHaveTextContent(`${formatLocalTime(0)}–${formatLocalTime(5)}`);
    expect(tooltip).toHaveTextContent("5m");
  });
});
