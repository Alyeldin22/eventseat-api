import type { RequestHandler } from 'express';
import { AppError, ErrorCode } from '../shared/errors/index.js';
import type { SlidingWindowRateLimiter } from '../shared/security/rateLimiter.js';

/**
 * Per-IP rate limiting backed by an in-memory sliding window. Good for a
 * single instance; a multi-instance deployment would swap the limiter for a
 * Redis-backed one behind the same interface.
 */
export function rateLimit(limiter: SlidingWindowRateLimiter, scope: string): RequestHandler {
  return (req, res, next) => {
    const decision = limiter.consume(`${scope}:${req.ip ?? 'unknown'}`);
    res.setHeader('RateLimit-Remaining', String(decision.remaining));
    if (!decision.allowed) {
      res.setHeader('Retry-After', String(decision.retryAfterSeconds));
      next(
        new AppError(ErrorCode.TOO_MANY_REQUESTS, 'Too many attempts. Please try again later.', {
          details: { retryAfterSeconds: decision.retryAfterSeconds },
        }),
      );
      return;
    }
    next();
  };
}
