import { describe, expect, it } from 'vitest';
import {
  generateOpaqueToken,
  hashToken,
} from '../../../../src/modules/auth/security/opaqueToken.js';

describe('opaque tokens', () => {
  it('generates long, URL-safe, unique tokens', () => {
    const tokens = new Set(Array.from({ length: 100 }, generateOpaqueToken));

    expect(tokens.size).toBe(100);
    for (const token of tokens) {
      expect(token).toMatch(/^[\w-]{64}$/);
    }
  });

  it('hashes deterministically and never returns the token itself', () => {
    const token = generateOpaqueToken();

    expect(hashToken(token)).toBe(hashToken(token));
    expect(hashToken(token)).toMatch(/^[a-f0-9]{64}$/);
    expect(hashToken(token)).not.toContain(token);
  });
});
