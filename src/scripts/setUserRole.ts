/**
 * Bootstrap CLI for the first admin (ADMIN can never be self-assigned):
 *   npm run user:role -- alice@example.com ADMIN
 */
import { loadEnv } from '../config/env.js';
import { loadDotEnv } from '../config/loadDotEnv.js';
import { MongoConnection } from '../infrastructure/database/MongoConnection.js';
import { MongoUserRepository } from '../modules/users/user.repository.js';
import { isRole, ROLES } from '../modules/users/user.types.js';
import { createLogger } from '../shared/logger/logger.js';

async function main(): Promise<void> {
  const [email, role] = process.argv.slice(2);
  if (!email || !isRole(role)) {
    console.error(`Usage: npm run user:role -- <email> <${ROLES.join('|')}>`);
    process.exitCode = 1;
    return;
  }

  loadDotEnv();
  const env = loadEnv();
  const logger = createLogger({ level: 'warn', pretty: false });
  const database = MongoConnection.getInstance({ uri: env.MONGODB_URI, logger, autoIndex: false });
  await database.connect();

  try {
    const users = new MongoUserRepository();
    const credentials = await users.findCredentialsByEmail(email);
    if (!credentials) {
      console.error(`No user with email ${email}`);
      process.exitCode = 1;
      return;
    }
    const updated = await users.updateRole(credentials.user.id, role);
    console.error(`${updated?.email ?? email} is now ${updated?.role ?? role}`);
  } finally {
    await database.disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
