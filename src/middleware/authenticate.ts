import type { RequestHandler } from 'express';
import type { AccessTokenVerifier } from '../modules/auth/security/AccessTokenService.js';
import { AppError } from '../shared/errors/index.js';

const BEARER = /^Bearer\s+(\S+)$/i;

/**
 * Requires a valid `Authorization: Bearer <access token>` header and exposes
 * the caller as `res.locals.auth`. Expired tokens fail with TOKEN_EXPIRED so
 * the client knows to call /auth/refresh.
 */
export function authenticate(verifier: AccessTokenVerifier): RequestHandler {
  return (req, res, next) => {
    const match = BEARER.exec(req.get('authorization') ?? '');
    if (!match?.[1]) {
      next(AppError.unauthorized());
      return;
    }
    try {
      const claims = verifier.verify(match[1]);
      res.locals.auth = { userId: claims.sub, role: claims.role };
      next();
    } catch (error) {
      next(error);
    }
  };
}
