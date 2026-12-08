/**
 * One refresh token in a rotation chain. Every login starts a new family;
 * each refresh rotates the current token and issues its successor in the
 * same family. Presenting an already-rotated token means it was stolen (or
 * replayed), so the whole family is revoked.
 */
export interface RefreshTokenRecord {
  id: string;
  userId: string;
  familyId: string;
  tokenHash: string;
  expiresAt: Date;
  createdAt: Date;
  rotatedAt: Date | null;
  revokedAt: Date | null;
  userAgent: string | null;
}

export interface NewRefreshToken {
  userId: string;
  familyId: string;
  tokenHash: string;
  expiresAt: Date;
  userAgent: string | null;
}

export interface RefreshTokenRepository {
  create(data: NewRefreshToken): Promise<RefreshTokenRecord>;
  findByHash(tokenHash: string): Promise<RefreshTokenRecord | null>;
  /**
   * Atomically marks an active token as rotated (compare-and-set on
   * `rotatedAt: null, revokedAt: null`). Returns false when another request
   * already used or revoked it, which the caller treats as reuse.
   */
  markRotated(id: string, at: Date): Promise<boolean>;
  /** Revokes every still-active token in a family. Returns how many changed. */
  revokeFamily(familyId: string, at: Date): Promise<number>;
  /** Signs the user out everywhere. Returns how many tokens changed. */
  revokeAllForUser(userId: string, at: Date): Promise<number>;
}
