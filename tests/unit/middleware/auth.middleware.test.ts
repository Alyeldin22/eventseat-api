import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it } from 'vitest';
import { authenticate, requireAuthContext } from '../../../src/middleware/authenticate.js';
import { requireRole } from '../../../src/middleware/requireRole.js';
import type { AuthContext } from '../../../src/modules/auth/auth.types.js';
import { AppError, ErrorCode } from '../../../src/shared/errors/index.js';

const TOKEN = 'aaa.bbb.ccc';

function run(
  handler: (req: Request, res: Response, next: NextFunction) => void,
  { authorization, auth }: { authorization?: string; auth?: AuthContext } = {},
) {
  const req = { get: (name: string) => (name === 'authorization' ? authorization : undefined) };
  const res = { locals: { auth } };
  let passed: unknown = 'not-called';
  handler(req as unknown as Request, res as unknown as Response, (error?: unknown) => {
    passed = error;
  });
  return { res, error: passed as AppError | undefined };
}

const verifier = {
  verifyAccessToken(token: string): AuthContext {
    if (token !== TOKEN) throw new AppError(ErrorCode.TOKEN_INVALID, 'bad');
    return { userId: 'u1', role: 'ORGANIZER' };
  },
};

describe('authenticate', () => {
  const middleware = authenticate(verifier);

  it('stores the verified identity in res.locals.auth', () => {
    const { res, error } = run(middleware, { authorization: `Bearer ${TOKEN}` });

    expect(error).toBeUndefined();
    expect(res.locals.auth).toEqual({ userId: 'u1', role: 'ORGANIZER' });
  });

  it('accepts a case-insensitive scheme', () => {
    expect(run(middleware, { authorization: `bearer ${TOKEN}` }).error).toBeUndefined();
  });

  it('returns UNAUTHORIZED without a header', () => {
    expect(run(middleware).error?.code).toBe(ErrorCode.UNAUTHORIZED);
  });

  it.each(['Basic abc', 'Bearer', 'Bearer not-a-jwt', `Token ${TOKEN}`])(
    'returns UNAUTHORIZED for malformed header %j',
    (authorization: string) => {
      expect(run(middleware, { authorization }).error?.code).toBe(ErrorCode.UNAUTHORIZED);
    },
  );

  it('passes verification errors through unchanged', () => {
    expect(run(middleware, { authorization: 'Bearer x.y.z' }).error?.code).toBe(
      ErrorCode.TOKEN_INVALID,
    );
  });
});

describe('requireRole', () => {
  it('lets allowed roles through', () => {
    const { error } = run(requireRole('ORGANIZER', 'ADMIN'), {
      auth: { userId: 'u1', role: 'ORGANIZER' },
    });

    expect(error).toBeUndefined();
  });

  it('returns FORBIDDEN for other roles', () => {
    const { error } = run(requireRole('ADMIN'), { auth: { userId: 'u1', role: 'ATTENDEE' } });

    expect(error?.code).toBe(ErrorCode.FORBIDDEN);
    expect(error?.statusCode).toBe(403);
  });

  it('returns UNAUTHORIZED when mounted without authenticate', () => {
    expect(run(requireRole('ADMIN')).error?.code).toBe(ErrorCode.UNAUTHORIZED);
  });
});

describe('requireAuthContext', () => {
  it('returns the identity or throws UNAUTHORIZED', () => {
    const auth: AuthContext = { userId: 'u1', role: 'ADMIN' };

    expect(requireAuthContext({ locals: { auth } } as unknown as Response)).toBe(auth);
    expect(() => requireAuthContext({ locals: {} } as unknown as Response)).toThrow(AppError);
  });
});
