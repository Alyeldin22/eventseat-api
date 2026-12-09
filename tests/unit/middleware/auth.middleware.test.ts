import express, { type Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { authenticate, optionalAuthenticate } from '../../../src/middleware/authenticate.js';
import { errorHandler } from '../../../src/middleware/errorHandler.js';
import { rateLimiter } from '../../../src/middleware/rateLimit.js';
import { requireRole } from '../../../src/middleware/requireRole.js';
import { AccessTokenService } from '../../../src/modules/auth/security/AccessTokenService.js';
import { createLogger } from '../../../src/shared/logger/logger.js';
import { TEST_JWT } from '../../helpers/auth.js';

const tokens = new AccessTokenService(TEST_JWT);
const logger = createLogger({ level: 'silent', pretty: false });

function app(): Express {
  const a = express();
  a.get('/me', authenticate(tokens), (_req, res) => {
    res.json(res.locals.auth);
  });
  a.get('/maybe', optionalAuthenticate(tokens), (_req, res) => {
    res.json({ auth: res.locals.auth ?? null });
  });
  a.get('/admin', authenticate(tokens), requireRole('ADMIN'), (_req, res) => {
    res.json({ ok: true });
  });
  a.get('/staff', authenticate(tokens), requireRole('ADMIN', 'ORGANIZER'), (_req, res) => {
    res.json({ ok: true });
  });
  a.get('/unguarded-role', requireRole('ADMIN'), (_req, res) => {
    res.json({ ok: true });
  });
  a.post('/login', rateLimiter({ windowMs: 60_000, limit: 2 }), (_req, res) => {
    res.json({ ok: true });
  });
  a.use(errorHandler(logger));
  return a;
}

const bearer = (role: 'ADMIN' | 'ORGANIZER' | 'ATTENDEE'): string =>
  `Bearer ${tokens.sign({ sub: 'user-1', role }).token}`;

describe('authenticate', () => {
  it('exposes the caller for a valid token', async () => {
    const res = await request(app()).get('/me').set('Authorization', bearer('ATTENDEE'));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ userId: 'user-1', role: 'ATTENDEE' });
  });

  it.each([undefined, 'Basic abc', 'Bearer', 'Bearer  '])(
    'rejects a missing or malformed header %j',
    async (header) => {
      const req = request(app()).get('/me');
      const res = await (header === undefined ? req : req.set('Authorization', header));

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    },
  );

  it('rejects an invalid token with INVALID_TOKEN', async () => {
    const res = await request(app()).get('/me').set('Authorization', 'Bearer nope');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_TOKEN');
  });
});

describe('requireRole', () => {
  it('allows a matching role', async () => {
    const res = await request(app()).get('/admin').set('Authorization', bearer('ADMIN'));
    expect(res.status).toBe(200);
  });

  it('allows any of several roles', async () => {
    const res = await request(app()).get('/staff').set('Authorization', bearer('ORGANIZER'));
    expect(res.status).toBe(200);
  });

  it('forbids other roles', async () => {
    const res = await request(app()).get('/admin').set('Authorization', bearer('ORGANIZER'));

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('fails closed when mounted without authenticate', async () => {
    const res = await request(app()).get('/unguarded-role');
    expect(res.status).toBe(401);
  });
});

describe('rateLimiter', () => {
  it('returns TOO_MANY_REQUESTS after the limit', async () => {
    const a = app();
    await request(a).post('/login');
    await request(a).post('/login');

    const res = await request(a).post('/login');

    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('TOO_MANY_REQUESTS');
    expect(res.headers).toHaveProperty('ratelimit-policy');
  });
});

describe('optionalAuthenticate', () => {
  it('lets anonymous requests through', async () => {
    const res = await request(app()).get('/maybe');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ auth: null });
  });

  it('identifies callers that send a valid token', async () => {
    const res = await request(app()).get('/maybe').set('Authorization', bearer('ORGANIZER'));

    expect(res.body).toEqual({ auth: { userId: 'user-1', role: 'ORGANIZER' } });
  });

  it('still rejects a bad token so the client can refresh', async () => {
    const res = await request(app()).get('/maybe').set('Authorization', 'Bearer nope');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_TOKEN');
  });
});
