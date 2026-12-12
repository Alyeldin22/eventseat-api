import { describe, expect, it, vi } from 'vitest';
import { DomainEventBus, noOpPublisher } from '../../../src/shared/events/DomainEventBus.js';

interface TestEvents {
  'order.placed': { id: string };
  'order.shipped': { id: string; carrier: string };
}

describe('DomainEventBus', () => {
  it('delivers a payload to every subscriber of that event, in subscription order', async () => {
    const bus = new DomainEventBus<TestEvents>();
    const seen: string[] = [];
    bus.subscribe('order.placed', ({ id }) => {
      seen.push(`a:${id}`);
    });
    bus.subscribe('order.placed', async ({ id }) => {
      await Promise.resolve();
      seen.push(`b:${id}`);
    });
    bus.subscribe('order.shipped', () => {
      seen.push('shipped');
    });

    await bus.publish('order.placed', { id: '1' });

    expect(seen).toEqual(['a:1', 'b:1']);
  });

  it('awaits async handlers before publish resolves', async () => {
    const bus = new DomainEventBus<TestEvents>();
    let done = false;
    bus.subscribe('order.placed', async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      done = true;
    });
    await bus.publish('order.placed', { id: '1' });
    expect(done).toBe(true);
  });

  it('contains a failing handler, reports it, and still runs the rest', async () => {
    const onError = vi.fn();
    const bus = new DomainEventBus<TestEvents>(onError);
    const after = vi.fn();
    bus.subscribe('order.placed', () => {
      throw new Error('sync boom');
    });
    bus.subscribe('order.placed', () => Promise.reject(new Error('async boom')));
    bus.subscribe('order.placed', after);

    await expect(bus.publish('order.placed', { id: '1' })).resolves.toBeUndefined();

    expect(after).toHaveBeenCalledWith({ id: '1' });
    expect(onError).toHaveBeenCalledTimes(2);
    expect(onError.mock.calls.map(([, type]) => type as string)).toEqual([
      'order.placed',
      'order.placed',
    ]);
  });

  it('unsubscribes one registration at a time, even for the same function', async () => {
    const bus = new DomainEventBus<TestEvents>();
    const handler = vi.fn();
    const first = bus.subscribe('order.placed', handler);
    bus.subscribe('order.placed', handler);
    expect(bus.listenerCount('order.placed')).toBe(2);

    first();
    first();
    await bus.publish('order.placed', { id: '1' });

    expect(handler).toHaveBeenCalledTimes(1);
    expect(bus.listenerCount('order.placed')).toBe(1);
  });

  it('delivers to the handlers registered when publishing started', async () => {
    const bus = new DomainEventBus<TestEvents>();
    const late = vi.fn();
    bus.subscribe('order.placed', () => {
      bus.subscribe('order.placed', late);
    });
    await bus.publish('order.placed', { id: '1' });
    expect(late).not.toHaveBeenCalled();
    await bus.publish('order.placed', { id: '2' });
    expect(late).toHaveBeenCalledWith({ id: '2' });
  });

  it('is a no-op without subscribers', async () => {
    const bus = new DomainEventBus<TestEvents>();
    await expect(bus.publish('order.shipped', { id: '1', carrier: 'x' })).resolves.toBeUndefined();
    await expect(noOpPublisher<TestEvents>().publish('order.placed', { id: '1' })).resolves.toBe(
      undefined,
    );
  });
});
