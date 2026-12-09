import { z } from 'zod';
import { loadEnv } from '../config/env.js';
import { loadDotEnv } from '../config/loadDotEnv.js';
import { MongoConnection } from '../infrastructure/database/MongoConnection.js';
import { passwordSchema } from '../modules/auth/auth.schemas.js';
import { ScryptPasswordHasher } from '../modules/auth/security/PasswordHasher.js';
import { ensureAdmin } from '../modules/users/ensureAdmin.js';
import { MongoUserRepository } from '../modules/users/persistence/MongoUserRepository.js';
import { createLogger } from '../shared/logger/logger.js';

const seedSchema = z.object({
  ADMIN_EMAIL: z.email(),
  ADMIN_PASSWORD: passwordSchema,
  ADMIN_NAME: z.string().trim().min(2).default('EventSeat Admin'),
});

/** Usage: ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run seed:admin */
async function main(): Promise<void> {
  loadDotEnv();
  const env = loadEnv();
  const seed = seedSchema.parse(process.env);
  const logger = createLogger({ level: env.LOG_LEVEL, pretty: env.NODE_ENV === 'development' });

  const database = MongoConnection.getInstance({ uri: env.MONGODB_URI, logger, autoIndex: true });
  await database.connect();
  try {
    const result = await ensureAdmin(new MongoUserRepository(), new ScryptPasswordHasher(), {
      email: seed.ADMIN_EMAIL,
      name: seed.ADMIN_NAME,
      password: seed.ADMIN_PASSWORD,
    });
    logger.info({ email: seed.ADMIN_EMAIL, result }, 'Admin account ready');
  } finally {
    await database.disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
