import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError, ErrorCode } from '../shared/errors/index.js';
import { failureBody } from '../shared/http/apiResponse.js';
import { toValidationIssues } from '../shared/http/validate.js';
import type { Logger } from '../shared/logger/logger.js';

interface BodyParserError {
  type: string;
  status: number;
}

function isBodyParserError(error: unknown): error is BodyParserError {
  return (
    typeof error === 'object' &&
    error !== null &&
    'type' in error &&
    typeof error.type === 'string' &&
    'status' in error &&
    typeof error.status === 'number'
  );
}

/** Converts anything thrown in the pipeline into an AppError. */
export function normalizeError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }
  if (error instanceof ZodError) {
    return AppError.validation(toValidationIssues(error));
  }
  if (isBodyParserError(error)) {
    if (error.type === 'entity.parse.failed') {
      return new AppError(ErrorCode.MALFORMED_JSON, 'Request body is not valid JSON');
    }
    if (error.type === 'entity.too.large') {
      return new AppError(ErrorCode.PAYLOAD_TOO_LARGE, 'Request body is too large');
    }
  }
  return AppError.internal(error);
}

/**
 * The one place errors become HTTP responses. Internal errors are logged with
 * their stack but only a generic message leaves the server.
 */
export function errorHandler(fallbackLogger: Logger): ErrorRequestHandler {
  return (error: unknown, _req, res, next) => {
    const appError = normalizeError(error);
    const logger = res.locals.logger ?? fallbackLogger;

    if (appError.isOperational) {
      logger.warn({ code: appError.code }, appError.message);
    } else {
      logger.error({ err: error }, 'Unhandled error');
    }

    if (res.headersSent) {
      next(error);
      return;
    }

    res.status(appError.statusCode).json(
      failureBody({
        code: appError.code,
        message: appError.message,
        ...(appError.details === undefined ? {} : { details: appError.details }),
        ...(res.locals.requestId ? { requestId: res.locals.requestId } : {}),
      }),
    );
  };
}
