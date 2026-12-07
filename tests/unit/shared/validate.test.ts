import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AppError, ErrorCode } from '../../../src/shared/errors/index.js';
import { parseOrThrow } from '../../../src/shared/http/validate.js';

const schema = z.object({
  name: z.string().min(2),
  seats: z.coerce.number().int().positive(),
});

describe('parseOrThrow', () => {
  it('returns typed, coerced output for valid input', () => {
    expect(parseOrThrow(schema, { name: 'Gala', seats: '4' })).toEqual({ name: 'Gala', seats: 4 });
  });

  it('throws a VALIDATION_ERROR listing each issue with its path', () => {
    try {
      parseOrThrow(schema, { name: 'G', seats: -1 });
      expect.unreachable('parseOrThrow should throw');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      const appError = error as AppError;
      expect(appError.code).toBe(ErrorCode.VALIDATION_ERROR);
      expect(appError.statusCode).toBe(422);
      expect(appError.details).toEqual([
        expect.objectContaining({ path: 'name' }),
        expect.objectContaining({ path: 'seats' }),
      ]);
    }
  });
});
