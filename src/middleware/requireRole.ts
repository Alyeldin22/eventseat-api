import type { RequestHandler } from 'express';
import type { Role } from '../modules/users/user.types.js';
import { AppError } from '../shared/errors/index.js';

/** Role guard. Mount after `authenticate`; allows the request if the caller has any of `roles`. */
export function requireRole(...roles: readonly [Role, ...Role[]]): RequestHandler {
  const allowed = new Set<Role>(roles);
  return (_req, res, next) => {
    const { auth } = res.locals;
    if (!auth) {
      next(AppError.unauthorized());
      return;
    }
    if (!allowed.has(auth.role)) {
      next(AppError.forbidden());
      return;
    }
    next();
  };
}
