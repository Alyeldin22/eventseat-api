import { describe, expect, it } from 'vitest';
import { loginSchema, registerSchema } from '../../../../src/modules/auth/auth.schemas.js';

const valid = { email: '  Alice@Example.com ', password: 'Passw0rd', name: ' Alice ' };

describe('registerSchema', () => {
  it('normalises email and name and defaults the role to ATTENDEE', () => {
    expect(registerSchema.parse(valid)).toEqual({
      email: 'alice@example.com',
      password: 'Passw0rd',
      name: 'Alice',
      role: 'ATTENDEE',
    });
  });

  it('allows ORGANIZER sign-up', () => {
    expect(registerSchema.parse({ ...valid, role: 'ORGANIZER' }).role).toBe('ORGANIZER');
  });

  it('never allows self-registration as ADMIN', () => {
    expect(registerSchema.safeParse({ ...valid, role: 'ADMIN' }).success).toBe(false);
  });

  it.each([
    ['too short', 'Pa55'],
    ['no digit', 'Password'],
    ['no letter', '12345678'],
    ['too long', `a1${'x'.repeat(127)}`],
  ])('rejects a weak password (%s)', (_label, password) => {
    expect(registerSchema.safeParse({ ...valid, password }).success).toBe(false);
  });

  it('accepts Arabic letters and digits in passwords', () => {
    expect(registerSchema.safeParse({ ...valid, password: 'كلمةسر١٢٣٤' }).success).toBe(true);
  });

  it('rejects an invalid email', () => {
    expect(registerSchema.safeParse({ ...valid, email: 'not-an-email' }).success).toBe(false);
  });
});

describe('loginSchema', () => {
  it('requires both fields', () => {
    expect(loginSchema.safeParse({ email: 'a@b.co' }).success).toBe(false);
    expect(loginSchema.safeParse({ email: 'a@b.co', password: 'x' }).success).toBe(true);
  });
});
