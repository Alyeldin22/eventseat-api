/**
 * Half-open time windows `[start, end)` and the checks seat holds are built on.
 *
 * Instants are compared as epoch milliseconds, so every function accepts a
 * `Date` or a number. A window whose end is not after its start is empty: it
 * contains no instant and overlaps nothing. All functions are pure.
 */
export type Instant = Date | number;

export interface TimeWindow {
  start: Instant;
  end: Instant;
}

const ms = (instant: Instant): number =>
  typeof instant === 'number' ? instant : instant.getTime();

/** A window that opens at `start` and lasts `durationMs`. */
export function windowFrom(start: Instant, durationMs: number): { start: Date; end: Date } {
  if (!Number.isFinite(durationMs) || durationMs < 0) {
    throw new RangeError(`durationMs must be a non-negative finite number, got ${durationMs}`);
  }
  const startMs = ms(start);
  return { start: new Date(startMs), end: new Date(startMs + durationMs) };
}

export function isEmpty(window: TimeWindow): boolean {
  return ms(window.end) <= ms(window.start);
}

/** `start <= instant < end`. */
export function contains(window: TimeWindow, instant: Instant): boolean {
  const t = ms(instant);
  return ms(window.start) <= t && t < ms(window.end);
}

/** Half-open windows overlap when each starts before the other ends; touching ends do not overlap. */
export function overlaps(a: TimeWindow, b: TimeWindow): boolean {
  if (isEmpty(a) || isEmpty(b)) return false;
  return ms(a.start) < ms(b.end) && ms(b.start) < ms(a.end);
}

/** True once `now` has reached the end of the window. */
export function hasEnded(window: Pick<TimeWindow, 'end'>, now: Instant): boolean {
  return ms(now) >= ms(window.end);
}

/** Milliseconds left until the window ends, never negative. */
export function remainingMs(window: Pick<TimeWindow, 'end'>, now: Instant): number {
  return Math.max(0, ms(window.end) - ms(now));
}

/**
 * Shortens a window so it ends no later than `limit` (a hold must not outlive
 * the event it is for). The result may be empty when `limit <= start`.
 */
export function clampEnd(window: TimeWindow, limit: Instant): { start: Date; end: Date } {
  return {
    start: new Date(ms(window.start)),
    end: new Date(Math.min(ms(window.end), ms(limit))),
  };
}

/**
 * Splits items into those whose window is still running at `now` and those
 * that have ended, preserving input order. One pass, O(n).
 */
export function partitionByExpiry<T>(
  items: readonly T[],
  endOf: (item: T) => Instant,
  now: Instant,
): { active: T[]; expired: T[] } {
  const active: T[] = [];
  const expired: T[] = [];
  const t = ms(now);
  for (const item of items) {
    (ms(endOf(item)) <= t ? expired : active).push(item);
  }
  return { active, expired };
}

/** The earliest end among the items, or null for an empty list (when the next sweep is due). */
export function earliestEnd<T>(items: readonly T[], endOf: (item: T) => Instant): Date | null {
  let min = Infinity;
  for (const item of items) min = Math.min(min, ms(endOf(item)));
  return Number.isFinite(min) ? new Date(min) : null;
}
