import { AuthService } from '../../src/modules/auth/auth.service.js';
import { AccessTokenService } from '../../src/modules/auth/security/AccessTokenService.js';
import { ScryptPasswordHasher } from '../../src/modules/auth/security/PasswordHasher.js';
import { InMemoryRefreshTokenRepository, InMemoryUserRepository, MutableClock } from './fakes.js';

export const TEST_JWT = {
  secret: 'test-secret-that-is-at-least-32-characters',
  issuer: 'eventseat-api',
  audience: 'eventseat-web',
  ttlSeconds: 900,
};

export const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1_000;

/** Cheap scrypt cost so the suites stay fast. */
export const fastHasher = (): ScryptPasswordHasher =>
  new ScryptPasswordHasher({ N: 1024, r: 8, p: 1, keyLength: 32, saltLength: 16 });

export interface AuthFixture {
  service: AuthService;
  users: InMemoryUserRepository;
  refreshTokens: InMemoryRefreshTokenRepository;
  accessTokens: AccessTokenService;
  clock: MutableClock;
}

export function buildAuthFixture(): AuthFixture {
  const users = new InMemoryUserRepository();
  const refreshTokens = new InMemoryRefreshTokenRepository();
  const accessTokens = new AccessTokenService(TEST_JWT);
  const clock = new MutableClock();
  const service = new AuthService(users, refreshTokens, fastHasher(), accessTokens, clock, {
    refreshTokenTtlMs: REFRESH_TTL_MS,
  });
  return { service, users, refreshTokens, accessTokens, clock };
}
