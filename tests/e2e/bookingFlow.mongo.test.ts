import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import mongoose from 'mongoose';
import { io as connect, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadEnv } from '../../src/config/env.js';
import { type Container, createContainer } from '../../src/container.js';
import { MongoConnection } from '../../src/infrastructure/database/MongoConnection.js';
import { REFRESH_COOKIE } from '../../src/modules/auth/auth.controller.js';
import { SOCKET_PATH } from '../../src/realtime/SocketGateway.js';
import type { SeatsChangedMessage } from '../../src/realtime/realtime.types.js';
import { fastHasher } from '../helpers/auth.js';
import { MutableClock } from '../helpers/fakes.js';

const uri = process.env.MONGODB_URI;
const API = '/api/v1';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const HOLD_TTL_SECONDS = 300;

/** Same server as `MONGODB_URI`, but a database of its own so parallel suites never collide. */
function isolatedDatabaseUri(base: string): string {
  const url = new URL(base);
  url.pathname = '/eventseat-e2e';
  return url.toString();
}

interface Session {
  token: string;
  userId: string;
  refreshCookie: string;
}

const auth = (session: Session) => ({ Authorization: `Bearer ${session.token}` });

function refreshCookieOf(res: request.Response): string {
  const header = res.headers['set-cookie'] as unknown as string[] | undefined;
  const cookie = header?.find((value) => value.startsWith(`${REFRESH_COOKIE}=`));
  if (!cookie) throw new Error('No refresh cookie in the response');
  return cookie.split(';')[0]!;
}

/**
 * The whole booking journey through the production wiring: the real container
 * (every Mongo repository, the domain event bus and its observers, the
 * Socket.io gateway) on a real HTTP server and a real MongoDB. Only the clock
 * is controllable, so hold expiry and the check-in window can be reached
 * without waiting.
 */
