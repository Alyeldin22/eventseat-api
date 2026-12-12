import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { io as connect, type Socket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { BookingEventMap } from '../../src/modules/bookings/booking.events.js';
import { AccessTokenService } from '../../src/modules/auth/security/AccessTokenService.js';
import { SeatStatusBroadcaster } from '../../src/realtime/SeatStatusBroadcaster.js';
import { SOCKET_PATH, SocketGateway } from '../../src/realtime/SocketGateway.js';
import type { SeatsChangedMessage, WatchAck } from '../../src/realtime/realtime.types.js';
import { DomainEventBus } from '../../src/shared/events/DomainEventBus.js';
import { createLogger } from '../../src/shared/logger/logger.js';
import { TEST_JWT } from '../helpers/auth.js';

const EVENT_ID = '0000000000000000000000e1';
const OTHER_EVENT_ID = '0000000000000000000000e2';
const USER_ID = '0000000000000000000000a1';

const once = <T>(socket: Socket, name: string): Promise<T> =>
  new Promise((resolve) => socket.once(name, resolve));

const watch = (socket: Socket, eventId: unknown): Promise<WatchAck> =>
  socket.timeout(2_000).emitWithAck('event:watch', eventId) as Promise<WatchAck>;

describe('real-time seat feed (Socket.io)', () => {
  let server: Server;
  let gateway: SocketGateway;
  let bus: DomainEventBus<BookingEventMap>;
  let url: string;
  const tokens = new AccessTokenService(TEST_JWT);
  const sockets: Socket[] = [];

  const client = (auth: Record<string, unknown> = {}): Socket => {
    const socket = connect(url, {
      path: SOCKET_PATH,
      auth,
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
    });
    sockets.push(socket);
    return socket;
  };

  const connected = async (auth?: Record<string, unknown>): Promise<Socket> => {
    const socket = client(auth);
    await once(socket, 'connect');
    return socket;
  };

  beforeEach(async () => {
    server = createServer();
    gateway = new SocketGateway(tokens, createLogger({ level: 'silent', pretty: false }), {
      corsOrigins: ['http://localhost:4200'],
      maxWatchedEvents: 2,
    });
    gateway.attach(server);
    bus = new DomainEventBus<BookingEventMap>();
    new SeatStatusBroadcaster(gateway).subscribe(bus);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    for (const socket of sockets.splice(0)) socket.disconnect();
    await gateway.close();
    await new Promise((resolve) => server.close(resolve));
  });

  it('pushes seat changes to the clients watching that event only', async () => {
    const watcher = await connected();
    const bystander = await connected();
    await expect(watch(watcher, EVENT_ID)).resolves.toEqual({ ok: true, eventId: EVENT_ID });
    await watch(bystander, OTHER_EVENT_ID);

    let bystanderGotIt = false;
    bystander.on('seats:changed', () => {
      bystanderGotIt = true;
    });
    const received = once<SeatsChangedMessage>(watcher, 'seats:changed');
    await bus.publish('seats.changed', {
      eventId: EVENT_ID,
      bookingId: 'b1',
      userId: USER_ID,
      seatIds: ['A-1', 'A-2'],
      status: 'HELD',
      at: new Date('2026-12-12T18:00:00Z'),
    });

    // The buyer's id stays on the server.
    await expect(received).resolves.toEqual({
      eventId: EVENT_ID,
      seatIds: ['A-1', 'A-2'],
      status: 'HELD',
      at: '2026-12-12T18:00:00.000Z',
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(bystanderGotIt).toBe(false);
  });

  it('stops pushing after unwatch', async () => {
    const socket = await connected();
    await watch(socket, EVENT_ID);
    socket.emit('event:unwatch', EVENT_ID);
    await new Promise((resolve) => setTimeout(resolve, 50));

    let got = false;
    socket.on('seats:changed', () => {
      got = true;
    });
    gateway.toEvent(EVENT_ID, 'seats:changed', {
      eventId: EVENT_ID,
      seatIds: ['A-1'],
      status: 'FREE',
      at: new Date().toISOString(),
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(got).toBe(false);
  });

  it('rejects malformed event ids and caps the events one connection may watch', async () => {
    const socket = await connected();
    await expect(watch(socket, 'not-an-id')).resolves.toEqual({
      ok: false,
      code: 'VALIDATION_ERROR',
    });
    await expect(watch(socket, EVENT_ID)).resolves.toMatchObject({ ok: true });
    await expect(watch(socket, OTHER_EVENT_ID)).resolves.toMatchObject({ ok: true });
    // Re-watching an event already joined is fine; a third one is not.
    await expect(watch(socket, EVENT_ID)).resolves.toMatchObject({ ok: true });
    await expect(watch(socket, '0000000000000000000000e3')).resolves.toEqual({
      ok: false,
      code: 'TOO_MANY_REQUESTS',
    });
  });

  it('delivers private messages to every connection of a signed-in user', async () => {
    const { token } = tokens.sign({ sub: USER_ID, role: 'ATTENDEE' });
    const tab1 = await connected({ token });
    const tab2 = await connected({ token });
    const anonymous = await connected();
    let leaked = false;
    anonymous.on('notification:new', () => {
      leaked = true;
    });

    const both = Promise.all([once(tab1, 'notification:new'), once(tab2, 'notification:new')]);
    const notification = {
      id: 'n1',
      type: 'BOOKING_CONFIRMED' as const,
      data: { seats: 2 },
      readAt: null,
      createdAt: '2026-12-12T18:00:00.000Z',
    };
    gateway.toUser(USER_ID, 'notification:new', notification);

    await expect(both).resolves.toEqual([notification, notification]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(leaked).toBe(false);
  });

  it('rejects a handshake with an invalid token, naming the error code', async () => {
    const socket = client({ token: 'garbage' });
    const error = await once<Error & { data?: { code: string } }>(socket, 'connect_error');
    expect(error.message).toBe('INVALID_TOKEN');
    expect(error.data).toEqual({ code: 'INVALID_TOKEN' });
  });

  it('refuses to be attached twice', () => {
    expect(() => gateway.attach(server)).toThrow(/already attached/);
  });
});
