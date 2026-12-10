import { describe, expect, it } from 'vitest';
import {
  clampEnd,
  contains,
  earliestEnd,
  hasEnded,
  isEmpty,
  overlaps,
  partitionByExpiry,
  remainingMs,
  windowFrom,
} from '../../../src/algorithms/timeWindow.js';

const T0 = Date.UTC(2026, 11, 10, 12, 0, 0);
const min = (n: number) => T0 + n * 60_000;
const w = (start: number, end: number) => ({ start: min(start), end: min(end) });

describe('timeWindow', () => {
  describe('windowFrom', () => {
    it('builds a window of the given length from a Date or a number', () => {
      expect(windowFrom(new Date(T0), 10 * 60_000)).toEqual({
        start: new Date(T0),
        end: new Date(min(10)),
      });
      expect(windowFrom(T0, 0)).toEqual({ start: new Date(T0), end: new Date(T0) });
    });

    it('rejects negative or non-finite durations', () => {
      expect(() => windowFrom(T0, -1)).toThrow(RangeError);
      expect(() => windowFrom(T0, Number.NaN)).toThrow(RangeError);
      expect(() => windowFrom(T0, Infinity)).toThrow(RangeError);
    });
  });

  describe('contains', () => {
    it('is half-open: includes the start, excludes the end', () => {
      expect(contains(w(0, 10), min(0))).toBe(true);
      expect(contains(w(0, 10), min(9.99))).toBe(true);
      expect(contains(w(0, 10), min(10))).toBe(false);
      expect(contains(w(0, 10), min(-0.01))).toBe(false);
    });

    it('accepts Date instants and treats empty windows as containing nothing', () => {
      expect(contains({ start: new Date(min(0)), end: new Date(min(5)) }, new Date(min(1)))).toBe(
        true,
      );
      expect(contains(w(5, 5), min(5))).toBe(false);
      expect(isEmpty(w(5, 5))).toBe(true);
      expect(isEmpty(w(5, 4))).toBe(true);
      expect(isEmpty(w(4, 5))).toBe(false);
    });
  });

  describe('overlaps', () => {
    it.each([
      ['identical', w(0, 10), w(0, 10), true],
      ['partial overlap', w(0, 10), w(5, 15), true],
      ['containment', w(0, 10), w(2, 3), true],
      ['touching ends do not overlap', w(0, 10), w(10, 20), false],
      ['disjoint', w(0, 10), w(11, 20), false],
      ['empty window never overlaps', w(5, 5), w(0, 10), false],
    ])('%s', (_name, a, b, expected) => {
      expect(overlaps(a, b)).toBe(expected);
      expect(overlaps(b, a)).toBe(expected);
    });
  });

  describe('expiry', () => {
    it('reports ended windows and clamps remaining time at zero', () => {
      const hold = w(0, 10);
      expect(hasEnded(hold, min(9))).toBe(false);
      expect(hasEnded(hold, min(10))).toBe(true);
      expect(remainingMs(hold, min(4))).toBe(6 * 60_000);
      expect(remainingMs(hold, min(10))).toBe(0);
      expect(remainingMs(hold, min(60))).toBe(0);
    });

    it('clamps a window to a limit, possibly making it empty', () => {
      expect(clampEnd(w(0, 10), min(5))).toEqual({
        start: new Date(min(0)),
        end: new Date(min(5)),
      });
      expect(clampEnd(w(0, 10), min(30)).end).toEqual(new Date(min(10)));
      expect(isEmpty(clampEnd(w(0, 10), min(-1)))).toBe(true);
    });
  });

  describe('partitionByExpiry', () => {
    const holds = [
      { id: 'a', expiresAt: new Date(min(5)) },
      { id: 'b', expiresAt: new Date(min(15)) },
      { id: 'c', expiresAt: new Date(min(10)) },
      { id: 'd', expiresAt: new Date(min(1)) },
    ];

    it('splits items by whether their end has passed, keeping order', () => {
      const { active, expired } = partitionByExpiry(holds, (h) => h.expiresAt, min(10));
      expect(active.map((h) => h.id)).toEqual(['b']);
      expect(expired.map((h) => h.id)).toEqual(['a', 'c', 'd']);
    });

    it('handles empty input', () => {
      expect(partitionByExpiry([], () => 0, T0)).toEqual({ active: [], expired: [] });
    });
  });

  describe('earliestEnd', () => {
    it('finds the next expiry or null when there is none', () => {
      expect(earliestEnd([min(7), min(3), min(9)], (t) => t)).toEqual(new Date(min(3)));
      expect(earliestEnd([], (t: number) => t)).toBeNull();
    });
  });
});
