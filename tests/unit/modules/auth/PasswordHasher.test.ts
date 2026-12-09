import { describe, expect, it } from 'vitest';
import { ScryptPasswordHasher } from '../../../../src/modules/auth/security/PasswordHasher.js';

const hasher = new ScryptPasswordHasher({ N: 1024, r: 8, p: 1, keyLength: 32, saltLength: 16 });

describe('ScryptPasswordHasher', () => {
  it('verifies the original password', async () => {
    const hash = await hasher.hash('correct horse battery staple');

    await expect(hasher.verify('correct horse battery staple', hash)).resolves.toBe(true);
  });

  it('rejects a wrong password', async () => {
    const hash = await hasher.hash('correct horse battery staple');

    await expect(hasher.verify('Correct horse battery staple', hash)).resolves.toBe(false);
  });

  it('salts every hash', async () => {
    const [first, second] = await Promise.all([hasher.hash('same'), hasher.hash('same')]);

    expect(first).not.toBe(second);
    expect(first).toMatch(/^scrypt\$1024\$8\$1\$[\w-]+\$[\w-]+$/);
  });

  it('verifies hashes made with a different cost', async () => {
    const stronger = new ScryptPasswordHasher({
      N: 2048,
      r: 8,
      p: 1,
      keyLength: 32,
      saltLength: 16,
    });
    const hash = await stronger.hash('pa55word!');

    await expect(hasher.verify('pa55word!', hash)).resolves.toBe(true);
  });

  it.each(['', 'bcrypt$whatever', 'scrypt$x$8$1$salt$key', 'scrypt$1024$8$1$$'])(
    'returns false for a malformed hash %j',
    async (stored) => {
      await expect(hasher.verify('anything', stored)).resolves.toBe(false);
    },
  );
});
