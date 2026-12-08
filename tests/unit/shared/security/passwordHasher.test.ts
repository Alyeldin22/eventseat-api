import { describe, expect, it } from 'vitest';
import { ScryptPasswordHasher } from '../../../../src/shared/security/passwordHasher.js';

// Low cost keeps the suite fast; production uses DEFAULT_SCRYPT_PARAMS.
const FAST = { N: 1024, r: 8, p: 1, keyLength: 32, saltLength: 16 };

describe('ScryptPasswordHasher', () => {
  const hasher = new ScryptPasswordHasher(FAST);

  it('produces a self-describing hash that never contains the password', async () => {
    const stored = await hasher.hash('correct horse battery staple');

    expect(stored).toMatch(/^scrypt\$1024\$8\$1\$[\w-]+\$[\w-]+$/);
    expect(stored).not.toContain('horse');
  });

  it('salts every hash', async () => {
    expect(await hasher.hash('same')).not.toBe(await hasher.hash('same'));
  });

  it('verifies the right password and rejects a wrong one', async () => {
    const stored = await hasher.hash('S3cret!pass');

    await expect(hasher.verify('S3cret!pass', stored)).resolves.toBe(true);
    await expect(hasher.verify('s3cret!pass', stored)).resolves.toBe(false);
  });

  it('treats Unicode-equivalent passwords as equal (NFKC)', async () => {
    const stored = await hasher.hash('café');

    await expect(hasher.verify('café', stored)).resolves.toBe(true);
  });

  it('rejects malformed stored hashes instead of throwing', async () => {
    await expect(hasher.verify('x', 'not-a-hash')).resolves.toBe(false);
    await expect(hasher.verify('x', 'scrypt$abc$8$1$salt$key')).resolves.toBe(false);
  });

  it('flags hashes made with weaker parameters for rehashing', async () => {
    const weak = await hasher.hash('pw');
    const stronger = new ScryptPasswordHasher({ ...FAST, N: 2048 });

    expect(stronger.needsRehash(weak)).toBe(true);
    expect(hasher.needsRehash(weak)).toBe(false);
  });
});
