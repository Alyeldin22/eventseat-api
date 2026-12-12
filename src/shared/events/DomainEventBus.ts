/**
 * Observer pattern: a typed, in-process publish/subscribe bus for domain
 * events ("seats changed", "booking confirmed", ...).
 *
 * The map type `M` names every event and its payload, so publishers and
 * subscribers are checked against each other at compile time. Services
 * depend only on the narrow `DomainEventPublisher` of their own events and
 * never learn who is listening; observers (real-time broadcasts, tickets,
 * notifications, the waitlist) subscribe in the composition root.
 *
 * `publish` awaits every handler in subscription order, so by the time a
 * request that published an event responds, its side effects (e.g. issued
 * tickets) are in place. A failing handler is reported through `onError`
 * and never reaches the publisher or the handlers after it: the state
 * change that caused the event has already happened.
 */
export type DomainEventHandler<T> = (payload: T) => void | Promise<void>;

export type Unsubscribe = () => void;

export interface DomainEventPublisher<M extends object> {
  publish<K extends keyof M & string>(type: K, payload: M[K]): Promise<void>;
}

export interface DomainEventSubscriber<M extends object> {
  subscribe<K extends keyof M & string>(type: K, handler: DomainEventHandler<M[K]>): Unsubscribe;
}

export type DomainEventErrorHandler = (error: unknown, type: string) => void;

export class DomainEventBus<M extends object>
  implements DomainEventPublisher<M>, DomainEventSubscriber<M>
{
  private readonly handlers = new Map<keyof M, Set<DomainEventHandler<never>>>();

  constructor(private readonly onError: DomainEventErrorHandler = () => undefined) {}

  subscribe<K extends keyof M & string>(type: K, handler: DomainEventHandler<M[K]>): Unsubscribe {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    // Wrap so the same function can be subscribed twice and removed independently.
    const entry: DomainEventHandler<M[K]> = (payload) => handler(payload);
    set.add(entry);
    return () => {
      set.delete(entry);
    };
  }

  async publish<K extends keyof M & string>(type: K, payload: M[K]): Promise<void> {
    const set = this.handlers.get(type);
    if (!set || set.size === 0) return;
    // Snapshot: handlers that (un)subscribe while running do not affect this delivery.
    for (const handler of [...set] as DomainEventHandler<M[K]>[]) {
      try {
        await handler(payload);
      } catch (error) {
        this.onError(error, type);
      }
    }
  }

  listenerCount(type: keyof M & string): number {
    return this.handlers.get(type)?.size ?? 0;
  }
}

/** A publisher that drops everything; the default for services built without observers. */
export const NO_OP_PUBLISHER: DomainEventPublisher<object> = {
  publish: () => Promise.resolve(),
};

export function noOpPublisher<M extends object>(): DomainEventPublisher<M> {
  return NO_OP_PUBLISHER;
}
