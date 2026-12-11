import { describe, expect, it } from 'vitest';
import {
  ascendingBy,
  descendingBy,
  MinHeap,
  withTieBreaker,
} from '../../../src/algorithms/minHeap.js';

const numeric = (a: number, b: number) => a - b;

/** Deterministic pseudo-random numbers (mulberry32) so failures are reproducible. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

describe('MinHeap', () => {
  it('is empty when created', () => {
    const heap = new MinHeap(numeric);
    expect(heap.size).toBe(0);
    expect(heap.isEmpty()).toBe(true);
    expect(heap.peek()).toBeUndefined();
    expect(heap.pop()).toBeUndefined();
  });

  it('pops items smallest first', () => {
    const heap = new MinHeap(numeric);
    heap.push(5, 3, 8, 1, 9, 2);
    expect(heap.peek()).toBe(1);
    expect(heap.size).toBe(6);
    expect(heap.drain()).toEqual([1, 2, 3, 5, 8, 9]);
    expect(heap.isEmpty()).toBe(true);
  });

  it('keeps duplicates', () => {
    const heap = MinHeap.from([2, 1, 2, 1, 2], numeric);
    expect(heap.drain()).toEqual([1, 1, 2, 2, 2]);
  });

  it('handles a single item', () => {
    const heap = new MinHeap(numeric);
    heap.push(42);
    expect(heap.pop()).toBe(42);
    expect(heap.pop()).toBeUndefined();
  });

  it('heapifies existing items without changing the input', () => {
    const input = [9, 4, 7, 1, 8, 2, 6, 3, 5];
    const heap = MinHeap.from(input, numeric);
    expect(input).toEqual([9, 4, 7, 1, 8, 2, 6, 3, 5]);
    expect(heap.toSortedArray()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    // toSortedArray leaves the heap as it was.
    expect(heap.size).toBe(9);
    expect(heap.pop()).toBe(1);
  });

  it('heapifies in linear time (comparisons stay below 2n)', () => {
    let comparisons = 0;
    const counting = (a: number, b: number) => {
      comparisons += 1;
      return a - b;
    };
    const next = random(7);
    const items = Array.from({ length: 10_000 }, () => next());
    MinHeap.from(items, counting);
    expect(comparisons).toBeLessThan(2 * items.length);
  });

  it('matches a sorted array on random interleaved pushes and pops', () => {
    const next = random(42);
    const heap = new MinHeap(numeric);
    const reference: number[] = [];
    for (let step = 0; step < 5_000; step += 1) {
      if (reference.length > 0 && next() < 0.4) {
        reference.sort(numeric);
        expect(heap.pop()).toBe(reference.shift());
      } else {
        const value = Math.floor(next() * 1_000);
        heap.push(value);
        reference.push(value);
      }
      expect(heap.size).toBe(reference.length);
    }
    expect(heap.drain()).toEqual(reference.sort(numeric));
  });

  describe('pushPop', () => {
    it('returns the pushed value when it is not larger than the top', () => {
      const heap = MinHeap.from([5, 7], numeric);
      expect(heap.pushPop(3)).toBe(3);
      expect(heap.pushPop(5)).toBe(5);
      expect(heap.toSortedArray()).toEqual([5, 7]);
    });

    it('replaces the top when the pushed value is larger', () => {
      const heap = MinHeap.from([5, 7], numeric);
      expect(heap.pushPop(6)).toBe(5);
      expect(heap.toSortedArray()).toEqual([6, 7]);
    });

    it('returns the value itself on an empty heap', () => {
      const heap = new MinHeap(numeric);
      expect(heap.pushPop(1)).toBe(1);
      expect(heap.size).toBe(0);
    });

    it('keeps the k largest items of a stream', () => {
      const next = random(3);
      const stream = Array.from({ length: 500 }, () => Math.floor(next() * 10_000));
      const k = 10;
      const heap = MinHeap.from(stream.slice(0, k), numeric);
      for (const value of stream.slice(k)) heap.pushPop(value);
      const expected = [...stream].sort(numeric).slice(-k);
      expect(heap.drain()).toEqual(expected);
    });
  });
});

describe('comparator helpers', () => {
  interface Entry {
    name: string;
    priority: number;
    seq: number;
  }
  const entries: Entry[] = [
    { name: 'c', priority: 1, seq: 3 },
    { name: 'a', priority: 1, seq: 1 },
    { name: 'd', priority: 0, seq: 4 },
    { name: 'b', priority: 1, seq: 2 },
  ];

  it('breaks ties in order, giving a stable FIFO within a priority', () => {
    const compare = withTieBreaker<Entry>(
      ascendingBy((e) => e.priority),
      ascendingBy((e) => e.seq),
    );
    const order = MinHeap.from(entries, compare)
      .drain()
      .map((e) => e.name);
    expect(order).toEqual(['d', 'a', 'b', 'c']);
  });

  it('turns the min-heap into a max-heap with descendingBy', () => {
    const order = MinHeap.from(
      entries,
      withTieBreaker<Entry>(
        descendingBy((e) => e.priority),
        descendingBy((e) => e.seq),
      ),
    )
      .drain()
      .map((e) => e.name);
    expect(order).toEqual(['c', 'b', 'a', 'd']);
  });

  it('returns 0 when every comparator ties', () => {
    expect(withTieBreaker<number>()(1, 2)).toBe(0);
  });
});
