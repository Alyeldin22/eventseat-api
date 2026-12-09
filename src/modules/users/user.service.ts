import { AppError } from '../../shared/errors/index.js';
import type { UserRepository } from './user.repository.js';
import { type PublicUser, type Role, toPublicUser } from './user.types.js';

export class UserService {
  constructor(private readonly users: UserRepository) {}

  /**
   * Admin-only role management. An admin cannot change their own role, so the
   * system can never lose its last admin by accident.
   */
  async changeRole(actorId: string, targetId: string, role: Role): Promise<PublicUser> {
    if (actorId === targetId) {
      throw AppError.badRequest('You cannot change your own role');
    }
    const updated = await this.users.updateRole(targetId, role);
    if (!updated) {
      throw AppError.notFound('User', targetId);
    }
    return toPublicUser(updated);
  }
}
