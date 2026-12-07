import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp, type TestApp } from '../helpers/testApp.js';

describe('HTTP application', () => {
  let ctx: TestApp;

  beforeEach(() => {
    ctx = buildTestApp();
  });

  describe('GET /api/v1/health/live', () => {
    it('returns the success envelope', async () => {
      const res = await request(ctx.app).get('/api/v1/health/live').expect(200);

      expect(res.body).toEqual({
        success: true,
        data: { status: 'ok', uptimeSeconds: 42, timestamp: '2026-12-07T10:00:00.000Z' },
      });
    });
  });

  describe('GET /api/v1/health/ready', () => {
    it('returns 200 when MongoDB answers', async () => {
      const res = await request(ctx.app).get('/api/v1/health/ready').expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data.checks.database).toEqual({ status: 'up', latencyMs: 3 });
    });

    it('returns 503 SERVICE_UNAVAILABLE with details when MongoDB is down', async () => {
      ctx.database.connected = false;

      const res = await request(ctx.app).get('/api/v1/health/ready').expect(503);

      expect(res.body).toMatchObject({
        success: false,
        error: {
          code: 'SERVICE_UNAVAILABLE',
          details: { status: 'not_ready', checks: { database: { status: 'down' } } },
        },
      });
    });
  });

  describe('error handling', () => {
    it('returns ROUTE_NOT_FOUND for unknown routes', async () => {
      const res = await request(ctx.app).get('/api/v1/nope').expect(404);

      expect(res.body.error.code).toBe('ROUTE_NOT_FOUND');
    });

    it('returns MALFORMED_JSON for an invalid JSON body', async () => {
      const res = await request(ctx.app)
        .post('/api/v1/health/live')
        .set('Content-Type', 'application/json')
        .send('{"broken":')
        .expect(400);

      expect(res.body.error.code).toBe('MALFORMED_JSON');
    });

    it('includes the request id in error bodies', async () => {
      const res = await request(ctx.app).get('/missing').set('x-request-id', 'req-123');

      expect(res.body.error.requestId).toBe('req-123');
    });
  });

  describe('request context', () => {
    it('echoes a safe incoming request id', async () => {
      const res = await request(ctx.app).get('/api/v1/health/live').set('x-request-id', 'abc-1');

      expect(res.headers['x-request-id']).toBe('abc-1');
    });

    it('replaces an unsafe incoming request id with a UUID', async () => {
      const res = await request(ctx.app)
        .get('/api/v1/health/live')
        .set('x-request-id', '<script>alert(1)</script>');

      expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    });

    it('sets security headers and hides the framework', async () => {
      const res = await request(ctx.app).get('/api/v1/health/live');

      expect(res.headers['x-powered-by']).toBeUndefined();
      expect(res.headers['x-content-type-options']).toBe('nosniff');
    });
  });
});
