import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp, TEST_REFRESH_COOKIE, type TestApp } from '../helpers/testApp.js';

const AUTH = '/api/v1/auth';
const ALICE = { email: 'alice@example.com', password: 'Passw0rd!', name: 'Alice' };
const CSRF = { 'X-Requested-With': 'XMLHttpRequest' };

interface WithHeaders {
  headers: Record<string, unknown>;
}

/** The full Set-Cookie line for the refresh cookie, or '' when absent. */
function setCookieHeader(res: WithHeaders): string {
  const raw = res.headers['set-cookie'];
  const lines = Array.isArray(raw) ? (raw as string[]) : [];
  return lines.find((c) => c.startsWith(`${TEST_REFRESH_COOKIE}=`)) ?? '';
}

/** Just the `name=value` pair, ready to send back in a Cookie header. */
function refreshCookie(res: WithHeaders): string {
  const cookie = setCookieHeader(res);
  if (!cookie) throw new Error('refresh cookie not set');
  return cookie.split(';')[0] ?? '';
}

describe('Auth API', () => {
  let ctx: TestApp;

  beforeEach(() => {
    ctx = buildTestApp();
  });

  const register = (body: object = ALICE) => request(ctx.app).post(`${AUTH}/register`).send(body);

  describe('POST /auth/register', () => {
    it('creates an attendee, returns an access token and sets an httpOnly refresh cookie', async () => {
      const res = await register().expect(201);

      expect(res.body.data.user).toMatchObject({
        email: ALICE.email,
        name: 'Alice',
        role: 'ATTENDEE',
      });
      expect(res.body.data.user.passwordHash).toBeUndefined();
      expect(res.body.data.accessToken).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/);
      expect(res.body.data.refreshToken).toBeUndefined();
      expect(res.headers['cache-control']).toBe('no-store');

      const cookie = setCookieHeader(res);
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Strict/i);
      expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
    });

    it('lets organizers sign up but never admins', async () => {
      await register({ ...ALICE, role: 'ORGANIZER' }).expect(201);
      const res = await register({ ...ALICE, email: 'eve@example.com', role: 'ADMIN' }).expect(422);

      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('returns 409 EMAIL_TAKEN for a duplicate email', async () => {
      await register();
      const res = await register({ ...ALICE, email: 'ALICE@example.com' }).expect(409);

      expect(res.body.error.code).toBe('EMAIL_TAKEN');
    });

    it('returns field-level validation details', async () => {
      const res = await register({ email: 'nope', password: 'short', name: '' }).expect(422);

      const paths = (res.body.error.details as { path: string }[]).map((d) => d.path);
      expect(paths).toEqual(expect.arrayContaining(['email', 'password', 'name']));
    });
  });

  describe('POST /auth/login', () => {
    beforeEach(async () => {
      await register();
    });

    it('signs in with valid credentials', async () => {
      const res = await request(ctx.app)
        .post(`${AUTH}/login`)
        .send({ email: 'Alice@Example.com', password: ALICE.password })
        .expect(200);

      expect(res.body.data.user.email).toBe(ALICE.email);
      expect(refreshCookie(res)).toContain(`${TEST_REFRESH_COOKIE}=`);
    });

    it('returns 401 INVALID_CREDENTIALS for a wrong password or unknown email', async () => {
      for (const body of [
        { email: ALICE.email, password: 'wrong-pass1' },
        { email: 'nobody@example.com', password: ALICE.password },
      ]) {
        const res = await request(ctx.app).post(`${AUTH}/login`).send(body).expect(401);
        expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
      }
    });
  });

  describe('GET /auth/me', () => {
    it('returns the current user for a valid access token', async () => {
      const { body } = await register();

      const res = await request(ctx.app)
        .get(`${AUTH}/me`)
        .set('Authorization', `Bearer ${body.data.accessToken}`)
        .expect(200);

      expect(res.body.data.user.email).toBe(ALICE.email);
    });

    it('returns 401 without a token and TOKEN_EXPIRED for an old one', async () => {
      const { body } = await register();
      await request(ctx.app).get(`${AUTH}/me`).expect(401);

      ctx.clock.advanceSeconds(16 * 60);
      const res = await request(ctx.app)
        .get(`${AUTH}/me`)
        .set('Authorization', `Bearer ${body.data.accessToken}`)
        .expect(401);

      expect(res.body.error.code).toBe('TOKEN_EXPIRED');
    });
  });

  describe('POST /auth/refresh', () => {
    it('rotates the refresh cookie and returns a fresh access token', async () => {
      const first = refreshCookie(await register());
      ctx.clock.advanceSeconds(60);

      const res = await request(ctx.app)
        .post(`${AUTH}/refresh`)
        .set(CSRF)
        .set('Cookie', first)
        .expect(200);

      expect(res.body.data.accessToken).toBeDefined();
      expect(refreshCookie(res)).not.toBe(first);
    });

    it('detects reuse of an old refresh token and ends the session', async () => {
      const first = refreshCookie(await register());
      const rotated = await request(ctx.app).post(`${AUTH}/refresh`).set(CSRF).set('Cookie', first);
      const second = refreshCookie(rotated);

      const replay = await request(ctx.app)
        .post(`${AUTH}/refresh`)
        .set(CSRF)
        .set('Cookie', first)
        .expect(401);
      expect(replay.body.error.code).toBe('REFRESH_TOKEN_REUSED');
      expect(setCookieHeader(replay)).toMatch(/Expires=Thu, 01 Jan 1970/);

      const victim = await request(ctx.app)
        .post(`${AUTH}/refresh`)
        .set(CSRF)
        .set('Cookie', second)
        .expect(401);
      expect(victim.body.error.code).toBe('TOKEN_INVALID');
    });

    it('requires the CSRF header', async () => {
      const cookie = refreshCookie(await register());

      const res = await request(ctx.app).post(`${AUTH}/refresh`).set('Cookie', cookie).expect(403);

      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('returns 401 TOKEN_INVALID without a cookie', async () => {
      const res = await request(ctx.app).post(`${AUTH}/refresh`).set(CSRF).expect(401);

      expect(res.body.error.code).toBe('TOKEN_INVALID');
    });
  });

  describe('POST /auth/logout', () => {
    it('clears the cookie and revokes the refresh token', async () => {
      const cookie = refreshCookie(await register());

      const res = await request(ctx.app)
        .post(`${AUTH}/logout`)
        .set(CSRF)
        .set('Cookie', cookie)
        .expect(200);
      expect(res.body.data).toEqual({ signedOut: true });
      expect(setCookieHeader(res)).toMatch(/Expires=Thu, 01 Jan 1970/);

      await request(ctx.app).post(`${AUTH}/refresh`).set(CSRF).set('Cookie', cookie).expect(401);
    });

    it('signs out of every device with logout-all', async () => {
      const a = await register();
      const b = await request(ctx.app)
        .post(`${AUTH}/login`)
        .send({ email: ALICE.email, password: ALICE.password });

      const res = await request(ctx.app)
        .post(`${AUTH}/logout-all`)
        .set('Authorization', `Bearer ${a.body.data.accessToken}`)
        .expect(200);

      expect(res.body.data).toEqual({ signedOut: true, sessionsRevoked: 2 });
      await request(ctx.app)
        .post(`${AUTH}/refresh`)
        .set(CSRF)
        .set('Cookie', refreshCookie(b))
        .expect(401);
    });
  });

  describe('CORS', () => {
    it('allows the web origin to send credentials and the CSRF header', async () => {
      const res = await request(ctx.app)
        .options(`${AUTH}/refresh`)
        .set('Origin', 'http://localhost:4200')
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', 'x-requested-with');

      expect(res.headers['access-control-allow-origin']).toBe('http://localhost:4200');
      expect(res.headers['access-control-allow-credentials']).toBe('true');
      expect(res.headers['access-control-allow-headers']).toMatch(/x-requested-with/i);
    });
  });
});

describe('Auth API rate limiting', () => {
  it('returns 429 TOO_MANY_REQUESTS with Retry-After once the login limit is hit', async () => {
    const { app } = buildTestApp({ loginLimit: 2 });
    const attempt = () =>
      request(app).post(`${AUTH}/login`).send({ email: 'x@example.com', password: 'wrong' });

    await attempt().expect(401);
    await attempt().expect(401);
    const res = await attempt().expect(429);

    expect(res.body.error.code).toBe('TOO_MANY_REQUESTS');
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
  });
});
