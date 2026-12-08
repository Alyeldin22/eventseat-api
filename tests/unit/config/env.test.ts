import { describe, expect, it } from 'vitest';
import { EnvValidationError, loadEnv } from '../../../src/config/env.js';

const SECRET = 'a'.repeat(32);
const validEnv = { MONGODB_URI: 'mongodb://localhost:27017/eventseat', JWT_ACCESS_SECRET: SECRET };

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
      COOKIE_SECURE: false,
    });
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
    expect(loadEnv({ ...validEnv, MONGODB_URI: 'mongodb+srv://cluster.example.net/db' }).MONGODB_URI).toContain(
      'mongodb+srv',
    );
  });

  it('returns a frozen object', () => {
    expect(Object.isFrozen(loadEnv(validEnv))).toBe(true);
  });

  it('reports every invalid variable at once', () => {
    try {
      loadEnv({ ...validEnv, MONGODB_URI: 'postgres://nope', PORT: 'abc', NODE_ENV: 'staging' });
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

  it('requires MONGODB_URI', () => {
    expect(() => loadEnv({})).toThrow(EnvValidationError);
  });

  it('rejects a short JWT secret', () => {
    expect(() => loadEnv({ ...validEnv, JWT_ACCESS_SECRET: 'short' })).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('makes cookies secure by default in production', () => {
    expect(loadEnv({ ...validEnv, NODE_ENV: 'production' }).COOKIE_SECURE).toBe(true);
    expect(loadEnv({ ...validEnv, NODE_ENV: 'production', COOKIE_SECURE: 'false' }).COOKIE_SECURE).toBe(
      false,
    );
  });

  it('refuses SameSite=None cookies that are not secure', () => {
    expect(() => loadEnv({ ...validEnv, COOKIE_SAME_SITE: 'none', COOKIE_SECURE: 'false' })).toThrow(
      /COOKIE_SECURE/,
    );
  });
});
