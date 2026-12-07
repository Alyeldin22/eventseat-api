import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { normalizeError } from '../../../src/middleware/errorHandler.js';
import { AppError, ErrorCode } from '../../../src/shared/errors/index.js';

describe('normalizeError', () => {
  it('passes AppError through untouched', () => {
    const error = AppError.conflict('taken');
    expect(normalizeError(error)).toBe(error);
  });

  it('converts ZodError into a validation error', () => {
    const result = z.object({ id: z.string() }).safeParse({});
    const error = normalizeError(result.error);

    expect(error.code).toBe(ErrorCode.VALIDATION_ERROR);
    expect(error.details).toEqual([expect.objectContaining({ path: 'id' })]);
  });

  it('maps body-parser failures to client errors', () => {
    expect(normalizeError({ type: 'entity.parse.failed', status: 400 }).code).toBe(
      ErrorCode.MALFORMED_JSON,
    );
    expect(normalizeError({ type: 'entity.too.large', status: 413 }).code).toBe(
      ErrorCode.PAYLOAD_TOO_LARGE,
    );
  });

  it('hides unknown errors behind a non-operational INTERNAL_ERROR', () => {
    const error = normalizeError(new Error('database password is hunter2'));

    expect(error.code).toBe(ErrorCode.INTERNAL_ERROR);
    expect(error.isOperational).toBe(false);
    expect(error.message).not.toContain('hunter2');
  });
});
