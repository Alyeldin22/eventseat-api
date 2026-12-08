import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MongoConnection } from '../../src/infrastructure/database/MongoConnection.js';
import { RefreshTokenModel } from '../../src/modules/auth/refreshToken.model.js';
import { MongoRefreshTokenRepository } from '../../src/modules/auth/refreshToken.repository.js';
import { UserModel } from '../../src/modules/users/user.model.js';
import { MongoUserRepository } from '../../src/modules/users/user.repository.js';
import { createLogger } from '../../src/shared/logger/logger.js';

const uri = process.env.MONGODB_URI;

/** Runs only where a real MongoDB is available (the CI service container). */
describe.runIf(uri)('auth repositories (real MongoDB)', () => {
  const users = new MongoUserRepository();
  const tokens = new MongoRefreshTokenRepository();

  beforeAll(async () => {
    await MongoConnection.resetInstance();
    await MongoConnection.getInstance({
      uri: uri ?? '',
      logger: createLogger({ level: 'silent', pretty: false }),
      autoIndex: true,
    }).connect();
    // Make sure the unique indexes exist before the duplicate-key tests run.
    await Promise.all([UserModel.syncIndexes(), RefreshTokenModel.syncIndexes()]);
  });

  beforeEach(async () => {
    await Promise.all([UserModel.deleteMany({}), RefreshTokenModel.deleteMany({})]);
  });

  afterAll(async () => {
    await MongoConnection.resetInstance();
  });

  const newUser = (email = 'alice@example.com') => ({
    email,
    name: 'Alice',
    role: 'ATTENDEE' as const,
    passwordHash: 'scrypt$hash',
  });

  describe('MongoUserRepository', () => {
    it('creates users with a lower-cased email and never returns the hash by default', async () => {
      const created = await users.create(newUser('Alice@Example.COM'));

      expect(created).toMatchObject({ email: 'alice@example.com', role: 'ATTENDEE' });
      expect(created).not.toHaveProperty('passwordHash');
      expect(await users.findById(created.id)).toEqual(created);
    });

    it('returns the hash only through findCredentialsByEmail', async () => {
      await users.create(newUser());

      const credentials = await users.findCredentialsByEmail('ALICE@example.com');

      expect(credentials?.passwordHash).toBe('scrypt$hash');
      expect(credentials?.user).not.toHaveProperty('passwordHash');
    });

    it('maps the unique index violation to EMAIL_TAKEN', async () => {
      await users.create(newUser());

      await expect(users.create(newUser('ALICE@example.com'))).rejects.toMatchObject({
        code: 'EMAIL_TAKEN',
      });
    });

    it('updates roles and returns null for unknown or malformed ids', async () => {
      const { id } = await users.create(newUser());

      expect((await users.updateRole(id, 'ORGANIZER'))?.role).toBe('ORGANIZER');
      expect(await users.updateRole('aaaaaaaaaaaaaaaaaaaaaaaa', 'ADMIN')).toBeNull();
      expect(await users.findById('not-an-object-id')).toBeNull();
    });
  });

  describe('MongoRefreshTokenRepository', () => {
    async function seed(familyId = randomUUID()) {
      const { id: userId } = await users.create(newUser(`${randomUUID()}@example.com`));
      return tokens.create({
        userId,
        familyId,
        tokenHash: randomUUID(),
        expiresAt: new Date(Date.now() + 60_000),
        userAgent: 'vitest',
      });
    }

    it('stores and finds tokens by hash', async () => {
      const token = await seed();

      expect(await tokens.findByHash(token.tokenHash)).toEqual(token);
      expect(await tokens.findByHash('unknown')).toBeNull();
    });

    it('rotates a token exactly once, even under concurrency', async () => {
      const token = await seed();
      const at = new Date();

      const results = await Promise.all(
        Array.from({ length: 5 }, () => tokens.markRotated(token.id, at)),
      );

      expect(results.filter(Boolean)).toHaveLength(1);
      expect((await tokens.findByHash(token.tokenHash))?.rotatedAt).toEqual(at);
    });

    it('revokes a whole family and nothing else', async () => {
      const a = await seed('family-a');
      const other = await seed('family-b');

      expect(await tokens.revokeFamily('family-a', new Date())).toBe(1);
      expect((await tokens.findByHash(a.tokenHash))?.revokedAt).toBeInstanceOf(Date);
      expect((await tokens.findByHash(other.tokenHash))?.revokedAt).toBeNull();
      expect(await tokens.markRotated(a.id, new Date())).toBe(false);
    });

    it('revokes every token of a user', async () => {
      const token = await seed();

      expect(await tokens.revokeAllForUser(token.userId, new Date())).toBe(1);
      expect(await tokens.revokeAllForUser(token.userId, new Date())).toBe(0);
    });

    it('has a TTL index on expiresAt', async () => {
      const indexes = await RefreshTokenModel.collection.indexes();

      expect(indexes).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ key: { expiresAt: 1 }, expireAfterSeconds: 0 }),
        ]),
      );
    });
  });
});
