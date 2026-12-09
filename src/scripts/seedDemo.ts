import { z } from 'zod';
import { LruCache } from '../algorithms/lruCache.js';
import { loadEnv } from '../config/env.js';
import { loadDotEnv } from '../config/loadDotEnv.js';
import { MongoConnection } from '../infrastructure/database/MongoConnection.js';
import { passwordSchema } from '../modules/auth/auth.schemas.js';
import { ScryptPasswordHasher } from '../modules/auth/security/PasswordHasher.js';
import { seedDemoCatalog } from '../modules/events/demoCatalog.js';
import { EventService } from '../modules/events/event.service.js';
import type { EventDetails } from '../modules/events/event.types.js';
import { MongoEventRepository } from '../modules/events/persistence/MongoEventRepository.js';
import { MongoUserRepository } from '../modules/users/persistence/MongoUserRepository.js';
import { normalizeEmail, Role } from '../modules/users/user.types.js';
import { SeatLayoutFactory } from '../modules/venues/layouts/SeatLayoutFactory.js';
import { MongoVenueRepository } from '../modules/venues/persistence/MongoVenueRepository.js';
import { VenueService } from '../modules/venues/venue.service.js';
import { createLogger } from '../shared/logger/logger.js';
import { systemClock } from '../shared/time/clock.js';

const seedSchema = z.object({
  DEMO_ORGANIZER_EMAIL: z.email().default('organizer@eventseat.dev'),
  DEMO_ORGANIZER_PASSWORD: passwordSchema,
});

/** Usage: DEMO_ORGANIZER_PASSWORD=... npm run seed:demo */
async function main(): Promise<void> {
  loadDotEnv();
  const env = loadEnv();
  const seed = seedSchema.parse(process.env);
  const logger = createLogger({ level: env.LOG_LEVEL, pretty: env.NODE_ENV === 'development' });
  const database = MongoConnection.getInstance({ uri: env.MONGODB_URI, logger, autoIndex: true });
  await database.connect();

  try {
    const users = new MongoUserRepository();
    const user =
      (await users.findByEmail(seed.DEMO_ORGANIZER_EMAIL)) ??
      (await users.create({
        email: normalizeEmail(seed.DEMO_ORGANIZER_EMAIL),
        name: 'Demo Organizer',
        role: Role.ORGANIZER,
        passwordHash: await new ScryptPasswordHasher().hash(seed.DEMO_ORGANIZER_PASSWORD),
      }));

    const venues = new MongoVenueRepository();
    const events = new MongoEventRepository();
    const result = await seedDemoCatalog(
      new VenueService(venues, new SeatLayoutFactory(), events),
      new EventService(
        events,
        venues,
        systemClock,
        new LruCache<string, EventDetails>({ capacity: 1 }),
      ),
      { userId: user.id, role: user.role },
      systemClock.now(),
    );
    logger.info({ organizer: user.email, ...result }, 'Demo catalog ready');
  } finally {
    await database.disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
