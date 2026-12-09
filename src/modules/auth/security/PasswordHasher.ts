import { randomBytes, scrypt, type ScryptOptions, timingSafeEqual } from 'node:crypto';

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(password: string, storedHash: string): Promise<boolean>;
}

export interface ScryptParams {
  /** CPU/memory cost, a power of two. */
  N: number;
  r: number;
  p: number;
  keyLength: number;
  saltLength: number;
}

/** OWASP-aligned defaults; tests pass a cheaper cost to stay fast. */
export const DEFAULT_SCRYPT_PARAMS: ScryptParams = {
  N: 2 ** 15,
  r: 8,
  p: 1,
  keyLength: 64,
  saltLength: 16,
};

const PREFIX = 'scrypt';

function deriveKey(
  password: string,
  salt: Buffer,
  keyLength: number,
  options: ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize('NFKC'), salt, keyLength, options, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

/**
 * Password hashing with Node's built-in scrypt (memory-hard, no native
 * add-ons). The stored string is self-describing -
 * `scrypt$N$r$p$salt$hash` - so the cost can be raised later without
 * breaking existing hashes.
 */
export class ScryptPasswordHasher implements PasswordHasher {
  constructor(private readonly params: ScryptParams = DEFAULT_SCRYPT_PARAMS) {}

  async hash(password: string): Promise<string> {
    const { N, r, p, keyLength, saltLength } = this.params;
    const salt = randomBytes(saltLength);
    const key = await deriveKey(password, salt, keyLength, { N, r, p, maxmem: this.maxmem(N, r) });
    return [PREFIX, N, r, p, salt.toString('base64url'), key.toString('base64url')].join('$');
  }

  async verify(password: string, storedHash: string): Promise<boolean> {
    const parsed = this.parse(storedHash);
    if (!parsed) return false;

    const { N, r, p, salt, key } = parsed;
    const candidate = await deriveKey(password, salt, key.length, {
      N,
      r,
      p,
      maxmem: this.maxmem(N, r),
    });
    return timingSafeEqual(candidate, key);
  }

  private parse(
    storedHash: string,
  ): { N: number; r: number; p: number; salt: Buffer; key: Buffer } | null {
    const parts = storedHash.split('$');
    if (parts.length !== 6 || parts[0] !== PREFIX) return null;

    const [, n, r, p, salt, key] = parts;
    const numbers = [Number(n), Number(r), Number(p)];
    if (numbers.some((value) => !Number.isSafeInteger(value) || value <= 0)) return null;
    if (!salt || !key) return null;

    const [N = 0, rValue = 0, pValue = 0] = numbers;
    return {
      N,
      r: rValue,
      p: pValue,
      salt: Buffer.from(salt, 'base64url'),
      key: Buffer.from(key, 'base64url'),
    };
  }

  /** scrypt needs roughly 128 * N * r bytes; leave headroom above Node's 32 MiB default. */
  private maxmem(N: number, r: number): number {
    return 256 * N * r;
  }
}
