import { beforeEach, describe, expect, it } from 'vitest';
import { UserService } from '../../../../src/modules/users/user.service.js';
import { ErrorCode } from '../../../../src/shared/errors/index.js';
import { InMemoryUserRepository } from '../../../helpers/inMemoryRepositories.js';

async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return (error as { code?: string }).code;
  }
}

describe('UserService', () => {
  let repo: InMemoryUserRepository;
  let service: UserService;
  let adminId: string;
  let userId: string;

  beforeEach(async () => {
    repo = new InMemoryUserRepository();
    service = new UserService(repo);
    adminId = (await repo.create({ email: 'a@x.io', name: 'A', role: 'ADMIN', passwordHash: 'h' }))
      .id;
    userId = (
      await repo.create({ email: 'u@x.io', name: 'U', role: 'ATTENDEE', passwordHash: 'h' })
    ).id;
  });

  it('lets an admin change another user role', async () => {
    const user = await service.changeRole({ userId: adminId, role: 'ADMIN' }, userId, 'ORGANIZER');

    expect(user.role).toBe('ORGANIZER');
  });

  it('refuses non-admin actors even if a route forgot the guard', async () => {
    expect(await codeOf(service.changeRole({ userId, role: 'ORGANIZER' }, userId, 'ADMIN'))).toBe(
      ErrorCode.FORBIDDEN,
    );
  });

  it('stops admins from demoting themselves', async () => {
    expect(
      await codeOf(service.changeRole({ userId: adminId, role: 'ADMIN' }, adminId, 'ATTENDEE')),
    ).toBe(ErrorCode.CONFLICT);
  });

  it('returns NOT_FOUND for unknown users', async () => {
    expect(
      await codeOf(service.changeRole({ userId: adminId, role: 'ADMIN' }, 'missing', 'ATTENDEE')),
    ).toBe(ErrorCode.NOT_FOUND);
    expect(await codeOf(service.getById('missing'))).toBe(ErrorCode.NOT_FOUND);
  });
});
