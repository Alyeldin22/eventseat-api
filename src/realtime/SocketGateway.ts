import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { isValidObjectId } from '../infrastructure/database/mongoErrors.js';
import type { AccessTokenVerifier } from '../modules/auth/security/AccessTokenService.js';
import { AppError, ErrorCode } from '../shared/errors/index.js';
import type { Logger } from '../shared/logger/logger.js';
import type { RealtimeBroadcaster } from './RealtimeBroadcaster.js';
import {
  type ClientToServerEvents,
  eventRoom,
  type ServerToClientEvents,
  type SocketData,
  userRoom,
} from './realtime.types.js';

export interface SocketGatewayOptions {
  corsOrigins: readonly string[];
  /** Socket.io endpoint, next to the REST API. */
  path?: string;
  /** Seat maps one connection may watch at once. */
  maxWatchedEvents?: number;
}

type IoServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;
type IoSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

export const SOCKET_PATH = '/api/v1/realtime';
const DEFAULT_MAX_WATCHED_EVENTS = 5;
const EVENT_ROOM_PREFIX = 'event:';

/**
 * Socket.io gateway: the delivery side of the Observer pattern.
 *
 * - Anyone may connect and watch an event's seat map (it is public data).
 * - A connection that sends an access token in `auth.token` also joins its
 *   user's private room and receives notifications. An invalid or expired
 *   token rejects the handshake with its error code, so the client refreshes
 *   and reconnects instead of silently becoming anonymous.
 *
 * The gateway is created by the composition root and attached to the HTTP
 * server at startup; until then (and in tests) broadcasting is a no-op.
 */
export class SocketGateway implements RealtimeBroadcaster {
  private io: IoServer | null = null;
  private readonly maxWatched: number;

  constructor(
    private readonly tokens: AccessTokenVerifier,
    private readonly logger: Logger,
    private readonly options: SocketGatewayOptions,
  ) {
    this.maxWatched = options.maxWatchedEvents ?? DEFAULT_MAX_WATCHED_EVENTS;
  }

  attach(server: HttpServer): void {
    if (this.io) throw new Error('SocketGateway is already attached');
    const io: IoServer = new Server(server, {
      path: this.options.path ?? SOCKET_PATH,
      cors: { origin: [...this.options.corsOrigins], credentials: true },
      serveClient: false,
    });
    io.use((socket, next) => {
      try {
        this.identify(socket);
        next();
      } catch (error) {
        const code = error instanceof AppError ? error.code : ErrorCode.INVALID_TOKEN;
        next(Object.assign(new Error(code), { data: { code } }));
      }
    });
    io.on('connection', (socket) => this.onConnection(socket));
    this.io = io;
  }

  toEvent: RealtimeBroadcaster['toEvent'] = (eventId, message, payload) => {
    this.io?.to(eventRoom(eventId)).emit(message, ...([payload] as never));
  };

  toUser: RealtimeBroadcaster['toUser'] = (userId, message, payload) => {
    this.io?.to(userRoom(userId)).emit(message, ...([payload] as never));
  };

  async close(): Promise<void> {
    const io = this.io;
    this.io = null;
    if (!io) return;
    await io.close();
  }

  private identify(socket: IoSocket): void {
    const token: unknown = socket.handshake.auth.token;
    if (token === undefined || token === null || token === '') return;
    if (typeof token !== 'string') throw new AppError(ErrorCode.INVALID_TOKEN, 'Invalid token');
    socket.data.userId = this.tokens.verify(token).sub;
  }

  private onConnection(socket: IoSocket): void {
    const { userId } = socket.data;
    if (userId) void socket.join(userRoom(userId));

    socket.on('event:watch', (eventId, ack) => {
      const reply = typeof ack === 'function' ? ack : () => undefined;
      if (typeof eventId !== 'string' || !isValidObjectId(eventId)) {
        reply({ ok: false, code: ErrorCode.VALIDATION_ERROR });
        return;
      }
      const watching = [...socket.rooms].filter((room) => room.startsWith(EVENT_ROOM_PREFIX));
      const room = eventRoom(eventId);
      if (!socket.rooms.has(room) && watching.length >= this.maxWatched) {
        reply({ ok: false, code: ErrorCode.TOO_MANY_REQUESTS });
        return;
      }
      void socket.join(room);
      reply({ ok: true, eventId });
    });

    socket.on('event:unwatch', (eventId) => {
      if (typeof eventId === 'string') void socket.leave(eventRoom(eventId));
    });

    this.logger.debug({ socketId: socket.id, signedIn: Boolean(userId) }, 'socket connected');
  }
}
