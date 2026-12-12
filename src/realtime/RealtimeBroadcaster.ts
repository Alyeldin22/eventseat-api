import type { ServerToClientEvents } from './realtime.types.js';

type Message = keyof ServerToClientEvents;
type Payload<K extends Message> = Parameters<ServerToClientEvents[K]>[0];

/**
 * Where observers send real-time messages. The Socket.io gateway implements
 * it; tests and processes without a socket server use `NullBroadcaster`.
 */
export interface RealtimeBroadcaster {
  /** Everyone watching an event's seat map. */
  toEvent<K extends Message>(eventId: string, message: K, payload: Payload<K>): void;
  /** Every open connection of one signed-in user. */
  toUser<K extends Message>(userId: string, message: K, payload: Payload<K>): void;
}

export class NullBroadcaster implements RealtimeBroadcaster {
  toEvent(): void {}
  toUser(): void {}
}
