import { createHash, randomBytes } from 'node:crypto';

/** 256 bits of randomness, URL/cookie safe. */
export function generateOpaqueToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/**
 * Opaque tokens are stored only as SHA-256 digests, so a database leak does
 * not leak usable sessions. A fast hash is fine: the input is high-entropy.
 */
export function hashOpaqueToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}
