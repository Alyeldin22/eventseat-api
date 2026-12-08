import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';

/** What services need from password hashing; lets tests use a fast fake. */
export interface PasswordHasher {
  hash(plain: string): Promise<string>;
  verify(plain: string, stored: string): Promise<boolean>;
}

export interface ScryptParams {
  /** CPU/memory cost (power of two). */
  N: number;
  r: number;
  p: number;
  keyLength: number;
  saltLength: number;
}

/** OWASP-recommended minimum for scrypt (N=2^17, r=8, p=1). */
export const DEFAULT_SCRYPT_PARAMS: Readonly<ScryptParams> = {
  N: 2 ** 17,
  r: 8,
  p: 1,
  keyLength: 64,
  saltLength: 16,
};

const PREFIX = 'scrypt';

function deriveKey(
  plain: string,
  salt: Buffer,
  keyLength: number,
  options: ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(plain.normalize('NFKC'), salt, keyLength, options, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

/**
 * scrypt from `node:crypto`: memory-hard, no native dependency. The stored
 * string is self-describing (`scrypt$N$r$p$salt$hash`), so the cost can be
 * raised later without breaking existing hashes.
 */
export class ScryptPasswordHasher implements PasswordHasher {
  constructor(private readonly params: Readonly<ScryptParams> = DEFAULT_SCRYPT_PARAMS) {}

  async hash(plain: string): Promise<string> {
    const { N, r, p, keyLength, saltLength } = this.params;
    const salt = randomBytes(saltLength);
    const key = await deriveKey(plain, salt, keyLength, { N, r, p, maxmem: this.maxmem(N, r) });
    return [PREFIX, N, r, p, salt.toString('base64url'), key.toString('base64url')].join('$');
  }

  async verify(plain: string, stored: string): Promise<boolean> {
    const parsed = ScryptPasswordHasher.parse(stored);
    if (!parsed) {
      return false;
    }
    const { N, r, p, salt, key } = parsed;
    const candidate = await deriveKey(plain, salt, key.length, {
      N,
      r,
      p,
      maxmem: this.maxmem(N, r),
    });
    return candidate.length === key.length && timingSafeEqual(candidate, key);
  }

  /** True when a stored hash was made with weaker parameters than today's. */
  needsRehash(stored: string): boolean {
    const parsed = ScryptPasswordHasher.parse(stored);
    return (
      !parsed || parsed.N < this.params.N || parsed.r < this.params.r || parsed.p < this.params.p
    );
  }

  private maxmem(N: number, r: number): number {
    // scrypt needs ~128 * N * r bytes; leave headroom.
    return 256 * N * r;
  }

  private static parse(
    stored: string,
  ): { N: number; r: number; p: number; salt: Buffer; key: Buffer } | undefined {
    const parts = stored.split('$');
    if (parts.length !== 6 || parts[0] !== PREFIX) {
      return undefined;
    }
    const [, nRaw, rRaw, pRaw, saltRaw, keyRaw] = parts;
    const N = Number(nRaw);
    const r = Number(rRaw);
    const p = Number(pRaw);
    if (![N, r, p].every((value) => Number.isInteger(value) && value > 0) || !saltRaw || !keyRaw) {
      return undefined;
    }
    return {
      N,
      r,
      p,
      salt: Buffer.from(saltRaw, 'base64url'),
      key: Buffer.from(keyRaw, 'base64url'),
    };
  }
}
