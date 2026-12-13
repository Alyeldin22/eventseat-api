import SwaggerParser from '@apidevtools/swagger-parser';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { documentedOperations } from '../../src/docs/openapi.js';
import { buildTestApp, type TestApp } from '../helpers/testApp.js';

const SAMPLE_ID = '0000000000000000000000f1';

interface OpenApiDocument {
  openapi: string;
  servers: { url: string }[];
  paths: Record<string, Record<string, { responses: Record<string, unknown> }>>;
  components: { schemas: Record<string, { enum?: string[] }> };
}

describe('OpenAPI reference', () => {
  let t: TestApp;
  let doc: OpenApiDocument;

  beforeAll(async () => {
    t = buildTestApp();
    const res = await request(t.app).get('/api/docs/openapi.json').expect(200);
    doc = res.body as OpenApiDocument;
  });

  it('serves a valid OpenAPI 3.1 document', async () => {
    expect(doc.openapi).toBe('3.1.0');
    expect(doc.servers).toEqual([{ url: '/api/v1' }]);
    // Validates the structure and resolves every $ref.
    await expect(SwaggerParser.validate(structuredClone(doc) as never)).resolves.toBeDefined();
  });

  it('documents every error code the API can return', async () => {
    const { ErrorCode } = await import('../../src/shared/errors/index.js');
    expect(doc.components.schemas.ErrorCode?.enum?.sort()).toEqual(Object.values(ErrorCode).sort());
  });

  it('derives request bodies from the Zod schemas the controllers use', () => {
    const hold = doc.paths['/bookings']?.post as unknown as {
      requestBody: { content: { 'application/json': { schema: Record<string, unknown> } } };
    };
    expect(hold.requestBody.content['application/json'].schema).toMatchObject({
      type: 'object',
      required: ['eventId', 'seatIds'],
      properties: { seatIds: { type: 'array', minItems: 1 } },
    });
    const list = doc.paths['/events']?.get as unknown as {
      parameters: { name: string; schema: Record<string, unknown> }[];
    };
    expect(list.parameters.find((p) => p.name === 'from')?.schema).toMatchObject({
      type: 'string',
      format: 'date-time',
    });
  });

  it('routes every documented operation (no ROUTE_NOT_FOUND)', async () => {
    const operations = documentedOperations();
    expect(operations.length).toBeGreaterThan(40);
    for (const { method, path } of operations) {
      const url = `/api/v1${path.replace(/\{\w+\}/g, SAMPLE_ID)}`;
      const res = await request(t.app)[method](url).send({});
      expect(res.body?.error?.code, `${method.toUpperCase()} ${path}`).not.toBe('ROUTE_NOT_FOUND');
    }
  });

  it('serves Swagger UI from the same origin', async () => {
    const page = await request(t.app).get('/api/docs/').expect(200);
    expect(page.headers['content-type']).toMatch(/text\/html/);
    expect(page.text).toContain('swagger-ui');
    await request(t.app).get('/api/docs/swagger-ui-init.js').expect(200);
    await request(t.app).get('/api/docs/swagger-ui.css').expect(200);
  });

  it('sends visitors without the trailing slash to the UI', async () => {
    const res = await request(t.app).get('/api/docs');
    expect([200, 301, 302, 308]).toContain(res.status);
    if (res.status !== 200) expect(res.headers.location).toBe('/api/docs/');
  });
});
