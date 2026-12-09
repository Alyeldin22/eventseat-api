import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { REFRESH_COOKIE } from '../../src/modules/auth/auth.controller.js';
import { buildTestApp, type TestApp } from '../helpers/testApp.js';

const API = '/api/v1';
const credentials = { email: 'aly@example.com', password: 'Secret123' };

function cookieHeader(res: request.Response): string[] {
  const raw = res.headers['set-cookie'] as unknown;
  return Array.isArray(raw) ? (raw as string[]) : [];
}

function refreshCookie(res: request.Response): string | undefined {
  return cookieHeader(res).find((c) => c.startsWith(`${REFRESH_COOKIE}=`));
}

/** `name=value` part of the Set-Cookie header, ready for a Cookie header. */
function asCookie(setCookie: string | undefined): string {
  return (setCookie ?? '').split(';')[0] ?? '';
}

describe('auth API', () => {
  let t: TestApp;

  beforeEach(() => {
    t = buildTestApp();
  });

  const register = (body: Record<string, unknown> = {}): request.Test =>
    request(t.app)
      .post(`${API}/auth/register`)
      .send({ name: 'Aly Eldin', ...credentials, ...body });

  describe('POST /auth/register', () => {
    it('creates an attendee by default and returns an access token', async () => {
      const res = await register();

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user).toMatchObject({ email: credentials.email, role: 'ATTENDEE' });
      expect(res.body.data.user).not.toHaveProperty('passwordHash');
      expect(res.body.data.accessToken).toEqual(expect.any(String));
      expect(res.body.data.expiresIn).toBe(900);
      expect(res.body.data).not.toHaveProperty('refreshToken');
      expect(res.headers['cache-control']).toBe('no-store');
    });

    it('sets the refresh token as an httpOnly cookie scoped to the auth routes', async () => {
      const cookie = refreshCookie(await register());

      expect(cookie).toBeDefined();
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Strict/i);
      expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
      expect(cookie).toMatch(/Expires=/);
    });

    it('lets organizers sign up as organizers', async () => {
      const res = await register({ role: 'ORGANIZER' });
      expect(res.body.data.user.role).toBe('ORGANIZER');
    });

    it('refuses self-registration as ADMIN', async () => {
      const res = await register({ role: 'ADMIN' });

      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('validates every field', async () => {
      const res = await request(t.app)
        .post(`${API}/auth/register`)
        .send({ name: 'A', email: 'not-an-email', password: 'short' });

      expect(res.status).toBe(422);
      const paths = (res.body.error.details as { path: string }[]).map((d) => d.path);
      expect(paths).toEqual(expect.arrayContaining(['name', 'email', 'password']));
    });

    it('returns EMAIL_ALREADY_REGISTERED for a taken email', async () => {
      await register();
      const res = await register({ email: 'ALY@example.com' });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('EMAIL_ALREADY_REGISTERED');
    });
  });

  describe('POST /auth/login', () => {
    it('signs in with the right credentials', async () => {
      await register();
      const res = await request(t.app).post(`${API}/auth/login`).send(credentials);

      expect(res.status).toBe(200);
      expect(refreshCookie(res)).toBeDefined();
    });

    it('returns INVALID_CREDENTIALS for a wrong password', async () => {
      await register();
      const res = await request(t.app)
        .post(`${API}/auth/login`)
        .send({ ...credentials, password: 'Wrong1234' });

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    });

    it('is rate limited', async () => {
      const limited = buildTestApp({ credentialRateLimit: 2 });
      const attempt = (): request.Test =>
        request(limited.app).post(`${API}/auth/login`).send(credentials);
      await attempt();
      await attempt();

      const res = await attempt();

      expect(res.status).toBe(429);
      expect(res.body.error.code).toBe('TOO_MANY_REQUESTS');
    });
  });

  describe('GET /auth/me', () => {
    it('returns the signed-in user', async () => {
      const { body } = await register();
      const res = await request(t.app)
        .get(`${API}/auth/me`)
        .set('Authorization', `Bearer ${body.data.accessToken as string}`);

      expect(res.status).toBe(200);
      expect(res.body.data.email).toBe(credentials.email);
    });

    it('requires a token', async () => {
      const res = await request(t.app).get(`${API}/auth/me`);
      expect(res.status).toBe(401);
    });
  });

  describe('POST /auth/refresh', () => {
    it('rotates the cookie and issues a new access token', async () => {
      const first = asCookie(refreshCookie(await register()));

      const res = await request(t.app).post(`${API}/auth/refresh`).set('Cookie', first);

      expect(res.status).toBe(200);
      expect(res.body.data.accessToken).toEqual(expect.any(String));
      const second = asCookie(refreshCookie(res));
      expect(second).not.toBe(first);
    });

    it('detects reuse of a rotated token and clears the cookie', async () => {
      const first = asCookie(refreshCookie(await register()));
      const rotated = await request(t.app).post(`${API}/auth/refresh`).set('Cookie', first);
      const second = asCookie(refreshCookie(rotated));

      const replay = await request(t.app).post(`${API}/auth/refresh`).set('Cookie', first);

      expect(replay.status).toBe(401);
      expect(replay.body.error.code).toBe('REFRESH_TOKEN_REUSED');
      expect(refreshCookie(replay)).toMatch(/Expires=Thu, 01 Jan 1970/);

      const victim = await request(t.app).post(`${API}/auth/refresh`).set('Cookie', second);
      expect(victim.status).toBe(401);
    });

    it('returns INVALID_TOKEN without a cookie', async () => {
      const res = await request(t.app).post(`${API}/auth/refresh`);

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_TOKEN');
    });
  });

  describe('POST /auth/logout', () => {
    it('revokes the session and clears the cookie', async () => {
      const cookie = asCookie(refreshCookie(await register()));

      const res = await request(t.app).post(`${API}/auth/logout`).set('Cookie', cookie);

      expect(res.status).toBe(204);
      expect(refreshCookie(res)).toMatch(/Expires=Thu, 01 Jan 1970/);
      const after = await request(t.app).post(`${API}/auth/refresh`).set('Cookie', cookie);
      expect(after.status).toBe(401);
    });

    it('succeeds even without a session', async () => {
      const res = await request(t.app).post(`${API}/auth/logout`);
      expect(res.status).toBe(204);
    });
  });

  describe('PATCH /users/:id/role', () => {
    async function signUpAs(
      email: string,
      role: 'ADMIN' | 'ATTENDEE',
    ): Promise<{ id: string; token: string }> {
      const res = await register({ email });
      const id = res.body.data.user.id as string;
      if (role === 'ADMIN') await t.auth.users.updateRole(id, 'ADMIN');
      const login = await request(t.app)
        .post(`${API}/auth/login`)
        .send({ ...credentials, email });
      return { id, token: login.body.data.accessToken as string };
    }

    it('lets an admin promote a user', async () => {
      const admin = await signUpAs('admin@example.com', 'ADMIN');
      const user = await signUpAs('user@example.com', 'ATTENDEE');

      const res = await request(t.app)
        .patch(`${API}/users/${user.id}/role`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ role: 'ORGANIZER' });

      expect(res.status).toBe(200);
      expect(res.body.data.role).toBe('ORGANIZER');
    });

    it('forbids non-admins', async () => {
      const user = await signUpAs('user@example.com', 'ATTENDEE');

      const res = await request(t.app)
        .patch(`${API}/users/${user.id}/role`)
        .set('Authorization', `Bearer ${user.token}`)
        .send({ role: 'ADMIN' });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('stops admins from changing their own role', async () => {
      const admin = await signUpAs('admin@example.com', 'ADMIN');

      const res = await request(t.app)
        .patch(`${API}/users/${admin.id}/role`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ role: 'ATTENDEE' });

      expect(res.status).toBe(400);
    });

    it('returns NOT_FOUND for an unknown user', async () => {
      const admin = await signUpAs('admin@example.com', 'ADMIN');

      const res = await request(t.app)
        .patch(`${API}/users/ffffffffffffffffffffffff/role`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ role: 'ORGANIZER' });

      expect(res.status).toBe(404);
    });
  });
});
