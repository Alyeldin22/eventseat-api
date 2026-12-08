import type { RequestHandler } from 'express';
import type { Role } from '../modules/users/user.types.js';
import { AppError } from '../shared/errors/index.js';

/**
 * Role guard. Mount after `authenticate`:
 * `router.post('/', authenticate(auth), requireRole('ORGANIZER', 'ADMIN'), handler)`.
 */
export function requireRole(...allowed: readonly [Role, ...Role[]]): RequestHandler {
  const roles = new Set<Role>(allowed);
  return (_req, res, next) => {
    const { auth } = res.locals;
    if (!auth) {
      next(AppError.unauthorized());
      return;
    }
    if (!roles.has(auth.role)) {
      next(
        AppError.forbidden(`This action requires one of these roles: ${[...roles].join(', ')}`),
      );
      return;
    }
    next();
  };
}
