import { describe, expect, it } from 'vitest';
import { EnvValidationError, loadEnv } from '../../../src/config/env.js';

const validEnv = { MONGODB_URI: 'mongodb://localhost:27017/eventseat' };

describe('loadEnv', () => {
  it('applies defaults for optional variables', () => {
    const env = loadEnv(validEnv);

    expect(env).toMatchObject({
      NODE_ENV: 'development',
      PORT: 4000,
      LOG_LEVEL: 'info',
      CORS_ORIGINS: ['http://localhost:4200'],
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
    expect(loadEnv({ MONGODB_URI: 'mongodb+srv://cluster.example.net/db' }).MONGODB_URI).toContain(
      'mongodb+srv',
    );
  });

  it('returns a frozen object', () => {
    expect(Object.isFrozen(loadEnv(validEnv))).toBe(true);
  });

  it('reports every invalid variable at once', () => {
    try {
      loadEnv({ MONGODB_URI: 'postgres://nope', PORT: 'abc', NODE_ENV: 'staging' });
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
});
