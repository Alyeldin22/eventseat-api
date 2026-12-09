import jwt from 'jsonwebtoken';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccessTokenService } from '../../../../src/modules/auth/security/AccessTokenService.js';
import { ErrorCode } from '../../../../src/shared/errors/index.js';

const options = {
  secret: 's'.repeat(32),
  issuer: 'eventseat-api',
  audience: 'eventseat-web',
  ttlSeconds: 900,
};
const service = new AccessTokenService(options);

function expectCode(fn: () => unknown, code: string): void {
  expect(fn).toThrow(expect.objectContaining({ code }));
}

describe('AccessTokenService', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('round-trips the user id and role', () => {
    const { token, expiresInSeconds } = service.sign({ sub: 'user-1', role: 'ORGANIZER' });

    expect(expiresInSeconds).toBe(900);
    expect(service.verify(token)).toEqual({ sub: 'user-1', role: 'ORGANIZER' });
  });

  it('reports expired tokens with TOKEN_EXPIRED', () => {
    vi.useFakeTimers({ now: new Date('2026-12-09T10:00:00Z') });
    const { token } = service.sign({ sub: 'user-1', role: 'ATTENDEE' });

    vi.setSystemTime(new Date('2026-12-09T10:15:01Z'));

    expectCode(() => service.verify(token), ErrorCode.TOKEN_EXPIRED);
  });

  it('rejects tokens signed with another secret', () => {
    const forged = jwt.sign({ role: 'ADMIN' }, 'x'.repeat(32), {
      subject: 'user-1',
      issuer: options.issuer,
      audience: options.audience,
    });

    expectCode(() => service.verify(forged), ErrorCode.INVALID_TOKEN);
  });

  it('rejects unsigned (alg=none) tokens', () => {
    const unsigned = jwt.sign({ role: 'ADMIN', sub: 'user-1' }, '', { algorithm: 'none' });

    expectCode(() => service.verify(unsigned), ErrorCode.INVALID_TOKEN);
  });

  it('rejects tokens for another audience', () => {
    const other = new AccessTokenService({ ...options, audience: 'someone-else' });
    const { token } = other.sign({ sub: 'user-1', role: 'ATTENDEE' });

    expectCode(() => service.verify(token), ErrorCode.INVALID_TOKEN);
  });

  it('rejects tokens with an unknown role', () => {
    const token = jwt.sign({ role: 'SUPERUSER' }, options.secret, {
      subject: 'user-1',
      issuer: options.issuer,
      audience: options.audience,
    });

    expectCode(() => service.verify(token), ErrorCode.INVALID_TOKEN);
  });

  it('rejects garbage', () => {
    expectCode(() => service.verify('not-a-jwt'), ErrorCode.INVALID_TOKEN);
  });
});
