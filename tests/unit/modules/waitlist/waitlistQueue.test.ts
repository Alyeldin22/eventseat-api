import { describe, expect, it } from 'vitest';
import {
  planOffers,
  positionOf,
  queueOrder,
  waitlistOrder,
} from '../../../../src/modules/waitlist/waitlistQueue.js';

const T0 = Date.UTC(2026, 11, 11, 9, 0, 0);
const entry = (id: string, minute: number, quantity = 1, accessible = false) => ({
  id,
  joinedAt: new Date(T0 + minute * 60_000),
  quantity,
  accessible,
});

describe('waitlist queue', () => {
  const queue = [
    entry('c', 3),
    entry('a', 1),
    entry('d', 4, 2, true),
    entry('b', 2),
    entry('e', 1), // same minute as `a`: the id decides
  ];

  it('serves accessible needs first, then first come first served, then by id', () => {
    expect(queueOrder(queue).map((e) => e.id)).toEqual(['d', 'a', 'e', 'b', 'c']);
  });

  it('orders totally and consistently', () => {
    expect(waitlistOrder(entry('x', 1), entry('x', 1))).toBe(0);
    expect(Math.sign(waitlistOrder(queue[1]!, queue[4]!))).toBe(-1);
    expect(Math.sign(waitlistOrder(queue[4]!, queue[1]!))).toBe(1);
  });

  it('computes 1-based positions without sorting', () => {
    const order = queueOrder(queue);
    order.forEach((e, i) => expect(positionOf(queue, e)).toBe(i + 1));
    expect(positionOf([], entry('z', 0))).toBe(1);
  });

  describe('planOffers', () => {
    it('offers in queue order while seats last', () => {
      const plan = planOffers(queue, 3);
      expect(plan.offered.map((e) => e.id)).toEqual(['d', 'a']);
      expect(plan.remaining).toBe(0);
    });

    it('passes over a group that does not fit and serves a smaller one behind it', () => {
      const plan = planOffers([entry('big', 1, 4), entry('pair', 2, 2), entry('solo', 3, 1)], 3);
      expect(plan.offered.map((e) => e.id)).toEqual(['pair', 'solo']);
      expect(plan.remaining).toBe(0);
    });

    it('offers nothing without free seats or without waiting entries', () => {
      expect(planOffers(queue, 0).offered).toEqual([]);
      expect(planOffers(queue, -5)).toEqual({ offered: [], remaining: 0 });
      expect(planOffers([], 10)).toEqual({ offered: [], remaining: 10 });
    });

    it('offers everyone when there is room, leaving the rest free', () => {
      const plan = planOffers(queue, 100);
      expect(plan.offered).toHaveLength(queue.length);
      expect(plan.remaining).toBe(100 - 6);
    });

    it('does not modify its input', () => {
      const input = [...queue];
      planOffers(input, 2);
      expect(input).toEqual(queue);
    });
  });
});
