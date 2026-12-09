import type { NewUser, Role, User } from './user.types.js';

/**
 * Persistence contract for users. Services depend on this interface only;
 * `MongoUserRepository` is the production implementation and the tests use an
 * in-memory one.
 */
export interface UserRepository {
  /** Throws `EMAIL_ALREADY_REGISTERED` when the email is taken. */
  create(data: NewUser): Promise<User>;
  findById(id: string): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;
  updateRole(id: string, role: Role): Promise<User | null>;
}
