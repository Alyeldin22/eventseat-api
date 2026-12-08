import { describe, expect, it } from 'vitest';
import { AppError, ERROR_HTTP_STATUS, ErrorCode } from '../../../src/shared/errors/index.js';

describe('AppError', () => {
  it('maps every error code to an HTTP status', () => {
    for (const code of Object.values(ErrorCode)) {
      expect(ERROR_HTTP_STATUS[code]).toBeGreaterThanOrEqual(400);
    }
  });

  it('derives the status code from the error code', () => {
    const error = new AppError(ErrorCode.CONFLICT, 'Seat already sold');

    expect(error).toBeInstanceOf(Error);
    expect(error.statusCode).toBe(409);
    expect(error.isOperational).toBe(true);
    expect(error.name).toBe('AppError');
  });

  it('builds not-found errors with resource details', () => {
    const error = AppError.notFound('Event', 'abc');

    expect(error.code).toBe(ErrorCode.NOT_FOUND);
    expect(error.message).toBe("Event 'abc' was not found");
    expect(error.details).toEqual({ resource: 'Event', id: 'abc' });
  });

  it('marks internal errors as non-operational and keeps the cause', () => {
    const cause = new TypeError('boom');
    const error = AppError.internal(cause);

    expect(error.isOperational).toBe(false);
    expect(error.statusCode).toBe(500);
    expect(error.cause).toBe(cause);
  });

  it('narrows unknown values with isAppError', () => {
    expect(AppError.isAppError(AppError.forbidden())).toBe(true);
    expect(AppError.isAppError(new Error('x'))).toBe(false);
    expect(AppError.isAppError('x')).toBe(false);
  });

  it('uses 401 for every authentication failure and 409 for a taken email', () => {
    for (const code of [
      ErrorCode.INVALID_CREDENTIALS,
      ErrorCode.TOKEN_EXPIRED,
      ErrorCode.TOKEN_INVALID,
      ErrorCode.REFRESH_TOKEN_REUSED,
    ]) {
      expect(new AppError(code, 'x').statusCode).toBe(401);
    }
    expect(new AppError(ErrorCode.EMAIL_TAKEN, 'x').statusCode).toBe(409);
  });
});
