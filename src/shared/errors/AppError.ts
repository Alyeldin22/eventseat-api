import { ERROR_HTTP_STATUS, ErrorCode } from './errorCodes.js';

export interface AppErrorOptions {
  details?: unknown;
  cause?: unknown;
  /** Operational errors are expected (bad input, missing record). Others are bugs. */
  isOperational?: boolean;
}

/**
 * The single error type that crosses layer boundaries. Services and
 * repositories throw it; the error-handling middleware turns it into the
 * `{ success: false, error }` envelope.
 */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly statusCode: number;
  readonly details: unknown;
  readonly isOperational: boolean;

  constructor(code: ErrorCode, message: string, options: AppErrorOptions = {}) {
    super(message, { cause: options.cause });
    this.name = 'AppError';
    this.code = code;
    this.statusCode = ERROR_HTTP_STATUS[code];
    this.details = options.details;
    this.isOperational = options.isOperational ?? true;
  }

  static validation(details: unknown, message = 'Request validation failed'): AppError {
    return new AppError(ErrorCode.VALIDATION_ERROR, message, { details });
  }

  static badRequest(message: string, details?: unknown): AppError {
    return new AppError(ErrorCode.BAD_REQUEST, message, { details });
  }

  static unauthorized(message = 'Authentication required'): AppError {
    return new AppError(ErrorCode.UNAUTHORIZED, message);
  }

  static forbidden(message = 'You do not have permission to perform this action'): AppError {
    return new AppError(ErrorCode.FORBIDDEN, message);
  }

  static notFound(resource: string, id?: string): AppError {
    const message = id ? `${resource} '${id}' was not found` : `${resource} was not found`;
    return new AppError(ErrorCode.NOT_FOUND, message, { details: { resource, id } });
  }

  static conflict(message: string, details?: unknown): AppError {
    return new AppError(ErrorCode.CONFLICT, message, { details });
  }

  static serviceUnavailable(message: string, details?: unknown): AppError {
    return new AppError(ErrorCode.SERVICE_UNAVAILABLE, message, { details });
  }

  static internal(cause?: unknown): AppError {
    return new AppError(ErrorCode.INTERNAL_ERROR, 'An unexpected error occurred', {
      cause,
      isOperational: false,
    });
  }

  static isAppError(value: unknown): value is AppError {
    return value instanceof AppError;
  }
}
