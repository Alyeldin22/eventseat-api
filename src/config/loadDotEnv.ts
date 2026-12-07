import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Loads a local .env file using Node's built-in loader (no dotenv dependency).
 * Real environment variables always win because Node never overrides them.
 */
export function loadDotEnv(path = resolve(process.cwd(), '.env')): void {
  if (existsSync(path)) {
    process.loadEnvFile(path);
  }
}