describe.runIf(uri)('booking flow end to end (real MongoDB, real container)', () => {
  const startedAt = new Date(Math.ceil(Date.now() / HOUR) * HOUR);
  const clock = new MutableClock(startedAt);
  const startsAt = new Date(startedAt.getTime() + 10 * DAY);
  const endsAt = new Date(startsAt.getTime() + 3 * HOUR);

  let container: Container;
  let server: Server;
  let baseUrl: string;
  let socket: Socket | undefined;

  let organizer: Session;
  let alice: Session;
  let bob: Session;
  let eventId: string;

  const http = () => request(server);

  async function register(name: string, role: 'ATTENDEE' | 'ORGANIZER'): Promise<Session> {
    const res = await http()
      .post(`${API}/auth/register`)
      .send({ name, email: `${name.toLowerCase()}@e2e.test`, password: 'Passw0rd!', role })
      .expect(201);
    return {
      token: res.body.data.accessToken as string,
      userId: res.body.data.user.id as string,
      refreshCookie: refreshCookieOf(res),
    };
  }

  const hold = (session: Session, seatIds: string[]) =>
    http().post(`${API}/bookings`).set(auth(session)).send({ eventId, seatIds });

  const seatMap = async (session?: Session) => {
    const req = http().get(`${API}/events/${eventId}/seats`);
    if (session) req.set(auth(session));
    return (await req.expect(200)).body.data as { held: string[]; sold: string[]; mine: string[] };
  };

  beforeAll(async () => {
    const env = loadEnv({
      NODE_ENV: 'test',
      MONGODB_URI: isolatedDatabaseUri(uri ?? ''),
      LOG_LEVEL: 'silent',
      JWT_ACCESS_SECRET: 'e2e-access-secret-that-is-at-least-32-characters',
      TICKET_SIGNING_SECRET: 'e2e-ticket-secret-that-is-at-least-32-characters',
      HOLD_TTL_SECONDS: String(HOLD_TTL_SECONDS),
      AUTH_RATE_LIMIT_PER_15_MIN: '100',
    });
    container = createContainer(env, { clock, passwordHasher: fastHasher() });
    await container.database.connect();
    await mongoose.connection.dropDatabase();
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));

    server = createServer(createApp(container));
    container.realtime.attach(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    socket?.disconnect();
    await container?.realtime.close();
    await new Promise((resolve) => server?.close(resolve));
    await mongoose.connection.dropDatabase();
    await MongoConnection.resetInstance();
  });

  it('reports ready once MongoDB answers', async () => {
    const res = await http().get(`${API}/health/ready`).expect(200);
    expect(res.body.data.status).toBe('ready');
  });

  it('signs up an organizer and two buyers, and rotates refresh tokens with reuse detection', async () => {
    organizer = await register('Organizer', 'ORGANIZER');
    alice = await register('Alice', 'ATTENDEE');
    bob = await register('Bob', 'ATTENDEE');

    await http()
      .post(`${API}/auth/register`)
      .send({ name: 'Alice', email: 'ALICE@e2e.test', password: 'Passw0rd!' })
      .expect(409);

    const rotated = await http()
      .post(`${API}/auth/refresh`)
      .set('Cookie', alice.refreshCookie)
      .expect(200);
    const stolen = alice.refreshCookie;
    alice = {
      ...alice,
      token: rotated.body.data.accessToken as string,
      refreshCookie: refreshCookieOf(rotated),
    };

    const replay = await http().post(`${API}/auth/refresh`).set('Cookie', stolen).expect(401);
    expect(replay.body.error.code).toBe('REFRESH_TOKEN_REUSED');
    // Reuse revokes the whole family, including the token Alice just received.
    await http().post(`${API}/auth/refresh`).set('Cookie', alice.refreshCookie).expect(401);

    const login = await http()
      .post(`${API}/auth/login`)
      .send({ email: 'alice@e2e.test', password: 'Passw0rd!' })
      .expect(200);
    alice = { ...alice, token: login.body.data.accessToken, refreshCookie: refreshCookieOf(login) };
  });

  it('lets the organizer build a venue and publish an event that buyers can find', async () => {
    const venue = await http()
      .post(`${API}/venues`)
      .set(auth(organizer))
      .send({
        name: 'E2E Hall',
        city: 'Alexandria',
        address: 'Corniche',
        layout: { type: 'FLAT', rows: 1, seatsPerRow: 6, aisleEvery: 0 },
      })
      .expect(201);
    expect(venue.body.data.capacity).toBe(6);

    await http()
      .post(`${API}/venues`)
      .set(auth(alice))
      .send({
        name: 'Nope',
        city: 'Cairo',
        address: 'x',
        layout: { type: 'FLAT', rows: 1, seatsPerRow: 1 },
      })
      .expect(403);

    const event = await http()
      .post(`${API}/events`)
      .set(auth(organizer))
      .send({
        title: 'End-to-End Jazz',
        category: 'CONCERT',
        venueId: venue.body.data.id,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        pricing: { currency: 'EGP', tiers: { STANDARD: 20_000 } },
        publish: true,
      })
      .expect(201);
    eventId = event.body.data.id as string;

    const found = await http().get(`${API}/events?q=end-to-end`).expect(200);
    expect((found.body.data as { id: string }[]).map((e) => e.id)).toEqual([eventId]);
    const details = await http().get(`${API}/events/${eventId}`).expect(200);
    expect(details.body.data.event.status).toBe('PUBLISHED');
    expect(details.body.data.venue.capacity).toBe(6);
  });

  it('streams seat changes to watchers over Socket.io', async () => {
    socket = connect(baseUrl, {
      path: SOCKET_PATH,
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
    });
    const ack = (await socket.timeout(5_000).emitWithAck('event:watch', eventId)) as {
      ok: boolean;
    };
    expect(ack.ok).toBe(true);
  });

  it('sells a contested pair of seats to exactly one of two racing buyers', async () => {
    const messages: SeatsChangedMessage[] = [];
    socket!.on('seats:changed', (message: SeatsChangedMessage) => messages.push(message));

    const [a, b] = await Promise.all([
      hold(alice, ['FLR-A-3', 'FLR-A-4']),
      hold(bob, ['FLR-A-4', 'FLR-A-5']),
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([201, 409]);
    const loser = a.status === 409 ? a : b;
    expect(loser.body.error.code).toBe('SEATS_UNAVAILABLE');

    // Whoever lost, the winner's seats are the only ones held.
    const [winner, winnerRes] = a.status === 201 ? [alice, a] : [bob, b];
    const bookingId = winnerRes.body.data.id as string;
    const heldSeats = (winnerRes.body.data.seats as { seatId: string }[]).map((s) => s.seatId);
    expect(heldSeats).toContain('FLR-A-4');
    expect((await seatMap(winner)).mine.sort()).toEqual(heldSeats.sort());
    expect((await seatMap()).mine).toEqual([]);

    const confirmed = await http()
      .post(`${API}/bookings/${bookingId}/confirm`)
      .set(auth(winner))
      .expect(200);
    expect(confirmed.body.data.status).toBe('CONFIRMED');
    expect((await seatMap()).sold.sort()).toEqual(heldSeats.sort());

    await vi.waitFor(() => {
      expect(messages.map((m) => m.status)).toEqual(['HELD', 'SOLD']);
    });
    expect(messages[1]).toMatchObject({ eventId, seatIds: expect.arrayContaining(heldSeats) });
    expect(JSON.stringify(messages)).not.toContain(winner.userId);

    const tickets = await http()
      .get(`${API}/bookings/${bookingId}/tickets`)
      .set(auth(winner))
      .expect(200);
    expect(tickets.body.data).toHaveLength(heldSeats.length);

    // The order of the race decides who is the winner; keep both for later steps.
    if (winner === bob) [alice, bob] = [bob, alice];
  });

  it('issues signed QR tickets and notifies the buyer', async () => {
    const mine = await http().get(`${API}/tickets/mine`).set(auth(alice)).expect(200);
    expect((mine.body.data as { status: string }[]).every((t) => t.status === 'VALID')).toBe(true);

    const ticket = await http()
      .get(`${API}/tickets/${mine.body.data[0].id}`)
      .set(auth(alice))
      .expect(200);
    expect(ticket.body.data.qrPayload).toMatch(/^ES1\./);
    expect(ticket.body.data.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    await http().get(`${API}/tickets/${mine.body.data[0].id}`).set(auth(bob)).expect(404);

    const feed = await http().get(`${API}/notifications`).set(auth(alice)).expect(200);
    expect(feed.body.data[0]).toMatchObject({ type: 'BOOKING_CONFIRMED', readAt: null });
    expect(feed.body.meta.unread).toBe(1);
  });

  it('releases seats when a confirmed booking is cancelled and voids its tickets', async () => {
    const held = await hold(bob, ['FLR-A-1']).expect(201);
    const bookingId = held.body.data.id as string;
    await http().post(`${API}/bookings/${bookingId}/confirm`).set(auth(bob)).expect(200);

    const cancelled = await http()
      .post(`${API}/bookings/${bookingId}/cancel`)
      .set(auth(bob))
      .expect(200);
    expect(cancelled.body.data.status).toBe('CANCELLED');

    const tickets = await http()
      .get(`${API}/bookings/${bookingId}/tickets`)
      .set(auth(bob))
      .expect(200);
    expect((tickets.body.data as { status: string }[]).map((t) => t.status)).toEqual(['VOID']);
    expect((await seatMap()).sold).not.toContain('FLR-A-1');
  });

  it('expires an abandoned hold in the background sweep and frees its seat', async () => {
    const held = await hold(bob, ['FLR-A-6']).expect(201);
    const bookingId = held.body.data.id as string;
    expect((await seatMap()).held).toContain('FLR-A-6');

    clock.advance(HOLD_TTL_SECONDS * 1_000 + MINUTE);
    expect(await container.jobs.holdExpiry.tick()).toBeGreaterThanOrEqual(1);

    const booking = await http().get(`${API}/bookings/${bookingId}`).set(auth(bob)).expect(200);
    expect(booking.body.data.status).toBe('EXPIRED');
    expect((await seatMap()).held).not.toContain('FLR-A-6');

    const late = await http()
      .post(`${API}/bookings/${bookingId}/confirm`)
      .set(auth(bob))
      .expect(409);
    expect(late.body.error.code).toBe('BOOKING_EXPIRED');

    // The freed seat can be bought again straight away.
    await hold(alice, ['FLR-A-6']).expect(201);
  });

  it('admits each ticket once at the door when two scanners race', async () => {
    const [first] = (await http().get(`${API}/tickets/mine`).set(auth(alice)).expect(200)).body
      .data as { id: string }[];
    const { qrPayload } = (
      await http().get(`${API}/tickets/${first!.id}`).set(auth(alice)).expect(200)
    ).body.data as { qrPayload: string };

    const scan = () =>
      http()
        .post(`${API}/events/${eventId}/check-in`)
        .set(auth(organizer))
        .send({ code: qrPayload });

    expect((await scan()).body.error.code).toBe('CHECK_IN_CLOSED');
    clock.advance(startsAt.getTime() - clock.now().getTime() - HOUR);

    const results = await Promise.all([scan(), scan()]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.status === 409)!.body.error.code).toBe(
      'TICKET_ALREADY_CHECKED_IN',
    );

    const door = await http()
      .get(`${API}/events/${eventId}/check-in`)
      .set(auth(organizer))
      .expect(200);
    expect(door.body.data).toMatchObject({ checkedIn: 1 });

    await http()
      .post(`${API}/events/${eventId}/check-in`)
      .set(auth(alice))
      .send({ code: qrPayload })
      .expect(403);
  });
});
