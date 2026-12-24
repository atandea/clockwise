export interface TimerSessionInterval {
  startedAt: string;
  endedAt?: string;
  elapsedSecondsAtStart: number;
}

export interface TimerSessionRun {
  id: string;
  timerId: string;
  name: string;
  durationSeconds: number;
  startedAt: string;
  endedAt?: string;
  intervals: TimerSessionInterval[];
}

export interface TimerSession {
  sessionId: string;
  anchorAt: string | null;
  runs: TimerSessionRun[];
}