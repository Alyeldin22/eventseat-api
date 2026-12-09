import type { PublicUser, Role } from '../users/user.types.js';

/** Authenticated caller, attached to `res.locals.auth` by the authenticate middleware. */
export interface AuthPrincipal {
  userId: string;
  role: Role;
}

export interface ClientContext {
  userAgent: string | null;
}

/** Result of a successful register / login / refresh. */
export interface AuthSession {
  user: PublicUser;
  accessToken: string;
  accessTokenExpiresIn: number;
  /** Raw refresh token: goes into an httpOnly cookie, never into the JSON body. */
  refreshToken: string;
  refreshTokenExpiresAt: Date;
}
