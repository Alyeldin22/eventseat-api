import { describe, expect, it } from 'vitest';
import {
  generateOpaqueToken,
  hashOpaqueToken,
} from '../../../../src/shared/security/opaqueToken.js';

describe('opaque tokens', () => {
  it('generates unique, cookie-safe tokens with 256 bits of entropy', () => {
    const tokens = new Set(Array.from({ length: 100 }, () => generateOpaqueToken()));

    expect(tokens.size).toBe(100);
    for (const token of tokens) {
      expect(token).toMatch(/^[\w-]{43}$/);
    }
  });

  it('hashes deterministically to a SHA-256 hex digest', () => {
    expect(hashOpaqueToken('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(hashOpaqueToken('abc')).not.toBe(hashOpaqueToken('abd'));
  });
});
