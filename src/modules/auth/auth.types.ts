import type { Role, User } from '../users/user.types.js';

/** Who is calling, as proven by a valid access token. */
export interface AuthContext {
  userId: string;
  role: Role;
}

/** Request metadata stored with a session for the user's own audit. */
export interface ClientInfo {
  userAgent: string | null;
}

export interface AuthSession {
  user: User;
  accessToken: string;
  accessTokenExpiresAt: Date;
  /** Raw refresh token: goes into an httpOnly cookie, never into a JSON body. */
  refreshToken: string;
  refreshTokenExpiresAt: Date;
}

export interface AuthConfig {
  accessTokenTtlSeconds: number;
  refreshTokenTtlDays: number;
}
