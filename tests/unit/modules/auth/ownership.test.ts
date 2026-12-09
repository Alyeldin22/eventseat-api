import { describe, expect, it } from 'vitest';
import { canManage } from '../../../../src/modules/auth/ownership.js';

describe('canManage', () => {
  it('allows the owner and admins only', () => {
    expect(canManage({ userId: 'u1', role: 'ORGANIZER' }, 'u1')).toBe(true);
    expect(canManage({ userId: 'u2', role: 'ORGANIZER' }, 'u1')).toBe(false);
    expect(canManage({ userId: 'u3', role: 'ADMIN' }, 'u1')).toBe(true);
    expect(canManage({ userId: 'u4', role: 'ATTENDEE' }, 'u1')).toBe(false);
  });
});
