import { randomBytes } from 'node:crypto';
import type {
  NewRefreshToken,
  RefreshTokenRecord,
  RefreshTokenRepository,
} from '../../src/modules/auth/refreshToken.types.js';
import {
  normalizeEmail,
  type NewUser,
  type Role,
  type User,
  type UserCredentials,
  type UserRepository,
} from '../../src/modules/users/user.types.js';
import { AppError, ErrorCode } from '../../src/shared/errors/index.js';
import type { PasswordHasher } from '../../src/shared/security/passwordHasher.js';

const objectId = (): string => randomBytes(12).toString('hex');

export class InMemoryUserRepository implements UserRepository {
  readonly users = new Map<string, User & { passwordHash: string }>();

  async create(data: NewUser): Promise<User> {
    const email = normalizeEmail(data.email);
    if ([...this.users.values()].some((u) => u.email === email)) {
      throw new AppError(ErrorCode.EMAIL_TAKEN, 'An account with this email already exists');
    }
    const now = new Date('2026-12-08T10:00:00.000Z');
    const stored = { ...data, email, id: objectId(), createdAt: now, updatedAt: now };
    this.users.set(stored.id, stored);
    return InMemoryUserRepository.strip(stored);
  }

  async findById(id: string): Promise<User | null> {
    const user = this.users.get(id);
    return user ? InMemoryUserRepository.strip(user) : null;
  }

  async findCredentialsByEmail(email: string): Promise<UserCredentials | null> {
    const user = [...this.users.values()].find((u) => u.email === normalizeEmail(email));
    return user
      ? { user: InMemoryUserRepository.strip(user), passwordHash: user.passwordHash }
      : null;
  }

  async updateRole(id: string, role: Role): Promise<User | null> {
    const user = this.users.get(id);
    if (!user) return null;
    user.role = role;
    return InMemoryUserRepository.strip(user);
  }

  async updatePasswordHash(id: string, passwordHash: string): Promise<void> {
    const user = this.users.get(id);
    if (user) user.passwordHash = passwordHash;
  }

  private static strip({ passwordHash: _hash, ...user }: User & { passwordHash: string }): User {
    return { ...user };
  }
}

export class InMemoryRefreshTokenRepository implements RefreshTokenRepository {
  readonly tokens = new Map<string, RefreshTokenRecord>();

  async create(data: NewRefreshToken): Promise<RefreshTokenRecord> {
    const record: RefreshTokenRecord = {
      ...data,
      id: objectId(),
      createdAt: new Date(),
      rotatedAt: null,
      revokedAt: null,
    };
    this.tokens.set(record.id, record);
    return { ...record };
  }

  async findByHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    const record = [...this.tokens.values()].find((t) => t.tokenHash === tokenHash);
    return record ? { ...record } : null;
  }

  async markRotated(id: string, at: Date): Promise<boolean> {
    const record = this.tokens.get(id);
    if (!record || record.rotatedAt || record.revokedAt) return false;
    record.rotatedAt = at;
    return true;
  }

  async revokeFamily(familyId: string, at: Date): Promise<number> {
    return this.revokeWhere((t) => t.familyId === familyId, at);
  }

  async revokeAllForUser(userId: string, at: Date): Promise<number> {
    return this.revokeWhere((t) => t.userId === userId, at);
  }

  activeInFamily(familyId: string): RefreshTokenRecord[] {
    return [...this.tokens.values()].filter(
      (t) => t.familyId === familyId && !t.revokedAt && !t.rotatedAt,
    );
  }

  private revokeWhere(match: (t: RefreshTokenRecord) => boolean, at: Date): number {
    let count = 0;
    for (const token of this.tokens.values()) {
      if (match(token) && !token.revokedAt) {
        token.revokedAt = at;
        count += 1;
      }
    }
    return count;
  }
}

/** Instant, transparent hasher so service tests do not pay for scrypt. */
export class FakePasswordHasher implements PasswordHasher {
  verifyCalls = 0;

  async hash(plain: string): Promise<string> {
    return `fake$${plain}`;
  }

  async verify(plain: string, stored: string): Promise<boolean> {
    this.verifyCalls += 1;
    return stored === `fake$${plain}`;
  }
}
