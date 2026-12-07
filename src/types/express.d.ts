import type { Logger } from 'pino';

declare global {
  namespace Express {
    interface Locals {
      /** Correlation id for this request, echoed in the `x-request-id` header. */
      requestId: string;
      /** Child logger bound to the request id. */
      logger: Logger;
    }
  }
}

export {};
