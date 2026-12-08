import type { RequestHandler, Response } from 'express';
import type { AuthContext } from '../modules/auth/auth.types.js';
import { AppError } from '../shared/errors/index.js';

/** What the middleware needs: anything that turns a token into an identity. */
export interface AccessTokenVerifier {
  verifyAccessToken(token: string): AuthContext;
}

const BEARER = /^Bearer\s+([\w-]+\.[\w-]+\.[\w-]+)$/i;

/**
 * Requires a valid `Authorization: Bearer <jwt>` header and stores the
 * caller's identity in `res.locals.auth`.
 */
export function authenticate(verifier: AccessTokenVerifier): RequestHandler {
  return (req, res, next) => {
    const header = req.get('authorization');
    if (!header) {
      next(AppError.unauthorized());
      return;
    }
    const match = BEARER.exec(header);
    if (!match?.[1]) {
      next(AppError.unauthorized('Authorization header must be "Bearer <token>"'));
      return;
    }
    try {
      res.locals.auth = verifier.verifyAccessToken(match[1]);
      next();
    } catch (error) {
      next(error);
    }
  };
}

/** For handlers mounted behind `authenticate`: returns the identity or fails loudly. */
export function requireAuthContext(res: Response): AuthContext {
  const { auth } = res.locals;
  if (!auth) {
    throw AppError.unauthorized();
  }
  return auth;
}
