import type { Logger } from 'pino';
import type { AuthPrincipal } from '../modules/auth/auth.types.js';

declare global {
  namespace Express {
    interface Locals {
      /** Correlation id for this request, echoed in the `x-request-id` header. */
      requestId: string;
      /** Child logger bound to the request id. */
      logger: Logger;
      /** Set by the `authenticate` middleware for signed-in callers. */
      auth?: AuthPrincipal;
    }
  }
}

export {};
