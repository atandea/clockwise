import type { TimerSessionData, TimerSessionRunData } from "#shared/api/api";

export type SessionSegmentType = "running" | "overtime" | "paused" | "idle";

export interface SessionSegment {
  type: SessionSegmentType;
  start: number;
  end?: number;
  timerName: string;
}

export interface SessionTotals {
  runningSeconds: number;
  overtimeSeconds: number;
}

const INITIAL_SCALE_MS = 30 * 60 * 1000;

export function getSessionScale(sessionStart: number, now: number): number {
  let scale = INITIAL_SCALE_MS;
  while (now - sessionStart > scale) scale *= 2;
  return scale;
}

export function getSessionStart(session: TimerSessionData): number | null {
  const anchor = session.anchorAt ? Date.parse(session.anchorAt) : Number.NaN;
  if (Number.isFinite(anchor)) return anchor;

  const runStarts = session.runs
    .map((run) => Date.parse(run.startedAt))
    .filter((start) => Number.isFinite(start));
  return runStarts.length > 0 ? Math.min(...runStarts) : null;
}

function getRunSegments(run: TimerSessionRunData, now: number): SessionSegment[] {
  const segments: SessionSegment[] = [];
  const intervals = run.intervals
    .map((interval) => ({
      start: Date.parse(interval.startedAt),
      end: interval.endedAt ? Date.parse(interval.endedAt) : undefined,
      elapsedAtStart: interval.elapsedSecondsAtStart,
    }))
    .filter((interval) => Number.isFinite(interval.start))
    .sort((left, right) => left.start - right.start);

  for (let index = 0; index < intervals.length; index += 1) {
    const interval = intervals[index];
    const intervalEnd = Math.max(interval.start, interval.end ?? now);
    const allocatedEnd = interval.start + Math.max(0, run.durationSeconds - interval.elapsedAtStart) * 1000;
    const runningEnd = Math.min(intervalEnd, allocatedEnd);

    if (runningEnd > interval.start) {
      segments.push({
        type: "running",
        start: interval.start,
        end: interval.end === undefined && intervalEnd <= allocatedEnd ? undefined : runningEnd,
        timerName: run.name,
      });
    }
    if (intervalEnd > Math.max(interval.start, allocatedEnd)) {
      const overtimeStart = Math.max(interval.start, allocatedEnd);
      segments.push({
        type: "overtime",
        start: overtimeStart,
        end: interval.end === undefined && intervalEnd > allocatedEnd ? undefined : intervalEnd,
        timerName: run.name,
      });
    }

    const nextInterval = intervals[index + 1];
    if (nextInterval && interval.end !== undefined && nextInterval.start > interval.end) {
      segments.push({
        type: "paused",
        start: interval.end,
        end: nextInterval.start,
        timerName: run.name,
      });
    } else if (
      !nextInterval &&
      !run.endedAt &&
      interval.end !== undefined &&
      now > interval.end
    ) {
      segments.push({
        type: "paused",
        start: interval.end,
        timerName: run.name,
      });
    }
  }

  return segments;
}

export function buildSessionSegments(session: TimerSessionData, now: number): SessionSegment[] {
  const sessionStart = getSessionStart(session);
  if (sessionStart === null) return [];

  const runs = [...session.runs].sort(
    (left, right) => Date.parse(left.startedAt) - Date.parse(right.startedAt),
  );
  const spans = runs
    .flatMap((run) => getRunSegments(run, now))
    .sort((left, right) => left.start - right.start);
  const result: SessionSegment[] = [];
  let cursor = sessionStart;

  for (const segment of spans) {
    const segmentEnd = segment.end ?? now;
    if (segment.start > cursor) {
      result.push({ type: "idle", start: cursor, end: segment.start, timerName: "" });
    }
    if (segmentEnd > cursor) {
      const start = Math.max(cursor, segment.start);
      result.push({ ...segment, start });
      cursor = Math.max(cursor, segmentEnd);
    }
  }

  if (cursor < now) result.push({ type: "idle", start: cursor, timerName: "" });
  return result;
}

export function getSessionTotals(segments: SessionSegment[], now: number): SessionTotals {
  return segments.reduce(
    (totals, segment) => {
      const duration = Math.max(0, ((segment.end ?? now) - segment.start) / 1000);
      if (segment.type === "running") totals.runningSeconds += duration;
      if (segment.type === "overtime") totals.overtimeSeconds += duration;
      return totals;
    },
    { runningSeconds: 0, overtimeSeconds: 0 },
  );
}