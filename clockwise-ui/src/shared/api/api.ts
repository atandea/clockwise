import { writable, type Readable } from "svelte/store";

export const timerWindowOpen = writable<boolean>(false);
export const autoLaunchAttempted = writable<boolean>(false);
export const serverStatus = writable<"starting" | "running" | "error">("starting");
export const appLocalIp = writable<string>("");
export const appAuthStatus = writable<AuthStatus | null>(null);
export const appServerPin = writable<string>("");
export const appSettings = writable<any>(null);

export type TimerMode = "countdown" | "countup";

export interface TimerSessionIntervalData {
  startedAt: string;
  endedAt?: string;
  elapsedSecondsAtStart: number;
}

export interface TimerSessionRunData {
  id: string;
  timerId: string;
  name: string;
  durationSeconds: number;
  startedAt: string;
  endedAt?: string;
  intervals: TimerSessionIntervalData[];
}

export interface TimerSessionData {
  sessionId?: string;
  anchorAt: string | null;
  runs: TimerSessionRunData[];
}

export interface TimerEventData {
  status: "running" | "paused" | "stopped" | "overtime" | "idle" | "error" | "connecting";
  remainingSeconds: number;
  elapsedSeconds?: number;
  totalSeconds: number;
  name: string;
  progressPercent: number;
  timerId: string | null;
  mode?: TimerMode;
}

export interface AuthStatus {
  authorized: boolean;
  requiresPin: boolean;
  pinEnabled: boolean;
  pinLockAtStartup: boolean;
  local: boolean;
  lockoutRemainingMs?: number;
}

export function getApiBaseUrl(): string {
  if (globalThis.window === undefined) {
    return "http://localhost:4100/api/v1";
  }
  const host = globalThis.window.location.hostname;
  if (host === "tauri.localhost") {
    return "http://localhost:4100/api/v1";
  }
  return `http://${host}:4100/api/v1`;
}

export function getCleanHostname(): string {
  if (globalThis.window === undefined) {
    return "localhost";
  }
  const host = globalThis.window.location.hostname;
  return host === "tauri.localhost" ? "localhost" : host;
}

export function getPin(): string | null {
  if (globalThis.window === undefined) return null;
  return sessionStorage.getItem("clockwise_pin");
}

export function setPin(pin: string) {
  if (globalThis.window !== undefined) {
    sessionStorage.setItem("clockwise_pin", pin);
  }
}

export async function fetchWithPin(url: string, options: RequestInit = {}): Promise<Response> {
  const pin = getPin();
  const headers = new Headers(options.headers || {});
  if (pin) {
    headers.set("Authorization", `PIN ${pin}`);
  }
  return fetch(url, { cache: "no-store", ...options, headers });
}

export async function checkAuth(): Promise<AuthStatus | null> {
  const apiBase = getApiBaseUrl();
  try {
    const res = await fetchWithPin(`${apiBase}/security/status`);
    if (res.ok) {
      const data = await res.json();
      appAuthStatus.set(data);
      return data;
    }
  } catch (err) {
    console.error("Auth check failed:", err);
  }
  return null;
}

// SHARED SSE STORE
const INITIAL_DATA: TimerEventData = {
  status: "idle",
  remainingSeconds: 0,
  elapsedSeconds: 0,
  totalSeconds: 0,
  name: "Clockwise",
  progressPercent: 0,
  timerId: null,
  mode: "countdown"
};

const _timerEvents = writable<TimerEventData>(INITIAL_DATA);
let _eventSource: EventSource | null = null;
let _useCount = 0;

export const timerEvents: Readable<TimerEventData> = {
  subscribe: (run: (value: TimerEventData) => void) => {
    if (globalThis.window === undefined) {
      return _timerEvents.subscribe(run);
    }

    if (_useCount === 0) {
      const apiBase = getApiBaseUrl();
      const pin = getPin();
      const url = new URL(`${apiBase}/timers/subscribe`, globalThis.window.location.origin);
      if (pin) url.searchParams.set("pin", pin);

      _eventSource = new EventSource(url.toString());
      _eventSource.addEventListener("timer-tick", (e) => {
        try {
          const data = JSON.parse(e.data);

          if (data.status === "settings-updated") {
            console.log("Settings updated");
            const apiBase = getApiBaseUrl();
            fetchWithPin(`${apiBase}/settings`)
              .then(res => res.json())
              .then(settings => appSettings.set(settings))
              .catch(err => console.error("Failed to fetch updated settings", err));
            return;
          }

          _timerEvents.set(data);
        } catch (err) {
          console.error("Failed to parse timer event", err);
        }
      });

      _eventSource.onerror = () => {
        _timerEvents.update((s: TimerEventData) => ({ ...s, status: "error" }));
      };
    }

    _useCount++;
    const unsubscribe = _timerEvents.subscribe(run);

    return () => {
      unsubscribe();
      _useCount--;
      if (_useCount === 0 && _eventSource) {
        _eventSource.close();
        _eventSource = null;
      }
    };
  }
};
