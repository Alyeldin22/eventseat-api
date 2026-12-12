import type { SeatStatus } from '../modules/bookings/booking.events.js';
import type { PublicNotification } from '../modules/notifications/notification.types.js';

/**
 * The Socket.io contract shared with the web client. Payloads are plain JSON
 * (ISO dates) and never carry another user's id.
 */
export interface SeatsChangedMessage {
  eventId: string;
  seatIds: string[];
  status: SeatStatus;
  /** ISO time of the change, so a client can drop messages older than its last snapshot. */
  at: string;
}

export type WatchAck = { ok: true; eventId: string } | { ok: false; code: string };

export interface ServerToClientEvents {
  'seats:changed': (message: SeatsChangedMessage) => void;
  'notification:new': (notification: PublicNotification) => void;
}

export interface ClientToServerEvents {
  /** Join the live seat feed of one event. */
  'event:watch': (eventId: unknown, ack?: (result: WatchAck) => void) => void;
  'event:unwatch': (eventId: unknown) => void;
}

export interface SocketData {
  /** Set when the handshake carried a valid access token. */
  userId?: string;
}

export const eventRoom = (eventId: string): string => `event:${eventId}`;
export const userRoom = (userId: string): string => `user:${userId}`;
