import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp, type TestApp } from '../helpers/testApp.js';

const PASSWORD = 'Passw0rd!';

describe('Users API (role guard)', () => {
  let ctx: TestApp;
  let adminToken: string;
  let adminId: string;
  let attendeeToken: string;
  let attendeeId: string;

  async function signUp(email: string): Promise<{ id: string; token: string }> {
    const res = await request(ctx.app)
      .post('/api/v1/auth/register')
      .send({ email, password: PASSWORD, name: email.split('@')[0] });
    return { id: res.body.data.user.id as string, token: res.body.data.accessToken as string };
  }

  beforeEach(async () => {
    ctx = buildTestApp();
    const admin = await signUp('admin@example.com');
    await ctx.users.updateRole(admin.id, 'ADMIN');
    // Sign in again so the access token carries the new role.
    const login = await request(ctx.app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@example.com', password: PASSWORD });
    adminToken = login.body.data.accessToken as string;
    adminId = admin.id;

    const attendee = await signUp('bob@example.com');
    attendeeToken = attendee.token;
    attendeeId = attendee.id;
  });

  it('lets an admin promote a user to organizer', async () => {
    const res = await request(ctx.app)
      .patch(`/api/v1/users/${attendeeId}/role`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'ORGANIZER' })
      .expect(200);

    expect(res.body.data.user).toMatchObject({ id: attendeeId, role: 'ORGANIZER' });
  });

  it('returns 403 FORBIDDEN for non-admins', async () => {
    const res = await request(ctx.app)
      .patch(`/api/v1/users/${adminId}/role`)
      .set('Authorization', `Bearer ${attendeeToken}`)
      .send({ role: 'ATTENDEE' })
      .expect(403);

    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('returns 401 without a token', async () => {
    await request(ctx.app).get(`/api/v1/users/${attendeeId}`).expect(401);
  });

  it('stops an admin from demoting themselves', async () => {
    const res = await request(ctx.app)
      .patch(`/api/v1/users/${adminId}/role`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'ATTENDEE' })
      .expect(409);

    expect(res.body.error.code).toBe('CONFLICT');
  });

  it('validates the id and the role', async () => {
    await request(ctx.app)
      .patch('/api/v1/users/not-an-id/role')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'ORGANIZER' })
      .expect(422);
    await request(ctx.app)
      .patch(`/api/v1/users/${attendeeId}/role`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'SUPERUSER' })
      .expect(422);
  });

  it('returns 404 for an unknown user', async () => {
    const res = await request(ctx.app)
      .get('/api/v1/users/aaaaaaaaaaaaaaaaaaaaaaaa')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);

    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
