import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MongoRefreshTokenRepository } from '../../src/modules/auth/persistence/MongoRefreshTokenRepository.js';
import { RefreshTokenModel } from '../../src/modules/auth/persistence/refreshToken.model.js';
import { MongoUserRepository } from '../../src/modules/users/persistence/MongoUserRepository.js';
import { UserModel } from '../../src/modules/users/persistence/user.model.js';

const uri = process.env.MONGODB_URI;

/** Repository behaviour that only a real MongoDB can prove: unique indexes and atomic updates. */
describe.runIf(uri)('auth repositories (real MongoDB)', () => {
  const users = new MongoUserRepository();
  const tokens = new MongoRefreshTokenRepository();

  beforeAll(async () => {
    await mongoose.connect(uri ?? '', { dbName: 'eventseat-auth-test', autoIndex: true });
    await Promise.all([UserModel.init(), RefreshTokenModel.init()]);
  });

  beforeEach(async () => {
    await Promise.all([UserModel.deleteMany({}), RefreshTokenModel.deleteMany({})]);
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  const newUser = (email = 'Aly@Example.com') =>
    users.create({ email, name: 'Aly', role: 'ATTENDEE', passwordHash: 'scrypt$x' });

  describe('MongoUserRepository', () => {
    it('stores emails lower-cased and finds them case-insensitively', async () => {
      const created = await newUser();

      expect(created.email).toBe('aly@example.com');
      expect(created.id).toMatch(/^[a-f0-9]{24}$/);
      await expect(users.findByEmail('ALY@example.COM')).resolves.toMatchObject({
        id: created.id,
      });
    });

    it('maps the unique index violation to EMAIL_ALREADY_REGISTERED', async () => {
      await newUser();

      await expect(newUser('aly@example.com')).rejects.toMatchObject({
        code: 'EMAIL_ALREADY_REGISTERED',
      });
    });

    it('returns null for invalid or unknown ids', async () => {
      await expect(users.findById('not-an-object-id')).resolves.toBeNull();
      await expect(users.findById(new mongoose.Types.ObjectId().toHexString())).resolves.toBeNull();
    });

    it('updates the role and validates it', async () => {
      const created = await newUser();

      await expect(users.updateRole(created.id, 'ORGANIZER')).resolves.toMatchObject({
        role: 'ORGANIZER',
      });
      await expect(users.updateRole(created.id, 'ROOT' as never)).rejects.toThrow();
    });
  });

  describe('MongoRefreshTokenRepository', () => {
    const issue = async (familyId: string, tokenHash: string = randomUUID()) => {
      const user = (await users.findByEmail('aly@example.com')) ?? (await newUser());
      return tokens.create({
        userId: user.id,
        familyId,
        tokenHash,
        expiresAt: new Date(Date.now() + 60_000),
        userAgent: 'vitest',
      });
    };

    it('finds a token by its hash', async () => {
      const record = await issue('family-1', 'hash-1');

      await expect(tokens.findByHash('hash-1')).resolves.toMatchObject({
        id: record.id,
        familyId: 'family-1',
        revokedAt: null,
        replacedByHash: null,
      });
    });

    it('rotates a token exactly once, even under concurrency', async () => {
      const record = await issue('family-1');

      const results = await Promise.all(
        Array.from({ length: 5 }, (_, i) => tokens.markRotated(record.id, `next-${i}`, new Date())),
      );

      expect(results.filter(Boolean)).toHaveLength(1);
      const stored = await tokens.findByHash(record.tokenHash);
      expect(stored?.revokedAt).toBeInstanceOf(Date);
      expect(stored?.replacedByHash).toMatch(/^next-\d$/);
    });

    it('revokes only the active tokens of one family', async () => {
      const rotated = await issue('family-1');
      await tokens.markRotated(rotated.id, 'x', new Date());
      await issue('family-1');
      await issue('family-1');
      const other = await issue('family-2');

      await expect(tokens.revokeFamily('family-1', new Date())).resolves.toBe(2);
      await expect(tokens.findByHash(other.tokenHash)).resolves.toMatchObject({ revokedAt: null });
    });

    it('declares a TTL index on expiresAt', async () => {
      const indexes = await RefreshTokenModel.collection.indexes();

      expect(indexes).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ key: { expiresAt: 1 }, expireAfterSeconds: 0 }),
        ]),
      );
    });
  });
});
