import { describe, expect, it } from 'vitest';
import {
  normalizeEmail,
  Role,
  SELF_SERVICE_ROLES,
  toPublicUser,
  type User,
} from '../../../../src/modules/users/user.types.js';

const user: User = {
  id: '64b000000000000000000001',
  email: 'aly@example.com',
  name: 'Aly',
  role: Role.ORGANIZER,
  passwordHash: 'scrypt$secret',
  createdAt: new Date('2026-12-09T10:00:00.000Z'),
  updatedAt: new Date('2026-12-09T10:00:00.000Z'),
};

describe('user types', () => {
  it('never exposes the password hash', () => {
    const publicUser = toPublicUser(user);

    expect(publicUser).not.toHaveProperty('passwordHash');
    expect(publicUser).toEqual({
      id: user.id,
      email: 'aly@example.com',
      name: 'Aly',
      role: 'ORGANIZER',
      createdAt: '2026-12-09T10:00:00.000Z',
    });
  });

  it('normalises emails for case-insensitive lookups', () => {
    expect(normalizeEmail('  Aly@Example.COM ')).toBe('aly@example.com');
  });

  it('does not let visitors sign themselves up as admins', () => {
    expect(SELF_SERVICE_ROLES).not.toContain(Role.ADMIN);
  });
});
