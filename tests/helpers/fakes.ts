import type {
  NewRefreshToken,
  RefreshTokenRecord,
  RefreshTokenRepository,
} from '../../src/modules/auth/refreshToken.repository.js';
import type { DatabaseHealthIndicator } from '../../src/modules/health/health.types.js';
import type { UserRepository } from '../../src/modules/users/user.repository.js';
import {
  type NewUser,
  normalizeEmail,
  type Role,
  type User,
} from '../../src/modules/users/user.types.js';
import { AppError, ErrorCode } from '../../src/shared/errors/index.js';
import type { Clock } from '../../src/shared/time/clock.js';

export class FakeDatabase implements DatabaseHealthIndicator {
  connected = true;
  latencyMs = 3;
  failure: Error | undefined;
  delayMs = 0;

  isConnected(): boolean {
    return this.connected;
  }

  async ping(): Promise<number> {
    if (this.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    }
    if (this.failure) {
      throw this.failure;
    }
    return this.latencyMs;
  }
}

export const fixedClock = (iso = '2026-12-07T10:00:00.000Z', uptime = 42.7): Clock => ({
  now: () => new Date(iso),
  uptimeSeconds: () => uptime,
});

/** A clock whose time only moves when a test says so. */
export class MutableClock implements Clock {
  constructor(private current = new Date('2026-12-09T10:00:00.000Z')) {}

  now(): Date {
    return new Date(this.current);
  }

  uptimeSeconds(): number {
    return 1;
  }

  advance(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}

export class InMemoryUserRepository implements UserRepository {
  readonly users = new Map<string, User>();
  private sequence = 0;

  async create(data: NewUser): Promise<User> {
    if (await this.findByEmail(data.email)) {
      throw new AppError(
        ErrorCode.EMAIL_ALREADY_REGISTERED,
        'An account with this email already exists',
      );
    }
    this.sequence += 1;
    const now = new Date();
    const user: User = {
      ...data,
      email: normalizeEmail(data.email),
      id: this.sequence.toString(16).padStart(24, '0'),
      createdAt: now,
      updatedAt: now,
    };
    this.users.set(user.id, user);
    return user;
  }

  findById(id: string): Promise<User | null> {
    return Promise.resolve(this.users.get(id) ?? null);
  }

  findByEmail(email: string): Promise<User | null> {
    const wanted = normalizeEmail(email);
    return Promise.resolve([...this.users.values()].find((user) => user.email === wanted) ?? null);
  }

  updateRole(id: string, role: Role): Promise<User | null> {
    const user = this.users.get(id);
    if (!user) return Promise.resolve(null);
    const updated = { ...user, role, updatedAt: new Date() };
    this.users.set(id, updated);
    return Promise.resolve(updated);
  }
}

export class InMemoryRefreshTokenRepository implements RefreshTokenRepository {
  readonly records = new Map<string, RefreshTokenRecord>();
  private sequence = 0;

  create(data: NewRefreshToken): Promise<RefreshTokenRecord> {
    this.sequence += 1;
    const record: RefreshTokenRecord = {
      ...data,
      id: `rt-${this.sequence}`,
      revokedAt: null,
      replacedByHash: null,
      createdAt: new Date(),
    };
    this.records.set(record.id, record);
    return Promise.resolve(record);
  }

  findByHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    const record = [...this.records.values()].find((r) => r.tokenHash === tokenHash);
    return Promise.resolve(record ? { ...record } : null);
  }

  markRotated(id: string, replacedByHash: string, at: Date): Promise<boolean> {
    const record = this.records.get(id);
    if (!record || record.revokedAt) return Promise.resolve(false);
    this.records.set(id, { ...record, revokedAt: at, replacedByHash });
    return Promise.resolve(true);
  }

  revokeFamily(familyId: string, at: Date): Promise<number> {
    let count = 0;
    for (const [id, record] of this.records) {
      if (record.familyId === familyId && !record.revokedAt) {
        this.records.set(id, { ...record, revokedAt: at });
        count += 1;
      }
    }
    return Promise.resolve(count);
  }

  activeInFamily(familyId: string): RefreshTokenRecord[] {
    return [...this.records.values()].filter((r) => r.familyId === familyId && !r.revokedAt);
  }
}
