import { describe, expect, it } from 'vitest';
import { EnvValidationError, loadEnv } from '../../../src/config/env.js';

const SECRET = 'x'.repeat(32);
const TICKET_SECRET = 't'.repeat(32);
const validEnv = {
  MONGODB_URI: 'mongodb://localhost:27017/eventseat',
  JWT_ACCESS_SECRET: SECRET,
  TICKET_SIGNING_SECRET: TICKET_SECRET,
};

describe('loadEnv', () => {
  it('applies defaults for optional variables', () => {
    const env = loadEnv(validEnv);

    expect(env).toMatchObject({
      NODE_ENV: 'development',
      PORT: 4000,
      LOG_LEVEL: 'info',
      CORS_ORIGINS: ['http://localhost:4200'],
      ACCESS_TOKEN_TTL_SECONDS: 900,
      REFRESH_TOKEN_TTL_DAYS: 7,
      COOKIE_SAME_SITE: 'strict',
      HOLD_TTL_SECONDS: 600,
      HOLD_MAX_SEATS: 10,
      HOLD_SWEEP_INTERVAL_SECONDS: 30,
      BOOKING_CANCELLATION_CUTOFF_HOURS: 24,
    });
    expect(env.COOKIE_SECURE).toBeUndefined();
  });

  it('bounds the seat-hold settings', () => {
    expect(loadEnv({ ...validEnv, HOLD_TTL_SECONDS: '120' }).HOLD_TTL_SECONDS).toBe(120);
    expect(() => loadEnv({ ...validEnv, HOLD_TTL_SECONDS: '5' })).toThrow(/HOLD_TTL_SECONDS/);
    expect(() => loadEnv({ ...validEnv, HOLD_MAX_SEATS: '0' })).toThrow(/HOLD_MAX_SEATS/);
  });

  it('parses COOKIE_SECURE as a boolean', () => {
    expect(loadEnv({ ...validEnv, COOKIE_SECURE: 'true' }).COOKIE_SECURE).toBe(true);
    expect(loadEnv({ ...validEnv, COOKIE_SECURE: 'false' }).COOKIE_SECURE).toBe(false);
  });

  it('rejects a short JWT secret', () => {
    expect(() => loadEnv({ ...validEnv, JWT_ACCESS_SECRET: 'too-short' })).toThrow(
      /JWT_ACCESS_SECRET must be at least 32 characters/,
    );
  });

  it('coerces the port and splits CORS origins', () => {
    const env = loadEnv({
      ...validEnv,
      PORT: '8080',
      CORS_ORIGINS: 'http://a.test, http://b.test ,',
    });

    expect(env.PORT).toBe(8080);
    expect(env.CORS_ORIGINS).toEqual(['http://a.test', 'http://b.test']);
  });

  it('accepts mongodb+srv connection strings', () => {
    expect(
      loadEnv({ ...validEnv, MONGODB_URI: 'mongodb+srv://cluster.example.net/db' }).MONGODB_URI,
    ).toContain('mongodb+srv');
  });

  it('returns a frozen object', () => {
    expect(Object.isFrozen(loadEnv(validEnv))).toBe(true);
  });

  it('reports every invalid variable at once', () => {
    try {
      loadEnv({
        MONGODB_URI: 'postgres://nope',
        PORT: 'abc',
        NODE_ENV: 'staging',
        JWT_ACCESS_SECRET: SECRET,
        TICKET_SIGNING_SECRET: TICKET_SECRET,
      });
      expect.unreachable('loadEnv should throw');
    } catch (error) {
      expect(error).toBeInstanceOf(EnvValidationError);
      const { issues } = error as EnvValidationError;
      expect(issues).toHaveLength(3);
      expect(issues.join('\n')).toMatch(/MONGODB_URI/);
      expect(issues.join('\n')).toMatch(/PORT/);
      expect(issues.join('\n')).toMatch(/NODE_ENV/);
    }
  });

  it('requires a ticket signing secret of its own', () => {
    expect(() => loadEnv({ ...validEnv, TICKET_SIGNING_SECRET: undefined })).toThrow(
      /TICKET_SIGNING_SECRET is required/,
    );
    expect(() => loadEnv({ ...validEnv, TICKET_SIGNING_SECRET: 'short' })).toThrow(
      /at least 32 characters/,
    );
    expect(() => loadEnv({ ...validEnv, TICKET_SIGNING_SECRET: SECRET })).toThrow(
      /must differ from JWT_ACCESS_SECRET/,
    );
    expect(loadEnv(validEnv).CHECK_IN_OPENS_HOURS_BEFORE).toBe(6);
  });

  it('requires MONGODB_URI', () => {
    expect(() => loadEnv({})).toThrow(EnvValidationError);
  });
});
