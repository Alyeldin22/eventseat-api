import type { Logger } from 'pino';
import type { AuthContext } from '../modules/auth/auth.types.js';

declare global {
  namespace Express {
    interface Locals {
      /** Correlation id for this request, echoed in the `x-request-id` header. */
      requestId: string;
      /** Child logger bound to the request id. */
      logger: Logger;
      /** Set by the `authenticate` middleware once the access token is verified. */
      auth?: AuthContext;
    }
  }
}

export {};
