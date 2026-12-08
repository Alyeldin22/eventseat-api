import { z } from 'zod';

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

const booleanFlag = z
  .enum(['true', 'false', '1', '0'])
  .transform((value) => value === 'true' || value === '1');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
  MONGODB_URI: z
    .string({ error: 'MONGODB_URI is required' })
    .regex(/^mongodb(\+srv)?:\/\//, 'MONGODB_URI must start with mongodb:// or mongodb+srv://'),
  LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:4200')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0),
    ),
  JWT_ACCESS_SECRET: z
    .string({ error: 'JWT_ACCESS_SECRET is required' })
    .min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_ISSUER: z.string().min(1).default('eventseat-api'),
  JWT_AUDIENCE: z.string().min(1).default('eventseat-web'),
  /** Access-token lifetime in seconds (short: they cannot be revoked). */
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3_600).default(900),
  /** Refresh-token lifetime in days. */
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  /** `none` is needed when the web app and the API live on different sites. */
  COOKIE_SAME_SITE: z.enum(['strict', 'lax', 'none']).default('strict'),
  /** Defaults to true in production; override for local HTTPS setups. */
  COOKIE_SECURE: booleanFlag.optional(),
});

export type Env = Readonly<
  Omit<z.output<typeof envSchema>, 'COOKIE_SECURE'> & { COOKIE_SECURE: boolean }
>;

export class EnvValidationError extends Error {
  constructor(readonly issues: readonly string[]) {
    super(`Invalid environment configuration:\n${issues.join('\n')}`);
    this.name = 'EnvValidationError';
  }
}

/**
 * Parses and validates environment variables once at startup.
 * Fails fast with a readable list of every problem instead of crashing later.
 */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new EnvValidationError(
      result.error.issues.map(
        (issue) => `  - ${issue.path.map(String).join('.') || '(root)'}: ${issue.message}`,
      ),
    );
  }
  const data = result.data;
  const cookieSecure = data.COOKIE_SECURE ?? data.NODE_ENV === 'production';
  if (data.COOKIE_SAME_SITE === 'none' && !cookieSecure) {
    throw new EnvValidationError([
      '  - COOKIE_SECURE: must be true when COOKIE_SAME_SITE is none (browsers reject the cookie)',
    ]);
  }
  return Object.freeze({ ...data, COOKIE_SECURE: cookieSecure });
}
