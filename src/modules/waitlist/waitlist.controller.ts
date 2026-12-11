import type { RequestHandler } from 'express';
import { AppError } from '../../shared/errors/index.js';
import { sendSuccess } from '../../shared/http/apiResponse.js';
import { parseOrThrow } from '../../shared/http/validate.js';
import type { AuthPrincipal } from '../auth/auth.types.js';
import { joinWaitlistSchema } from './waitlist.schemas.js';
import type { WaitlistService } from './waitlist.service.js';

function requireAuth(auth: AuthPrincipal | undefined): AuthPrincipal {
  if (!auth) throw AppError.unauthorized();
  return auth;
}

type EventParams = { id: string };

export class WaitlistController {
  constructor(private readonly waitlist: WaitlistService) {}

  join: RequestHandler<EventParams> = async (req, res) => {
    const input = parseOrThrow(joinWaitlistSchema, req.body);
    const entry = await this.waitlist.join(requireAuth(res.locals.auth), req.params.id, input);
    sendSuccess(res, entry, { status: 201 });
  };

  mine: RequestHandler<EventParams> = async (req, res) => {
    sendSuccess(res, await this.waitlist.mine(requireAuth(res.locals.auth), req.params.id));
  };

  leave: RequestHandler<EventParams> = async (req, res) => {
    sendSuccess(res, await this.waitlist.leave(requireAuth(res.locals.auth), req.params.id));
  };

  queue: RequestHandler<EventParams> = async (req, res) => {
    sendSuccess(res, await this.waitlist.queue(requireAuth(res.locals.auth), req.params.id));
  };

  promote: RequestHandler<EventParams> = async (req, res) => {
    sendSuccess(res, await this.waitlist.promoteAs(requireAuth(res.locals.auth), req.params.id));
  };
}
