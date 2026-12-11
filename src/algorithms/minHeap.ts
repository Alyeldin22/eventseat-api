/**
 * Binary min-heap priority queue.
 *
 * The heap lives in a flat array: the children of index `i` are `2i + 1` and
 * `2i + 2`, its parent is `(i - 1) >> 1`. The smallest item (by `compare`)
 * is always at index 0.
 *
 *   push / pop      O(log n)   sift up / sift down along one root-to-leaf path
 *   peek / size     O(1)
 *   from(items)     O(n)       Floyd's bottom-up heapify, not n pushes
 *   drain()         O(n log n) items in priority order
 *
 * Ties: a binary heap is not stable. When equal items must come out in
 * insertion order (a FIFO waitlist), make the comparator break ties with a
 * sequence number or timestamp; `withTieBreaker` does exactly that.
 */

/** Negative when `a` should come out before `b`, positive when after, 0 when equal. */
export type Comparator<T> = (a: T, b: T) => number;

export class MinHeap<T> {
  private readonly items: T[] = [];

  constructor(private readonly compare: Comparator<T>) {}

  /** Builds a heap from existing items in linear time. The input array is not modified. */
  static from<T>(items: Iterable<T>, compare: Comparator<T>): MinHeap<T> {
    const heap = new MinHeap(compare);
    heap.items.push(...items);
    // Every index past the last parent is a leaf, already a valid one-item heap.
    for (let i = (heap.items.length >> 1) - 1; i >= 0; i -= 1) heap.siftDown(i);
    return heap;
  }

  get size(): number {
    return this.items.length;
  }

  isEmpty(): boolean {
    return this.items.length === 0;
  }

  /** The smallest item, without removing it. */
  peek(): T | undefined {
    return this.items[0];
  }

  push(...values: T[]): void {
    for (const value of values) {
      this.items.push(value);
      this.siftUp(this.items.length - 1);
    }
  }

  /** Removes and returns the smallest item. */
  pop(): T | undefined {
    const items = this.items;
    if (items.length === 0) return undefined;
    const top = items[0];
    const last = items.pop()!;
    if (items.length > 0) {
      items[0] = last;
      this.siftDown(0);
    }
    return top;
  }

  /**
   * Pushes `value` and pops the smallest in one sift: cheaper than push + pop.
   * Used to keep the k largest items of a stream in a heap of size k.
   */
  pushPop(value: T): T {
    const top = this.items[0];
    if (top === undefined || this.compare(value, top) <= 0) return value;
    this.items[0] = value;
    this.siftDown(0);
    return top;
  }

  /** Empties the heap and returns its items in priority order. */
  drain(): T[] {
    const out: T[] = [];
    while (this.items.length > 0) out.push(this.pop()!);
    return out;
  }

  /** The items in priority order, leaving the heap untouched. O(n log n). */
  toSortedArray(): T[] {
    return MinHeap.from(this.items, this.compare).drain();
  }

  private siftUp(index: number): void {
    const items = this.items;
    const value = items[index]!;
    let i = index;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.compare(value, items[parent]!) >= 0) break;
      items[i] = items[parent]!;
      i = parent;
    }
    items[i] = value;
  }

  private siftDown(index: number): void {
    const items = this.items;
    const length = items.length;
    const value = items[index]!;
    let i = index;
    for (;;) {
      const left = 2 * i + 1;
      if (left >= length) break;
      const right = left + 1;
      const child = right < length && this.compare(items[right]!, items[left]!) < 0 ? right : left;
      if (this.compare(items[child]!, value) >= 0) break;
      items[i] = items[child]!;
      i = child;
    }
    items[i] = value;
  }
}

/** Chains comparators: the first non-zero result wins. */
export function withTieBreaker<T>(...comparators: Comparator<T>[]): Comparator<T> {
  return (a, b) => {
    for (const compare of comparators) {
      const result = compare(a, b);
      if (result !== 0) return result;
    }
    return 0;
  };
}

/** Comparator for numbers picked from an item, smallest first. */
export function ascendingBy<T>(key: (item: T) => number): Comparator<T> {
  return (a, b) => key(a) - key(b);
}

/** Comparator for numbers picked from an item, largest first. */
export function descendingBy<T>(key: (item: T) => number): Comparator<T> {
  return (a, b) => key(b) - key(a);
}
