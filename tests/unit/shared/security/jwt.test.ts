import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ErrorCode } from '../../../../src/shared/errors/index.js';
import { JwtService } from '../../../../src/shared/security/jwt.js';
import { MutableClock } from '../../../helpers/fakes.js';

const SECRET = 'test-secret-that-is-at-least-32-characters';
const OPTIONS = { secret: SECRET, issuer: 'eventseat-api', audience: 'eventseat-web' };

function setup() {
  const clock = new MutableClock('2026-12-08T10:00:00.000Z');
  return { clock, jwt: new JwtService(OPTIONS, clock) };
}

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
    return undefined;
  } catch (error) {
    return (error as { code?: string }).code;
  }
}

function resign(
  token: string,
  mutate: (payload: Record<string, unknown>) => void,
  secret = SECRET,
) {
  const [header = '', payload = ''] = token.split('.');
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()) as Record<
    string,
    unknown
  >;
  mutate(claims);
  const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const sig = createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

describe('JwtService', () => {
  it('round-trips subject, custom claims and registered claims', () => {
    const { jwt } = setup();

    const payload = jwt.verify(jwt.sign('user-1', { role: 'ADMIN' }, 900));

    expect(payload).toMatchObject({
      sub: 'user-1',
      role: 'ADMIN',
      iss: 'eventseat-api',
      aud: 'eventseat-web',
      exp: payload.iat + 900,
    });
    expect(payload.jti).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('cannot be overridden by custom claims named like registered ones', () => {
    const { jwt } = setup();

    const payload = jwt.verify(jwt.sign('user-1', { sub: 'admin', exp: 9e12 }, 60));

    expect(payload.sub).toBe('user-1');
    expect(payload.exp).toBe(payload.iat + 60);
  });

  it('rejects expired tokens with TOKEN_EXPIRED (after the clock tolerance)', () => {
    const { jwt, clock } = setup();
    const token = jwt.sign('user-1', {}, 60);

    clock.advanceSeconds(64);
    expect(jwt.verify(token).sub).toBe('user-1');

    clock.advanceSeconds(2);
    expect(codeOf(() => jwt.verify(token))).toBe(ErrorCode.TOKEN_EXPIRED);
  });

  it('rejects a tampered payload', () => {
    const { jwt } = setup();
    const [header, , signature] = jwt.sign('user-1', { role: 'ATTENDEE' }, 60).split('.');
    const forged = Buffer.from(JSON.stringify({ sub: 'user-1', role: 'ADMIN' })).toString(
      'base64url',
    );

    expect(codeOf(() => jwt.verify(`${header}.${forged}.${signature}`))).toBe(
      ErrorCode.TOKEN_INVALID,
    );
  });

  it('rejects tokens signed with another secret', () => {
    const { jwt } = setup();
    const token = resign(
      jwt.sign('u', {}, 60),
      () => undefined,
      'another-secret-another-secret-123',
    );

    expect(codeOf(() => jwt.verify(token))).toBe(ErrorCode.TOKEN_INVALID);
  });

  it('rejects the "none" algorithm', () => {
    const { jwt } = setup();
    const [, payload] = jwt.sign('u', {}, 60).split('.');
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');

    expect(codeOf(() => jwt.verify(`${header}.${payload}.`))).toBe(ErrorCode.TOKEN_INVALID);
  });

  it('rejects the wrong audience or issuer even with a valid signature', () => {
    const { jwt } = setup();
    const token = jwt.sign('u', {}, 60);

    expect(codeOf(() => jwt.verify(resign(token, (c) => (c.aud = 'other'))))).toBe(
      ErrorCode.TOKEN_INVALID,
    );
    expect(codeOf(() => jwt.verify(resign(token, (c) => (c.iss = 'other'))))).toBe(
      ErrorCode.TOKEN_INVALID,
    );
  });

  it('rejects tokens issued in the future', () => {
    const { jwt } = setup();
    const token = resign(jwt.sign('u', {}, 60), (c) => (c.iat = (c.iat as number) + 3600));

    expect(codeOf(() => jwt.verify(token))).toBe(ErrorCode.TOKEN_INVALID);
  });

  it.each(['', 'abc', 'a.b', 'a.b.c.d', '!!.??.**'])('rejects malformed token %j', (token) => {
    const { jwt } = setup();

    expect(codeOf(() => jwt.verify(token))).toBe(ErrorCode.TOKEN_INVALID);
  });
});
