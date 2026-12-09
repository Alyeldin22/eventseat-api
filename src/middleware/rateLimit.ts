import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { AppError, ErrorCode } from '../shared/errors/index.js';

export interface RateLimitOptions {
  windowMs: number;
  limit: number;
}

/**
 * Per-IP limiter for credential endpoints (brute-force protection). Uses the
 * standard `RateLimit-*` headers and the regular error envelope.
 */
export function rateLimiter({ windowMs, limit }: RateLimitOptions): RequestHandler {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => {
      next(new AppError(ErrorCode.TOO_MANY_REQUESTS, 'Too many attempts, please try again later'));
    },
  });
}
