import { beforeEach, describe, expect, it } from 'vitest';
import type { AuthSession } from '../../../../src/modules/auth/auth.types.js';
import { hashToken } from '../../../../src/modules/auth/security/opaqueToken.js';
import { ErrorCode } from '../../../../src/shared/errors/index.js';
import { type AuthFixture, buildAuthFixture, REFRESH_TTL_MS } from '../../../helpers/auth.js';

const ctx = { userAgent: 'vitest' };
const registration = {
  name: 'Aly Eldin',
  email: 'Aly@Example.com',
  password: 'Secret123',
  role: 'ORGANIZER' as const,
};

describe('AuthService', () => {
  let f: AuthFixture;

  beforeEach(() => {
    f = buildAuthFixture();
  });

  const register = (): Promise<AuthSession> => f.service.register(registration, ctx);

  describe('register', () => {
    it('creates the user with a hashed password and opens a session', async () => {
      const session = await register();

      expect(session.user).toMatchObject({ email: 'aly@example.com', role: 'ORGANIZER' });
      const stored = [...f.users.users.values()][0];
      expect(stored?.passwordHash).toMatch(/^scrypt\$/);
      expect(stored?.passwordHash).not.toContain('Secret123');
      expect(f.accessTokens.verify(session.accessToken)).toEqual({
        sub: session.user.id,
        role: 'ORGANIZER',
      });
    });

    it('stores only the hash of the refresh token', async () => {
      const session = await register();
      const [record] = f.refreshTokens.records.values();

      expect(record?.tokenHash).toBe(hashToken(session.refreshToken));
      expect(record?.userAgent).toBe('vitest');
      expect(session.refreshTokenExpiresAt.getTime()).toBe(
        f.clock.now().getTime() + REFRESH_TTL_MS,
      );
    });

    it('rejects a duplicate email regardless of case', async () => {
      await register();

      await expect(
        f.service.register({ ...registration, email: 'ALY@example.com' }, ctx),
      ).rejects.toMatchObject({ code: ErrorCode.EMAIL_ALREADY_REGISTERED });
    });
  });

  describe('login', () => {
    it('accepts the right password', async () => {
      await register();

      const session = await f.service.login(
        { email: 'aly@example.com', password: 'Secret123' },
        ctx,
      );

      expect(session.user.email).toBe('aly@example.com');
    });

    it('starts a new token family for every login', async () => {
      const first = await register();
      await f.service.login({ email: 'aly@example.com', password: 'Secret123' }, ctx);

      const families = new Set([...f.refreshTokens.records.values()].map((r) => r.familyId));
      expect(families.size).toBe(2);
      expect(first.refreshToken).toBeTruthy();
    });

    it.each([
      ['wrong password', 'aly@example.com', 'Secret124'],
      ['unknown email', 'nobody@example.com', 'Secret123'],
    ])('returns the same error for a %s', async (_case, email, password) => {
      await register();

      await expect(f.service.login({ email, password }, ctx)).rejects.toMatchObject({
        code: ErrorCode.INVALID_CREDENTIALS,
        message: 'Email or password is incorrect',
      });
    });
  });

  describe('refresh', () => {
    it('rotates the refresh token and keeps the family', async () => {
      const session = await register();

      const next = await f.service.refresh(session.refreshToken, ctx);

      expect(next.refreshToken).not.toBe(session.refreshToken);
      const old = await f.refreshTokens.findByHash(hashToken(session.refreshToken));
      const fresh = await f.refreshTokens.findByHash(hashToken(next.refreshToken));
      expect(old?.revokedAt).not.toBeNull();
      expect(old?.replacedByHash).toBe(hashToken(next.refreshToken));
      expect(fresh?.familyId).toBe(old?.familyId);
      expect(fresh?.revokedAt).toBeNull();
    });

    it('revokes the whole family when a rotated token is replayed', async () => {
      const session = await register();
      const next = await f.service.refresh(session.refreshToken, ctx);

      await expect(f.service.refresh(session.refreshToken, ctx)).rejects.toMatchObject({
        code: ErrorCode.REFRESH_TOKEN_REUSED,
      });

      // The legitimate newer token is now dead too.
      await expect(f.service.refresh(next.refreshToken, ctx)).rejects.toMatchObject({
        code: ErrorCode.REFRESH_TOKEN_REUSED,
      });
      const familyId = [...f.refreshTokens.records.values()][0]?.familyId ?? '';
      expect(f.refreshTokens.activeInFamily(familyId)).toHaveLength(0);
    });

    it('lets only one of two concurrent refreshes with the same token win', async () => {
      const session = await register();

      const results = await Promise.allSettled([
        f.service.refresh(session.refreshToken, ctx),
        f.service.refresh(session.refreshToken, ctx),
      ]);

      const rejected = results.filter((r) => r.status === 'rejected');
      expect(rejected).toHaveLength(1);
      expect(rejected[0]).toMatchObject({
        reason: { code: ErrorCode.REFRESH_TOKEN_REUSED },
      });
    });

    it('does not affect other sessions of the same user', async () => {
      const laptop = await register();
      const phone = await f.service.login({ email: 'aly@example.com', password: 'Secret123' }, ctx);
      await f.service.refresh(laptop.refreshToken, ctx);
      await f.service.refresh(laptop.refreshToken, ctx).catch(() => undefined);

      await expect(f.service.refresh(phone.refreshToken, ctx)).resolves.toBeDefined();
    });

    it('rejects an expired token', async () => {
      const session = await register();
      f.clock.advance(REFRESH_TTL_MS);

      await expect(f.service.refresh(session.refreshToken, ctx)).rejects.toMatchObject({
        code: ErrorCode.TOKEN_EXPIRED,
      });
    });

    it.each([undefined, '', 'made-up-token'])(
      'rejects a missing or unknown token %j',
      async (raw) => {
        await expect(f.service.refresh(raw, ctx)).rejects.toMatchObject({
          code: ErrorCode.INVALID_TOKEN,
        });
      },
    );

    it('rejects and revokes when the user no longer exists', async () => {
      const session = await register();
      f.users.users.clear();

      await expect(f.service.refresh(session.refreshToken, ctx)).rejects.toMatchObject({
        code: ErrorCode.INVALID_TOKEN,
      });
    });
  });

  describe('logout', () => {
    it('revokes the session so the token cannot be refreshed', async () => {
      const session = await register();

      await f.service.logout(session.refreshToken);

      await expect(f.service.refresh(session.refreshToken, ctx)).rejects.toMatchObject({
        code: ErrorCode.REFRESH_TOKEN_REUSED,
      });
    });

    it('is a no-op for missing or unknown tokens', async () => {
      await expect(f.service.logout(undefined)).resolves.toBeUndefined();
      await expect(f.service.logout('unknown')).resolves.toBeUndefined();
    });
  });

  describe('getProfile', () => {
    it('returns the public user', async () => {
      const session = await register();

      await expect(f.service.getProfile(session.user.id)).resolves.toEqual(session.user);
    });

    it('throws NOT_FOUND for an unknown id', async () => {
      await expect(f.service.getProfile('missing')).rejects.toMatchObject({
        code: ErrorCode.NOT_FOUND,
      });
    });
  });
});
