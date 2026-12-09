import jwt from 'jsonwebtoken';
import { AppError, ErrorCode } from '../../../shared/errors/index.js';
import { ROLES, type Role } from '../../users/user.types.js';

export interface AccessTokenClaims {
  /** User id. */
  sub: string;
  role: Role;
}

export interface SignedAccessToken {
  token: string;
  expiresInSeconds: number;
}

/** What the HTTP layer needs to authenticate a request. */
export interface AccessTokenVerifier {
  verify(token: string): AccessTokenClaims;
}

export interface AccessTokenOptions {
  secret: string;
  issuer: string;
  audience: string;
  ttlSeconds: number;
}

const ALGORITHM = 'HS256';

/**
 * Short-lived JWT access tokens. The algorithm is pinned on verification so a
 * token signed with `none` or another algorithm is always rejected.
 */
export class AccessTokenService implements AccessTokenVerifier {
  constructor(private readonly options: AccessTokenOptions) {}

  sign(claims: AccessTokenClaims): SignedAccessToken {
    const { secret, issuer, audience, ttlSeconds } = this.options;
    const token = jwt.sign({ role: claims.role }, secret, {
      algorithm: ALGORITHM,
      subject: claims.sub,
      issuer,
      audience,
      expiresIn: ttlSeconds,
    });
    return { token, expiresInSeconds: ttlSeconds };
  }

  verify(token: string): AccessTokenClaims {
    const { secret, issuer, audience } = this.options;
    let payload: string | jwt.JwtPayload;
    try {
      payload = jwt.verify(token, secret, { algorithms: [ALGORITHM], issuer, audience });
    } catch (error) {
      if (error instanceof jwt.TokenExpiredError) {
        throw new AppError(ErrorCode.TOKEN_EXPIRED, 'Access token has expired');
      }
      throw new AppError(ErrorCode.INVALID_TOKEN, 'Access token is invalid');
    }

    if (typeof payload === 'string' || typeof payload.sub !== 'string') {
      throw new AppError(ErrorCode.INVALID_TOKEN, 'Access token is invalid');
    }
    const role: unknown = payload.role;
    if (!ROLES.includes(role as Role)) {
      throw new AppError(ErrorCode.INVALID_TOKEN, 'Access token is invalid');
    }
    return { sub: payload.sub, role: role as Role };
  }
}
