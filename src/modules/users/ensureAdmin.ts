import type { PasswordHasher } from '../auth/security/PasswordHasher.js';
import type { UserRepository } from './user.repository.js';
import { normalizeEmail, Role } from './user.types.js';

export interface AdminSeed {
  email: string;
  name: string;
  password: string;
}

export type EnsureAdminResult = 'created' | 'promoted' | 'unchanged';

/**
 * Idempotent bootstrap for the first admin: creates the account, or promotes
 * an existing one. An existing password is never overwritten.
 */
export async function ensureAdmin(
  users: UserRepository,
  passwords: PasswordHasher,
  seed: AdminSeed,
): Promise<EnsureAdminResult> {
  const existing = await users.findByEmail(seed.email);
  if (!existing) {
    await users.create({
      email: normalizeEmail(seed.email),
      name: seed.name,
      role: Role.ADMIN,
      passwordHash: await passwords.hash(seed.password),
    });
    return 'created';
  }
  if (existing.role === Role.ADMIN) {
    return 'unchanged';
  }
  await users.updateRole(existing.id, Role.ADMIN);
  return 'promoted';
}
