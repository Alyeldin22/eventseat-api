import { beforeEach, describe, expect, it } from 'vitest';
import { ensureAdmin } from '../../../../src/modules/users/ensureAdmin.js';
import { fastHasher } from '../../../helpers/auth.js';
import { InMemoryUserRepository } from '../../../helpers/fakes.js';

const seed = { email: 'Admin@Example.com', name: 'Admin', password: 'Secret123' };

describe('ensureAdmin', () => {
  let users: InMemoryUserRepository;
  const hasher = fastHasher();

  beforeEach(() => {
    users = new InMemoryUserRepository();
  });

  it('creates the admin with a hashed password', async () => {
    await expect(ensureAdmin(users, hasher, seed)).resolves.toBe('created');

    const admin = await users.findByEmail('admin@example.com');
    expect(admin?.role).toBe('ADMIN');
    await expect(hasher.verify('Secret123', admin?.passwordHash ?? '')).resolves.toBe(true);
  });

  it('is idempotent', async () => {
    await ensureAdmin(users, hasher, seed);

    await expect(ensureAdmin(users, hasher, seed)).resolves.toBe('unchanged');
    expect(users.users.size).toBe(1);
  });

  it('promotes an existing account without touching its password', async () => {
    const existing = await users.create({
      email: 'admin@example.com',
      name: 'Existing',
      role: 'ATTENDEE',
      passwordHash: 'scrypt$original',
    });

    await expect(ensureAdmin(users, hasher, seed)).resolves.toBe('promoted');
    const after = await users.findById(existing.id);
    expect(after?.role).toBe('ADMIN');
    expect(after?.passwordHash).toBe('scrypt$original');
  });
});
