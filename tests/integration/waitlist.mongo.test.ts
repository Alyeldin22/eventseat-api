import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MongoWaitlistRepository } from '../../src/modules/waitlist/persistence/MongoWaitlistRepository.js';
import { WaitlistEntryModel } from '../../src/modules/waitlist/persistence/waitlistEntry.model.js';

const uri = process.env.MONGODB_URI;
const MINUTE = 60_000;
const oid = () => new mongoose.Types.ObjectId().toHexString();

/** The one-active-entry rule and status-guarded updates, proven on a real MongoDB. */
describe.runIf(uri)('waitlist repository (real MongoDB)', () => {
  const repo = new MongoWaitlistRepository();
  const now = new Date('2026-12-11T10:00:00.000Z');
  let eventId: string;

  const join = (userId: string, quantity = 1) =>
    repo.create({ eventId, userId, quantity, accessible: false, joinedAt: now });

  beforeAll(async () => {
    await mongoose.connect(uri ?? '', { dbName: 'eventseat-waitlist-test', autoIndex: true });
    await WaitlistEntryModel.init();
  });

  beforeEach(async () => {
    eventId = oid();
    await WaitlistEntryModel.deleteMany({});
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it('creates WAITING entries and finds the active one', async () => {
    const userId = oid();
    const created = await join(userId, 3);
    expect(created).toMatchObject({ eventId, userId, quantity: 3, status: 'WAITING' });
    expect((await repo.findActive(eventId, userId))?.id).toBe(created!.id);
    expect(await repo.findActive(eventId, oid())).toBeNull();
    expect(await repo.findActive('not-an-id', userId)).toBeNull();
  });

  it('allows one active entry per user even when joins race', async () => {
    const userId = oid();
    const results = await Promise.all(Array.from({ length: 8 }, () => join(userId)));
    expect(results.filter((r) => r !== null)).toHaveLength(1);
    // The same user may wait for another event.
    const other = await repo.create({
      eventId: oid(),
      userId,
      quantity: 1,
      accessible: false,
      joinedAt: now,
    });
    expect(other).not.toBeNull();
  });

  it('frees the slot once the entry is no longer active', async () => {
    const userId = oid();
    const first = await join(userId);
    await repo.transition(first!.id, 'WAITING', { status: 'LEFT', leftAt: now });
    expect(await repo.findActive(eventId, userId)).toBeNull();
    expect(await join(userId)).not.toBeNull();
  });

  it('applies a transition only from the expected status', async () => {
    const entry = await join(oid());
    const offered = await repo.transition(entry!.id, 'WAITING', {
      status: 'OFFERED',
      offeredAt: now,
      offerExpiresAt: new Date(now.getTime() + 30 * MINUTE),
    });
    expect(offered?.status).toBe('OFFERED');
    expect(await repo.transition(entry!.id, 'WAITING', { status: 'LEFT' })).toBeNull();
    expect(await repo.transition('bad-id', 'WAITING', { status: 'LEFT' })).toBeNull();
  });

  it('lists by status and expires only offers that ran out', async () => {
    const [a, b, c] = await Promise.all([join(oid()), join(oid()), join(oid())]);
    await repo.transition(a!.id, 'WAITING', {
      status: 'OFFERED',
      offeredAt: now,
      offerExpiresAt: new Date(now.getTime() + 5 * MINUTE),
    });
    await repo.transition(b!.id, 'WAITING', {
      status: 'OFFERED',
      offeredAt: now,
      offerExpiresAt: new Date(now.getTime() + 60 * MINUTE),
    });

    expect(await repo.expireOffers(eventId, new Date(now.getTime() + 10 * MINUTE))).toBe(1);
    const statuses = Object.fromEntries(
      (await repo.listByStatus(eventId, ['WAITING', 'OFFERED', 'EXPIRED'])).map((e) => [
        e.id,
        e.status,
      ]),
    );
    expect(statuses).toEqual({ [a!.id]: 'EXPIRED', [b!.id]: 'OFFERED', [c!.id]: 'WAITING' });
    expect(await repo.listByStatus('bad-id', ['WAITING'])).toEqual([]);
  });
});
