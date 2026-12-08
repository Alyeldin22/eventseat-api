import { AppError } from '../../shared/errors/index.js';
import type { AuthContext } from '../auth/auth.types.js';
import { Role, type User, type UserRepository } from './user.types.js';

export class UserService {
  constructor(private readonly users: UserRepository) {}

  async getById(id: string): Promise<User> {
    const user = await this.users.findById(id);
    if (!user) {
      throw AppError.notFound('User', id);
    }
    return user;
  }

  /**
   * Admin-only role management. An admin cannot demote themselves, so the
   * system can never be left without the admin who made the change.
   */
  async changeRole(actor: AuthContext, targetId: string, role: Role): Promise<User> {
    if (actor.role !== Role.ADMIN) {
      throw AppError.forbidden();
    }
    if (actor.userId === targetId && role !== Role.ADMIN) {
      throw AppError.conflict('Admins cannot remove their own admin role');
    }
    const user = await this.users.updateRole(targetId, role);
    if (!user) {
      throw AppError.notFound('User', targetId);
    }
    return user;
  }
}
