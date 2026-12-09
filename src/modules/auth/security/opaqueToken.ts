import { createHash, randomBytes } from 'node:crypto';

const TOKEN_BYTES = 48;

/**
 * Refresh tokens are random, opaque strings (not JWTs): they carry no claims,
 * can be revoked server-side and are only ever stored as a SHA-256 hash, so a
 * database leak does not leak usable tokens.
 */
export function generateOpaqueToken(): string {
  return randomBytes(TOKEN_BYTES).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
