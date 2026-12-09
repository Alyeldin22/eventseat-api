import type { RequestHandler } from 'express';
import { AppError } from '../../shared/errors/index.js';
import { sendSuccess } from '../../shared/http/apiResponse.js';
import { type Page, toPaginationMeta } from '../../shared/http/pagination.js';
import { parseOrThrow } from '../../shared/http/validate.js';
import type { AuthPrincipal } from '../auth/auth.types.js';
import {
  createEventSchema,
  listEventsQuerySchema,
  listMyEventsQuerySchema,
  updateEventSchema,
} from './event.schemas.js';
import type { EventService } from './event.service.js';
import type { PublicEvent } from './event.types.js';

function requireAuth(auth: AuthPrincipal | undefined): AuthPrincipal {
  if (!auth) throw AppError.unauthorized();
  return auth;
}

function pageMeta(page: Page<PublicEvent>) {
  return { meta: { pagination: toPaginationMeta(page) } };
}

export class EventController {
  constructor(private readonly events: EventService) {}

  list: RequestHandler = async (req, res) => {
    const page = await this.events.listPublic(parseOrThrow(listEventsQuerySchema, req.query));
    sendSuccess(res, page.items, pageMeta(page));
  };

  listMine: RequestHandler = async (req, res) => {
    const auth = requireAuth(res.locals.auth);
    const page = await this.events.listMine(auth, parseOrThrow(listMyEventsQuerySchema, req.query));
    sendSuccess(res, page.items, pageMeta(page));
  };

  get: RequestHandler<{ id: string }> = async (req, res) => {
    sendSuccess(res, await this.events.getDetails(req.params.id, res.locals.auth));
  };

  create: RequestHandler = async (req, res) => {
    const auth = requireAuth(res.locals.auth);
    const input = parseOrThrow(createEventSchema, req.body);
    sendSuccess(res, await this.events.create(auth, input), { status: 201 });
  };

  update: RequestHandler<{ id: string }> = async (req, res) => {
    const auth = requireAuth(res.locals.auth);
    const input = parseOrThrow(updateEventSchema, req.body);
    sendSuccess(res, await this.events.update(auth, req.params.id, input));
  };

  publish: RequestHandler<{ id: string }> = async (req, res) => {
    sendSuccess(res, await this.events.publish(requireAuth(res.locals.auth), req.params.id));
  };

  cancel: RequestHandler<{ id: string }> = async (req, res) => {
    sendSuccess(res, await this.events.cancel(requireAuth(res.locals.auth), req.params.id));
  };

  remove: RequestHandler<{ id: string }> = async (req, res) => {
    await this.events.delete(requireAuth(res.locals.auth), req.params.id);
    res.status(204).end();
  };
}
