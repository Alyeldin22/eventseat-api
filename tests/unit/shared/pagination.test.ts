import { describe, expect, it } from 'vitest';
import {
  MAX_PAGE_SIZE,
  mapPage,
  pageOffset,
  paginationQuerySchema,
  toPaginationMeta,
} from '../../../src/shared/http/pagination.js';
import { escapeRegex } from '../../../src/shared/utils/escapeRegex.js';

describe('pagination', () => {
  it('coerces query-string values and applies defaults', () => {
    expect(paginationQuerySchema.parse({})).toEqual({ page: 1, limit: 20 });
    expect(paginationQuerySchema.parse({ page: '3', limit: '5' })).toEqual({ page: 3, limit: 5 });
  });

  it('rejects out-of-range values', () => {
    expect(paginationQuerySchema.safeParse({ page: '0' }).success).toBe(false);
    expect(paginationQuerySchema.safeParse({ limit: String(MAX_PAGE_SIZE + 1) }).success).toBe(
      false,
    );
    expect(paginationQuerySchema.safeParse({ page: '1.5' }).success).toBe(false);
  });

  it('computes offsets and meta', () => {
    expect(pageOffset({ page: 1, limit: 20 })).toBe(0);
    expect(pageOffset({ page: 4, limit: 10 })).toBe(30);
    expect(toPaginationMeta({ items: [], total: 41, page: 2, limit: 20 })).toEqual({
      page: 2,
      limit: 20,
      total: 41,
      totalPages: 3,
    });
    expect(toPaginationMeta({ items: [], total: 0, page: 1, limit: 20 }).totalPages).toBe(0);
  });

  it('maps items and keeps the page numbers', () => {
    expect(mapPage({ items: [1, 2], total: 2, page: 1, limit: 5 }, (n) => n * 10)).toEqual({
      items: [10, 20],
      total: 2,
      page: 1,
      limit: 5,
    });
  });
});

describe('escapeRegex', () => {
  it('makes special characters literal', () => {
    const pattern = new RegExp(escapeRegex('a.b*(c)+[d]?'), 'i');
    expect(pattern.test('A.B*(C)+[D]?')).toBe(true);
    expect(pattern.test('axb')).toBe(false);
  });

  it('leaves plain text and Arabic untouched', () => {
    expect(escapeRegex('Cairo Opera')).toBe('Cairo Opera');
    expect(escapeRegex('حفل')).toBe('حفل');
  });
});
