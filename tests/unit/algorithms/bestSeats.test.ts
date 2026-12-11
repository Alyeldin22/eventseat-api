import { describe, expect, it } from 'vitest';
import {
  type CandidateRow,
  type CandidateSeat,
  findBestSeats,
} from '../../../src/algorithms/bestSeats.js';

/**
 * Row from a pattern: `.` free, `x` taken, `|` aisle before the next seat.
 * Seat ids are `<key>-<n>`; prices default to 100 each.
 */
function row(key: string, depth: number, pattern: string, prices?: number[]): CandidateRow {
  const seats: CandidateSeat[] = [];
  let aisle = false;
  for (const char of pattern) {
    if (char === '|') {
      aisle = true;
      continue;
    }
    const index = seats.length;
    seats.push({
      id: `${key}-${index + 1}`,
      available: char === '.',
      price: prices?.[index] ?? 100,
      ...(aisle ? { aisleBefore: true } : {}),
    });
    aisle = false;
  }
  return { key, depth, seats };
}

describe('findBestSeats', () => {
  describe('input validation', () => {
    const rows = [row('A', 0, '....')];

    it('rejects a group size that is not a positive integer', () => {
      expect(() => findBestSeats(rows, 0)).toThrow(RangeError);
      expect(() => findBestSeats(rows, -2)).toThrow(RangeError);
      expect(() => findBestSeats(rows, 1.5)).toThrow(RangeError);
    });

    it('rejects a bad limit or weight', () => {
      expect(() => findBestSeats(rows, 2, { limit: 0 })).toThrow(RangeError);
      expect(() => findBestSeats(rows, 2, { weights: { price: -1 } })).toThrow(RangeError);
      expect(() => findBestSeats(rows, 2, { weights: { front: Number.NaN } })).toThrow(RangeError);
    });
  });

  describe('when nothing fits', () => {
    it('returns nothing for an empty venue', () => {
      expect(findBestSeats([], 2)).toEqual([]);
      expect(findBestSeats([row('A', 0, '')], 1)).toEqual([]);
    });

    it('returns nothing when the group is wider than every row', () => {
      expect(findBestSeats([row('A', 0, '...')], 4)).toEqual([]);
    });

    it('returns nothing when the free seats are not adjacent', () => {
      expect(findBestSeats([row('A', 0, '.x.x.x.')], 2)).toEqual([]);
    });

    it('never seats a group across an aisle', () => {
      expect(findBestSeats([row('A', 0, '..|..')], 3)).toEqual([]);
      const [only] = findBestSeats([row('A', 0, '..|..')], 2, { limit: 5 });
      expect(only).toBeDefined();
    });

    it('returns nothing when every seat is taken', () => {
      expect(findBestSeats([row('A', 0, 'xxxx'), row('B', 1, 'xxxx')], 1)).toEqual([]);
    });
  });

  describe('centrality', () => {
    it('puts the group in the middle of an empty row', () => {
      const [best] = findBestSeats([row('A', 0, '.........')], 3);
      expect(best!.seatIds).toEqual(['A-4', 'A-5', 'A-6']);
      expect(best!.breakdown.centrality).toBe(1);
    });

    it('picks the most central free block when the middle is taken', () => {
      const [best] = findBestSeats([row('A', 0, '..x.xxx..x.')], 2);
      // Free pairs: 1-2 and 8-9; 8-9 is closer to the middle (6).
      expect(best!.seatIds).toEqual(['A-8', 'A-9']);
    });

    it('scores a one-seat row as fully central', () => {
      const [best] = findBestSeats([row('A', 0, '.')], 1);
      expect(best!.breakdown.centrality).toBe(1);
    });
  });

  describe('row depth', () => {
    it('prefers the front row when everything else is equal', () => {
      const [best] = findBestSeats([row('B', 0.5, '.....'), row('A', 0, '.....')], 3);
      expect(best!.rowKey).toBe('A');
      expect(best!.breakdown.front).toBe(1);
    });

    it('clamps depth to [0, 1]', () => {
      const [front, back] = findBestSeats([row('A', -3, '...'), row('Z', 7, '...')], 1, {
        limit: 2,
      });
      expect(front!.breakdown.front).toBe(1);
      expect(back!.breakdown.front).toBe(0);
    });

    it('lets a central back seat beat an edge seat in front', () => {
      const front = row('A', 0, 'xxxxxxx..');
      const back = row('M', 0.2, '.........');
      const [best] = findBestSeats([front, back], 2);
      expect(best!.rowKey).toBe('M');
    });
  });

  describe('price', () => {
    it('normalises against the seats on sale and prefers cheaper blocks', () => {
      const cheap = row('C', 0.5, '....', [50, 50, 50, 50]);
      const dear = row('D', 0.5, '....', [150, 150, 150, 150]);
      const [first, second] = findBestSeats([dear, cheap], 2, { limit: 2 });
      expect(first!.rowKey).toBe('C');
      expect(first!.total).toBe(100);
      expect(first!.breakdown.price).toBe(1);
      expect(second!.breakdown.price).toBe(0);
    });

    it('ignores the price of taken seats when normalising', () => {
      const [best] = findBestSeats([row('A', 0, 'x..', [1_000, 100, 100])], 2);
      expect(best!.breakdown.price).toBe(1);
    });

    it('sums prices correctly while the window slides over mixed prices', () => {
      const prices = [10, 20, 30, 40, 50, 60];
      const [best] = findBestSeats([row('A', 0, '......', prices)], 3, {
        weights: { centrality: 0, front: 0, price: 1, orphanPenalty: 0 },
      });
      expect(best!.seatIds).toEqual(['A-1', 'A-2', 'A-3']);
      expect(best!.total).toBe(60);
    });

    it('can be made to rank by price alone', () => {
      const centreDear = row('A', 0, '.....', [100, 100, 900, 100, 100]);
      const [best] = findBestSeats([centreDear], 1, {
        weights: { centrality: 0, front: 0, price: 1 },
      });
      expect(best!.total).toBe(100);
    });
  });

  describe('stranded single seats', () => {
    it('avoids the block that would leave a single seat alone on each side', () => {
      // With centrality ignored, 2-3 strands seats 1 and 4; 1-2 and 3-4 strand nobody.
      const [best] = findBestSeats([row('A', 0, '....')], 2, {
        weights: { centrality: 0, front: 0, price: 1 },
      });
      expect(best!.seatIds).toEqual(['A-1', 'A-2']);
      expect(best!.breakdown.orphans).toBe(0);
    });

    it('counts a seat stranded against the row end or an aisle', () => {
      // Seat 3 is central; seat 2 is boxed in by a taken seat, seat 4 by an aisle.
      const [strandedBoth] = findBestSeats([row('A', 0, 'x...|.')], 1, {
        limit: 1,
        weights: { centrality: 1, front: 0, price: 0, orphanPenalty: 0 },
      });
      expect(strandedBoth!.seatIds).toEqual(['A-3']);
      expect(strandedBoth!.breakdown.orphans).toBe(2);
    });

    it('does not count a neighbour that sits across an aisle', () => {
      const [best] = findBestSeats([row('A', 0, '.|..')], 2);
      expect(best!.seatIds).toEqual(['A-2', 'A-3']);
      expect(best!.breakdown.orphans).toBe(0);
    });

    it('does not count a neighbour that still has a free seat beyond it', () => {
      const [best] = findBestSeats([row('A', 0, '.....')], 1, {
        weights: { centrality: 1, front: 0, price: 0, orphanPenalty: 1 },
      });
      expect(best!.seatIds).toEqual(['A-3']);
      expect(best!.breakdown.orphans).toBe(0);
    });
  });

  describe('suggestions', () => {
    it('returns at most one block per row, best first, up to the limit', () => {
      const rows = ['A', 'B', 'C', 'D', 'E'].map((key, i) => row(key, i / 4, '........'));
      const blocks = findBestSeats(rows, 2, { limit: 3 });
      expect(blocks.map((b) => b.rowKey)).toEqual(['A', 'B', 'C']);
      const scores = blocks.map((b) => b.score);
      expect(scores).toEqual([...scores].sort((a, b) => b - a));
    });

    it('returns fewer suggestions when fewer rows fit', () => {
      const blocks = findBestSeats([row('A', 0, '....'), row('B', 0, 'x.x.')], 2, { limit: 3 });
      expect(blocks).toHaveLength(1);
    });

    it('breaks score ties by price, then by row order', () => {
      const a = row('A', 0, '...', [100, 100, 100]);
      const b = row('B', 0, '...', [100, 100, 100]);
      expect(findBestSeats([b, a], 1, { limit: 2 }).map((x) => x.rowKey)).toEqual(['B', 'A']);
    });

    it('returns seat ids in row order, a stable start index and the block total', () => {
      const [best] = findBestSeats([row('A', 0, 'x....x', [0, 10, 20, 30, 40, 0])], 4);
      expect(best).toMatchObject({
        rowKey: 'A',
        start: 1,
        seatIds: ['A-2', 'A-3', 'A-4', 'A-5'],
        total: 100,
      });
    });

    it('handles a group as wide as the row', () => {
      const [best] = findBestSeats([row('A', 0, '....')], 4);
      expect(best!.seatIds).toHaveLength(4);
      expect(best!.breakdown.centrality).toBe(1);
    });
  });

  it('agrees with a brute-force search on random venues', () => {
    let state = 12345;
    const next = () => {
      state = (state * 1_103_515_245 + 12_345) % 2 ** 31;
      return state / 2 ** 31;
    };
    for (let trial = 0; trial < 200; trial += 1) {
      const rows: CandidateRow[] = Array.from({ length: 1 + Math.floor(next() * 6) }, (_, r) => ({
        key: `R${r}`,
        depth: next(),
        seats: Array.from({ length: Math.floor(next() * 14) }, (_, s) => ({
          id: `R${r}-${s}`,
          available: next() < 0.7,
          price: 100 * (1 + Math.floor(next() * 4)),
          ...(next() < 0.1 ? { aisleBefore: true } : {}),
        })),
      }));
      const groupSize = 1 + Math.floor(next() * 4);

      // Brute force: every window of every row that is free and aisle-free.
      const bestPerRow = new Map<string, number>();
      for (const candidate of rows) {
        for (let start = 0; start + groupSize <= candidate.seats.length; start += 1) {
          const window = candidate.seats.slice(start, start + groupSize);
          const fits =
            window.every((s) => s.available) && window.slice(1).every((s) => !s.aisleBefore);
          if (fits) bestPerRow.set(candidate.key, 0);
        }
      }

      const blocks = findBestSeats(rows, groupSize, { limit: 100 });
      expect(new Set(blocks.map((b) => b.rowKey))).toEqual(new Set(bestPerRow.keys()));
      for (const block of blocks) {
        const source = rows.find((r) => r.key === block.rowKey)!;
        const window = source.seats.slice(block.start, block.start + groupSize);
        expect(window.every((s) => s.available)).toBe(true);
        expect(block.total).toBe(window.reduce((sum, s) => sum + s.price, 0));
      }
    }
  });
});
