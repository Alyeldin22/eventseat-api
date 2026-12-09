import { Role } from '../users/user.types.js';
import type { AuthPrincipal } from './auth.types.js';

/** Owners manage their own resources; admins manage everything. */
export function canManage(actor: AuthPrincipal, ownerId: string): boolean {
  return actor.role === Role.ADMIN || actor.userId === ownerId;
}
