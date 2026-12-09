import { describe, expect, it, vi } from 'vitest';
import { LruCache } from '../../../src/algorithms/lruCache.js';

function manualClock(start = 0) {
  let current = start;
  return {
    now: () => current,
    advance: (ms: number) => {
      current += ms;
    },
  };
}

describe('LruCache', () => {
  it('rejects a non-positive or fractional capacity and a non-positive ttl', () => {
    expect(() => new LruCache({ capacity: 0 })).toThrow(RangeError);
    expect(() => new LruCache({ capacity: 1.5 })).toThrow(RangeError);
    expect(() => new LruCache({ capacity: 2, ttlMs: 0 })).toThrow(RangeError);
  });

  it('stores and returns values', () => {
    const cache = new LruCache<string, number>({ capacity: 2 });
    cache.set('a', 1).set('b', 2);

    expect(cache.get('a')).toBe(1);
    expect(cache.get('b')).toBe(2);
    expect(cache.get('missing')).toBeUndefined();
    expect(cache.size).toBe(2);
  });

  it('evicts the least recently used entry when full', () => {
    const onEvict = vi.fn();
    const cache = new LruCache<string, number>({ capacity: 2, onEvict });
    cache.set('a', 1).set('b', 2);
    cache.get('a'); // a is now most recent, b is the eviction candidate
    cache.set('c', 3);

    expect(cache.has('b')).toBe(false);
    expect(cache.keys()).toEqual(['c', 'a']);
    expect(onEvict).toHaveBeenCalledWith('b', 2);
  });

  it('updating an existing key refreshes recency without growing', () => {
    const cache = new LruCache<string, number>({ capacity: 2 });
    cache.set('a', 1).set('b', 2).set('a', 10).set('c', 3);

    expect(cache.get('a')).toBe(10);
    expect(cache.has('b')).toBe(false);
    expect(cache.size).toBe(2);
  });

  it('peek does not change recency or statistics', () => {
    const cache = new LruCache<string, number>({ capacity: 2 });
    cache.set('a', 1).set('b', 2);

    expect(cache.peek('a')).toBe(1);
    cache.set('c', 3);

    expect(cache.has('a')).toBe(false);
    expect(cache.stats()).toMatchObject({ hits: 0, misses: 0 });
  });

  it('works with a capacity of one', () => {
    const cache = new LruCache<string, number>({ capacity: 1 });
    cache.set('a', 1).set('b', 2);

    expect(cache.keys()).toEqual(['b']);
    expect(cache.stats().evictions).toBe(1);
  });

  it('deletes single entries, matching entries and everything', () => {
    const cache = new LruCache<string, number>({ capacity: 5 });
    cache.set('event:1', 1).set('event:2', 2).set('venue:1', 3);

    expect(cache.delete('event:1')).toBe(true);
    expect(cache.delete('event:1')).toBe(false);
    expect(cache.deleteWhere((key) => key.startsWith('event:'))).toBe(1);
    expect(cache.keys()).toEqual(['venue:1']);

    cache.clear();
    expect(cache.size).toBe(0);
    expect(cache.keys()).toEqual([]);
    cache.set('x', 9);
    expect(cache.get('x')).toBe(9);
  });

  it('expires entries after the ttl and counts them as misses', () => {
    const clock = manualClock();
    const cache = new LruCache<string, number>({ capacity: 3, ttlMs: 1_000, now: clock.now });
    cache.set('a', 1);

    clock.advance(999);
    expect(cache.get('a')).toBe(1);

    clock.advance(1);
    expect(cache.get('a')).toBeUndefined();
    expect(cache.size).toBe(0);
    expect(cache.stats()).toMatchObject({ hits: 1, misses: 1, hitRate: 0.5 });
  });

  it('re-setting a key restarts its ttl', () => {
    const clock = manualClock();
    const cache = new LruCache<string, number>({ capacity: 3, ttlMs: 100, now: clock.now });
    cache.set('a', 1);
    clock.advance(80);
    cache.set('a', 2);
    clock.advance(80);

    expect(cache.get('a')).toBe(2);
  });

  it('leaves expired entries out of keys()', () => {
    const clock = manualClock();
    const cache = new LruCache<string, number>({ capacity: 3, ttlMs: 100, now: clock.now });
    cache.set('old', 1);
    clock.advance(60);
    cache.set('new', 2);
    clock.advance(50);

    expect(cache.keys()).toEqual(['new']);
  });

  it('keeps recency order consistent across a long random workload', () => {
    const capacity = 8;
    const cache = new LruCache<number, number>({ capacity });
    const reference: number[] = []; // most recent first

    let seed = 7;
    const random = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed / 2_147_483_648;
    };

    for (let step = 0; step < 2_000; step += 1) {
      const key = Math.floor(random() * 20);
      const index = reference.indexOf(key);
      if (random() < 0.5) {
        cache.set(key, step);
        if (index !== -1) reference.splice(index, 1);
        reference.unshift(key);
        if (reference.length > capacity) reference.pop();
      } else {
        const hit = cache.get(key) !== undefined;
        expect(hit).toBe(index !== -1);
        if (index !== -1) {
          reference.splice(index, 1);
          reference.unshift(key);
        }
      }
      expect(cache.keys()).toEqual(reference);
    }
  });
});
