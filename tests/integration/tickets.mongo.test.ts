import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { isDuplicateKeyError } from '../../src/infrastructure/database/mongoErrors.js';
import { MongoTicketRepository } from '../../src/modules/tickets/persistence/MongoTicketRepository.js';
import { TicketModel } from '../../src/modules/tickets/persistence/ticket.model.js';
import type { NewTicket } from '../../src/modules/tickets/ticket.types.js';

const uri = process.env.MONGODB_URI;
const oid = () => new mongoose.Types.ObjectId().toHexString();

/** Idempotent issuing, unique codes and single-admission check-in on a real MongoDB. */
describe.runIf(uri)('ticket repository (real MongoDB)', () => {
  const repo = new MongoTicketRepository();
  const issuedAt = new Date('2026-12-12T10:00:00.000Z');
  let eventId: string;
  let userId: string;

  const ticket = (overrides: Partial<NewTicket> & { seatId?: string } = {}): NewTicket => {
    const { seatId = 'A-1', ...rest } = overrides;
    return {
      bookingId: oid(),
      userId,
      event: {
        id: eventId,
        title: 'Cairo Jazz Night',
        startsAt: new Date('2026-12-20T19:00:00.000Z'),
        endsAt: new Date('2026-12-20T22:00:00.000Z'),
        venueName: 'Cairo Opera House',
        city: 'Cairo',
      },
      seat: {
        seatId,
        sectionCode: 'ORC',
        sectionName: 'Orchestra',
        sectionKind: 'ORCHESTRA',
        sectionIndex: 1,
        row: 'A',
        number: 1,
        category: 'STANDARD',
      },
      shortCode: Math.random().toString(36).slice(2, 12).toUpperCase().padEnd(10, '0'),
      issuedAt,
      ...rest,
    };
  };

  beforeAll(async () => {
    await mongoose.connect(uri ?? '', { dbName: 'eventseat-tickets-test', autoIndex: true });
    await TicketModel.init();
  });

  beforeEach(async () => {
    eventId = oid();
    userId = oid();
    await TicketModel.deleteMany({});
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it('creates VALID tickets and reads them back by id, booking and short code', async () => {
    const bookingId = oid();
    const created = await repo.createMany([
      ticket({ bookingId, seatId: 'A-2', shortCode: 'BBBBB22222' }),
      ticket({ bookingId, seatId: 'A-1', shortCode: 'AAAAA11111' }),
    ]);
    expect(created).toHaveLength(2);
    expect(created[0]).toMatchObject({ bookingId, userId, status: 'VALID', checkedInAt: null });

    expect((await repo.findById(created[0]!.id))?.seat.seatId).toBe('A-2');
    expect((await repo.findByBooking(bookingId)).map((t) => t.seat.seatId)).toEqual(['A-1', 'A-2']);
    expect((await repo.findByShortCode(eventId, 'AAAAA11111'))?.seat.seatId).toBe('A-1');
    expect(await repo.findByShortCode(oid(), 'AAAAA11111')).toBeNull();
    expect(await repo.findById('nope')).toBeNull();
  });

  it('refuses a second ticket for the same seat of a booking', async () => {
    const bookingId = oid();
    await repo.createMany([ticket({ bookingId })]);
    const error: unknown = await repo.createMany([ticket({ bookingId })]).catch((e: unknown) => e);
    expect(isDuplicateKeyError(error)).toBe(true);
    expect(await TicketModel.countDocuments()).toBe(1);
  });

  it('keeps short codes unique within an event only', async () => {
    await repo.createMany([ticket({ shortCode: 'SAMECODE00' })]);
    const clash: unknown = await repo
      .createMany([ticket({ shortCode: 'SAMECODE00' })])
      .catch((e: unknown) => e);
    expect(isDuplicateKeyError(clash)).toBe(true);

    eventId = oid();
    await expect(repo.createMany([ticket({ shortCode: 'SAMECODE00' })])).resolves.toHaveLength(1);
  });

  it('admits a ticket once even when scans race', async () => {
    const [created] = await repo.createMany([ticket()]);
    const doorman = oid();
    const scans = await Promise.all(
      Array.from({ length: 6 }, () => repo.checkIn(created!.id, doorman, issuedAt)),
    );
    const admitted = scans.filter((s) => s !== null);
    expect(admitted).toHaveLength(1);
    expect(admitted[0]).toMatchObject({
      status: 'CHECKED_IN',
      checkedInBy: doorman,
      checkedInAt: issuedAt,
    });
  });

  it('voids only VALID tickets of a booking and counts by status', async () => {
    const bookingId = oid();
    const [a] = await repo.createMany([
      ticket({ bookingId, seatId: 'A-1' }),
      ticket({ bookingId, seatId: 'A-2' }),
    ]);
    await repo.createMany([ticket({ seatId: 'B-1' })]);
    await repo.checkIn(a!.id, oid(), issuedAt);

    expect(await repo.voidByBooking(bookingId, issuedAt)).toBe(1);
    expect(await repo.checkIn((await repo.findByBooking(bookingId))[1]!.id, oid(), issuedAt)).toBe(
      null,
    );
    expect(await repo.countByStatus(eventId)).toEqual({ VALID: 1, CHECKED_IN: 1, VOID: 1 });
    expect(await repo.countByStatus(oid())).toEqual({ VALID: 0, CHECKED_IN: 0, VOID: 0 });
  });

  it('lists a holder’s tickets soonest first, with filters and pages', async () => {
    const later = {
      ...ticket().event,
      id: oid(),
      startsAt: new Date('2027-01-05T19:00:00.000Z'),
    };
    await repo.createMany([ticket({ event: later, seatId: 'Z-9' })]);
    await repo.createMany([ticket({ seatId: 'A-1' }), ticket({ seatId: 'A-2' })]);
    await repo.createMany([{ ...ticket(), userId: oid() }]);

    const page = await repo.listByUser(userId, { page: 1, limit: 2 });
    expect(page.total).toBe(3);
    expect(page.items.map((t) => t.event.id)).toEqual([eventId, eventId]);

    const forLater = await repo.listByUser(userId, { page: 1, limit: 10 }, { eventId: later.id });
    expect(forLater.items.map((t) => t.seat.seatId)).toEqual(['Z-9']);
    const voided = await repo.listByUser(userId, { page: 1, limit: 10 }, { statuses: ['VOID'] });
    expect(voided.total).toBe(0);
  });
});
