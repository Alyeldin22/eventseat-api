/**
 * Least-recently-used cache with O(1) `get`, `set` and `delete`.
 *
 * A hash map gives constant-time lookup of a key's node; a doubly linked list
 * keeps the nodes in recency order (head = most recent, tail = least recent),
 * so promoting a node or evicting the oldest one is a constant number of
 * pointer updates. Sentinel head/tail nodes remove every null check from the
 * list operations.
 *
 * Optional time-to-live: an entry older than `ttlMs` is treated as missing and
 * removed lazily the next time it is touched. Time comes from an injected
 * `now()` so the behaviour is deterministic under test.
 */

export interface LruCacheOptions<K = unknown, V = unknown> {
  /** Maximum number of entries; must be a positive integer. */
  capacity: number;
  /** Entries expire this many milliseconds after they were written. */
  ttlMs?: number;
  /** Millisecond clock; defaults to `Date.now`. */
  now?: () => number;
  /** Called when an entry is pushed out to make room (not on delete/expiry). */
  onEvict?: (key: K, value: V) => void;
}

export interface LruCacheStats {
  size: number;
  capacity: number;
  hits: number;
  misses: number;
  evictions: number;
  /** hits / (hits + misses), or 0 before the first read. */
  hitRate: number;
}

interface Node<K, V> {
  key: K;
  value: V;
  expiresAt: number;
  prev: Node<K, V>;
  next: Node<K, V>;
}

export class LruCache<K, V> {
  private readonly map = new Map<K, Node<K, V>>();
  private readonly head: Node<K, V>;
  private readonly tail: Node<K, V>;
  private readonly capacity: number;
  private readonly ttlMs: number;
  private readonly now: () => number;
  private readonly onEvict: ((key: K, value: V) => void) | undefined;
  private hits = 0;
  private misses = 0;
  private evictions = 0;

  constructor(options: LruCacheOptions<K, V>) {
    if (!Number.isInteger(options.capacity) || options.capacity < 1) {
      throw new RangeError(`LRU capacity must be a positive integer, got ${options.capacity}`);
    }
    if (options.ttlMs !== undefined && !(options.ttlMs > 0)) {
      throw new RangeError(`LRU ttlMs must be positive, got ${options.ttlMs}`);
    }
    this.capacity = options.capacity;
    this.ttlMs = options.ttlMs ?? Number.POSITIVE_INFINITY;
    this.now = options.now ?? Date.now;
    this.onEvict = options.onEvict;

    // Sentinels: their key/value are never read.
    const head = { expiresAt: Number.POSITIVE_INFINITY } as Node<K, V>;
    const tail = { expiresAt: Number.POSITIVE_INFINITY } as Node<K, V>;
    head.next = tail;
    tail.prev = head;
    head.prev = head;
    tail.next = tail;
    this.head = head;
    this.tail = tail;
  }

  get size(): number {
    return this.map.size;
  }

  /** Returns the value and marks it most recently used. */
  get(key: K): V | undefined {
    const node = this.liveNode(key);
    if (!node) {
      this.misses += 1;
      return undefined;
    }
    this.hits += 1;
    this.moveToFront(node);
    return node.value;
  }

  /** Reads without changing recency or statistics. */
  peek(key: K): V | undefined {
    return this.liveNode(key)?.value;
  }

  has(key: K): boolean {
    return this.liveNode(key) !== undefined;
  }

  /** Inserts or replaces a value, evicting the least recently used entry when full. */
  set(key: K, value: V): this {
    const expiresAt = this.now() + this.ttlMs;
    const existing = this.map.get(key);
    if (existing) {
      existing.value = value;
      existing.expiresAt = expiresAt;
      this.moveToFront(existing);
      return this;
    }

    if (this.map.size >= this.capacity) {
      this.evictLeastRecent();
    }

    const node = { key, value, expiresAt } as Node<K, V>;
    this.insertAfterHead(node);
    this.map.set(key, node);
    return this;
  }

  delete(key: K): boolean {
    const node = this.map.get(key);
    if (!node) return false;
    this.unlink(node);
    this.map.delete(key);
    return true;
  }

  /** Removes every entry whose key matches the predicate; returns how many went. */
  deleteWhere(predicate: (key: K, value: V) => boolean): number {
    let removed = 0;
    for (const [key, node] of this.map) {
      if (predicate(key, node.value)) {
        this.unlink(node);
        this.map.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  clear(): void {
    this.map.clear();
    this.head.next = this.tail;
    this.tail.prev = this.head;
  }

  /** Keys from most to least recently used (expired entries excluded). */
  keys(): K[] {
    const keys: K[] = [];
    const now = this.now();
    for (let node = this.head.next; node !== this.tail; node = node.next) {
      if (node.expiresAt > now) keys.push(node.key);
    }
    return keys;
  }

  stats(): LruCacheStats {
    const reads = this.hits + this.misses;
    return {
      size: this.map.size,
      capacity: this.capacity,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
      hitRate: reads === 0 ? 0 : this.hits / reads,
    };
  }

  private liveNode(key: K): Node<K, V> | undefined {
    const node = this.map.get(key);
    if (!node) return undefined;
    if (node.expiresAt <= this.now()) {
      this.unlink(node);
      this.map.delete(key);
      return undefined;
    }
    return node;
  }

  private evictLeastRecent(): void {
    const oldest = this.tail.prev;
    if (oldest === this.head) return;
    this.unlink(oldest);
    this.map.delete(oldest.key);
    this.evictions += 1;
    this.onEvict?.(oldest.key, oldest.value);
  }

  private moveToFront(node: Node<K, V>): void {
    if (this.head.next === node) return;
    this.unlink(node);
    this.insertAfterHead(node);
  }

  private insertAfterHead(node: Node<K, V>): void {
    node.prev = this.head;
    node.next = this.head.next;
    this.head.next.prev = node;
    this.head.next = node;
  }

  private unlink(node: Node<K, V>): void {
    node.prev.next = node.next;
    node.next.prev = node.prev;
  }
}
