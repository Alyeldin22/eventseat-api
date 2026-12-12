import { z } from 'zod';

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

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
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3_600).default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === 'true')),
  COOKIE_SAME_SITE: z.enum(['strict', 'lax', 'none']).default('strict'),
  AUTH_RATE_LIMIT_PER_15_MIN: z.coerce.number().int().min(1).default(20),
  EVENT_CACHE_SIZE: z.coerce.number().int().min(1).max(100_000).default(500),
  EVENT_CACHE_TTL_SECONDS: z.coerce.number().int().min(1).max(86_400).default(60),
  HOLD_TTL_SECONDS: z.coerce.number().int().min(30).max(3_600).default(600),
  HOLD_MAX_SEATS: z.coerce.number().int().min(1).max(50).default(10),
  HOLD_SWEEP_INTERVAL_SECONDS: z.coerce.number().int().min(1).max(3_600).default(30),
  BOOKING_CANCELLATION_CUTOFF_HOURS: z.coerce.number().int().min(0).max(720).default(24),
  WAITLIST_OFFER_TTL_MINUTES: z.coerce.number().int().min(1).max(1_440).default(30),
  TICKET_SIGNING_SECRET: z
    .string({ error: 'TICKET_SIGNING_SECRET is required' })
    .min(32, 'TICKET_SIGNING_SECRET must be at least 32 characters'),
  CHECK_IN_OPENS_HOURS_BEFORE: z.coerce.number().int().min(0).max(168).default(6),
});

const validatedEnvSchema = envSchema.refine(
  (env) => env.TICKET_SIGNING_SECRET !== env.JWT_ACCESS_SECRET,
  {
    path: ['TICKET_SIGNING_SECRET'],
    message: 'TICKET_SIGNING_SECRET must differ from JWT_ACCESS_SECRET',
  },
);

export type Env = Readonly<z.output<typeof envSchema>>;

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
  const result = validatedEnvSchema.safeParse(source);
  if (!result.success) {
    throw new EnvValidationError(
      result.error.issues.map(
        (issue) => `  - ${issue.path.map(String).join('.') || '(root)'}: ${issue.message}`,
      ),
    );
  }
  return Object.freeze(result.data);
}
