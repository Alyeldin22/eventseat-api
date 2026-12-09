import { z } from 'zod';
import type { PaginationMeta } from './apiResponse.js';

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

/** `?page=&limit=` from a query string: coerced, bounded, defaulted. */
export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
});

export type PageRequest = z.output<typeof paginationQuerySchema>;

/** One page of results as returned by a repository. */
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

/** Number of documents to skip for a 1-based page. */
export function pageOffset({ page, limit }: PageRequest): number {
  return (page - 1) * limit;
}

export function mapPage<T, U>(page: Page<T>, map: (item: T) => U): Page<U> {
  return { ...page, items: page.items.map(map) };
}

export function toPaginationMeta(page: Page<unknown>): PaginationMeta {
  return {
    page: page.page,
    limit: page.limit,
    total: page.total,
    totalPages: page.total === 0 ? 0 : Math.ceil(page.total / page.limit),
  };
}
