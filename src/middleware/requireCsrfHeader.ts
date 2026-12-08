import type { RequestHandler } from 'express';
import { AppError } from '../shared/errors/index.js';

export const CSRF_HEADER = 'x-requested-with';

/**
 * Cookie-authenticated endpoints (refresh, logout) require a custom header.
 * A cross-site form or image cannot set one, and a cross-site fetch that does
 * triggers a CORS preflight that our origin allow-list rejects. Defence in
 * depth on top of SameSite cookies.
 */
export const requireCsrfHeader: RequestHandler = (req, _res, next) => {
  if (!req.get(CSRF_HEADER)) {
    next(AppError.forbidden(`Missing ${CSRF_HEADER} header`));
    return;
  }
  next();
};
