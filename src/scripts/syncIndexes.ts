import { loadEnv } from '../config/env.js';
import { loadDotEnv } from '../config/loadDotEnv.js';
import { MongoConnection } from '../infrastructure/database/MongoConnection.js';
import { RefreshTokenModel } from '../modules/auth/persistence/refreshToken.model.js';
import { BookingModel } from '../modules/bookings/persistence/booking.model.js';
import { SeatLockModel } from '../modules/bookings/persistence/seatLock.model.js';
import { EventModel } from '../modules/events/persistence/event.model.js';
import { NotificationModel } from '../modules/notifications/persistence/notification.model.js';
import { TicketModel } from '../modules/tickets/persistence/ticket.model.js';
import { UserModel } from '../modules/users/persistence/user.model.js';
import { VenueModel } from '../modules/venues/persistence/venue.model.js';
import { WaitlistEntryModel } from '../modules/waitlist/persistence/waitlistEntry.model.js';
import { createLogger } from '../shared/logger/logger.js';

/**
 * Production runs with `autoIndex` off, so indexes are created here, once per
 * release. Several are load-bearing, not just for speed: the unique
 * `{ eventId, seatId }` seat-lock index is what makes double-selling
 * impossible, the unique email index prevents duplicate accounts, and the
 * unique ticket indexes keep issuing idempotent and short codes unambiguous.
 *
 * Usage: npm run db:indexes
 */
const MODELS = [
  UserModel,
  RefreshTokenModel,
  VenueModel,
  EventModel,
  BookingModel,
  SeatLockModel,
  WaitlistEntryModel,
  TicketModel,
  NotificationModel,
] as const;

async function main(): Promise<void> {
  loadDotEnv();
  const env = loadEnv();
  const logger = createLogger({ level: env.LOG_LEVEL, pretty: env.NODE_ENV === 'development' });

  const database = MongoConnection.getInstance({ uri: env.MONGODB_URI, logger, autoIndex: false });
  await database.connect();
  try {
    for (const model of MODELS) {
      await model.createIndexes();
      const indexes = await model.collection.indexes();
      logger.info(
        { collection: model.collection.collectionName, indexes: indexes.map((i) => i.name) },
        'Indexes ready',
      );
    }
  } finally {
    await database.disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
