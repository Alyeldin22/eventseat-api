import { beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '../../../../src/modules/auth/auth.service.js';
import type { AuthSession } from '../../../../src/modules/auth/auth.types.js';
import { ErrorCode } from '../../../../src/shared/errors/index.js';
import { JwtService } from '../../../../src/shared/security/jwt.js';
import { hashOpaqueToken } from '../../../../src/shared/security/opaqueToken.js';
import { MutableClock } from '../../../helpers/fakes.js';
import {
  FakePasswordHasher,
  InMemoryRefreshTokenRepository,
  InMemoryUserRepository,
} from '../../../helpers/inMemoryRepositories.js';

const CLIENT = { userAgent: 'vitest' };
const ALICE = {
  email: 'alice@example.com',
  password: 'Passw0rd!',
  name: 'Alice',
  role: 'ATTENDEE' as const,
};

async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return (error as { code?: string }).code;
  }
}

describe('AuthService', () => {
  let clock: MutableClock;
  let users: InMemoryUserRepository;
  let tokens: InMemoryRefreshTokenRepository;
  let hasher: FakePasswordHasher;
  let service: AuthService;

  beforeEach(() => {
    clock = new MutableClock();
    users = new InMemoryUserRepository();
    tokens = new InMemoryRefreshTokenRepository();
    hasher = new FakePasswordHasher();
    const jwt = new JwtService(
      { secret: 'x'.repeat(32), issuer: 'eventseat-api', audience: 'eventseat-web' },
      clock,
    );
    service = new AuthService(users, tokens, hasher, jwt, clock, {
      accessTokenTtlSeconds: 900,
      refreshTokenTtlDays: 7,
    });
  });

  describe('register', () => {
    it('creates the user with a hashed password and starts a session', async () => {
      const session = await service.register(ALICE, CLIENT);

      expect(session.user).toMatchObject({
        email: 'alice@example.com',
        name: 'Alice',
        role: 'ATTENDEE',
      });
      expect(session.user).not.toHaveProperty('passwordHash');
      expect([...users.users.values()][0]?.passwordHash).toBe('fake$Passw0rd!');
      expect(service.verifyAccessToken(session.accessToken)).toEqual({
        userId: session.user.id,
        role: 'ATTENDEE',
      });
      expect(session.accessTokenExpiresAt.toISOString()).toBe('2026-12-08T10:15:00.000Z');
      expect(session.refreshTokenExpiresAt.toISOString()).toBe('2026-12-15T10:00:00.000Z');
    });

    it('stores only the hash of the refresh token', async () => {
      const session = await service.register(ALICE, CLIENT);
      const [stored] = [...tokens.tokens.values()];

      expect(stored?.tokenHash).toBe(hashOpaqueToken(session.refreshToken));
      expect(stored?.tokenHash).not.toBe(session.refreshToken);
      expect(stored?.userAgent).toBe('vitest');
    });

    it('rejects a duplicate email with EMAIL_TAKEN', async () => {
      await service.register(ALICE, CLIENT);

      expect(await codeOf(service.register({ ...ALICE, email: 'ALICE@example.com' }, CLIENT))).toBe(
        ErrorCode.EMAIL_TAKEN,
      );
    });
  });

  describe('login', () => {
    beforeEach(async () => {
      await service.register(ALICE, CLIENT);
    });

    it('returns a new session for valid credentials', async () => {
      const session = await service.login({ email: ALICE.email, password: ALICE.password }, CLIENT);

      expect(session.user.email).toBe(ALICE.email);
      expect(tokens.tokens.size).toBe(2);
    });

    it('starts a new token family on every login', async () => {
      await service.login({ email: ALICE.email, password: ALICE.password }, CLIENT);
      const families = new Set([...tokens.tokens.values()].map((t) => t.familyId));

      expect(families.size).toBe(2);
    });

    it('rejects a wrong password with INVALID_CREDENTIALS', async () => {
      expect(await codeOf(service.login({ email: ALICE.email, password: 'nope' }, CLIENT))).toBe(
        ErrorCode.INVALID_CREDENTIALS,
      );
    });

    it('rejects an unknown email with the same error and still runs a hash check', async () => {
      hasher.verifyCalls = 0;

      expect(await codeOf(service.login({ email: 'bob@example.com', password: 'x' }, CLIENT))).toBe(
        ErrorCode.INVALID_CREDENTIALS,
      );
      expect(hasher.verifyCalls).toBe(1);
    });
  });

  describe('refresh (rotation)', () => {
    let first: AuthSession;

    beforeEach(async () => {
      first = await service.register(ALICE, CLIENT);
    });

    it('rotates: returns a new refresh token and retires the old one', async () => {
      const second = await service.refresh(first.refreshToken, CLIENT);

      expect(second.refreshToken).not.toBe(first.refreshToken);
      const old = await tokens.findByHash(hashOpaqueToken(first.refreshToken));
      expect(old?.rotatedAt).toEqual(clock.now());
      expect(tokens.activeInFamily(old?.familyId ?? '')).toHaveLength(1);
    });

    it('keeps the new token in the same family', async () => {
      const second = await service.refresh(first.refreshToken, CLIENT);
      const a = await tokens.findByHash(hashOpaqueToken(first.refreshToken));
      const b = await tokens.findByHash(hashOpaqueToken(second.refreshToken));

      expect(b?.familyId).toBe(a?.familyId);
    });

    it('detects reuse of a rotated token and revokes the whole family', async () => {
      const second = await service.refresh(first.refreshToken, CLIENT);

      expect(await codeOf(service.refresh(first.refreshToken, CLIENT))).toBe(
        ErrorCode.REFRESH_TOKEN_REUSED,
      );
      // The legitimate successor is now dead too: the attacker and the victim must both sign in again.
      expect(await codeOf(service.refresh(second.refreshToken, CLIENT))).toBe(
        ErrorCode.TOKEN_INVALID,
      );
    });

    it('does not touch other sessions of the same user when reuse is detected', async () => {
      const otherDevice = await service.login(
        { email: ALICE.email, password: ALICE.password },
        CLIENT,
      );
      await service.refresh(first.refreshToken, CLIENT);
      await codeOf(service.refresh(first.refreshToken, CLIENT));

      await expect(service.refresh(otherDevice.refreshToken, CLIENT)).resolves.toBeDefined();
    });

    it('treats losing a concurrent rotation race as reuse', async () => {
      const results = await Promise.allSettled([
        service.refresh(first.refreshToken, CLIENT),
        service.refresh(first.refreshToken, CLIENT),
      ]);

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.find((r) => r.status === 'rejected');
      expect((rejected?.reason as { code: string }).code).toBe(ErrorCode.REFRESH_TOKEN_REUSED);
    });

    it('rejects expired refresh tokens with TOKEN_EXPIRED', async () => {
      clock.advanceSeconds(7 * 86_400);

      expect(await codeOf(service.refresh(first.refreshToken, CLIENT))).toBe(
        ErrorCode.TOKEN_EXPIRED,
      );
    });

    it('rejects missing and unknown tokens with TOKEN_INVALID', async () => {
      expect(await codeOf(service.refresh(undefined, CLIENT))).toBe(ErrorCode.TOKEN_INVALID);
      expect(await codeOf(service.refresh('made-up', CLIENT))).toBe(ErrorCode.TOKEN_INVALID);
    });

    it('ends the session when the user no longer exists', async () => {
      users.users.clear();

      expect(await codeOf(service.refresh(first.refreshToken, CLIENT))).toBe(
        ErrorCode.TOKEN_INVALID,
      );
      expect(tokens.activeInFamily([...tokens.tokens.values()][0]?.familyId ?? '')).toHaveLength(0);
    });

    it('issues access tokens carrying the current role', async () => {
      await users.updateRole(first.user.id, 'ORGANIZER');

      const second = await service.refresh(first.refreshToken, CLIENT);

      expect(service.verifyAccessToken(second.accessToken).role).toBe('ORGANIZER');
    });
  });

  describe('logout', () => {
    it('revokes the family so the refresh token stops working', async () => {
      const session = await service.register(ALICE, CLIENT);

      await service.logout(session.refreshToken);

      expect(await codeOf(service.refresh(session.refreshToken, CLIENT))).toBe(
        ErrorCode.TOKEN_INVALID,
      );
    });

    it('is idempotent and ignores unknown or missing tokens', async () => {
      await expect(service.logout(undefined)).resolves.toBeUndefined();
      await expect(service.logout('unknown')).resolves.toBeUndefined();
    });

    it('can sign a user out everywhere', async () => {
      const a = await service.register(ALICE, CLIENT);
      await service.login({ email: ALICE.email, password: ALICE.password }, CLIENT);

      expect(await service.logoutEverywhere(a.user.id)).toBe(2);
      expect(await codeOf(service.refresh(a.refreshToken, CLIENT))).toBe(ErrorCode.TOKEN_INVALID);
    });
  });

  describe('currentUser / verifyAccessToken', () => {
    it('returns the profile of the authenticated user', async () => {
      const session = await service.register(ALICE, CLIENT);

      await expect(
        service.currentUser({ userId: session.user.id, role: 'ATTENDEE' }),
      ).resolves.toMatchObject({ email: ALICE.email });
    });

    it('returns NOT_FOUND for a deleted user', async () => {
      expect(await codeOf(service.currentUser({ userId: 'gone', role: 'ATTENDEE' }))).toBe(
        ErrorCode.NOT_FOUND,
      );
    });

    it('rejects access tokens that expired', async () => {
      const session = await service.register(ALICE, CLIENT);
      clock.advanceSeconds(901 + 5);

      expect(
        await codeOf(Promise.resolve().then(() => service.verifyAccessToken(session.accessToken))),
      ).toBe(ErrorCode.TOKEN_EXPIRED);
    });
  });
});
