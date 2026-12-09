export interface RefreshTokenRecord {
  id: string;
  userId: string;
  /** Every token issued from one login shares a family; reuse revokes the whole family. */
  familyId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  /** Hash of the token that replaced this one during rotation. */
  replacedByHash: string | null;
  userAgent: string | null;
  createdAt: Date;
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
   * Atomically marks an *active* token as rotated. Returns false when the token
   * was already revoked or rotated - e.g. by a concurrent request presenting
   * the same token - which the service treats as reuse.
   */
  markRotated(id: string, replacedByHash: string, at: Date): Promise<boolean>;
  /** Revokes every still-active token of a family; returns how many changed. */
  revokeFamily(familyId: string, at: Date): Promise<number>;
}
