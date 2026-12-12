import type { RequestHandler } from 'express';
import { AppError } from '../../shared/errors/index.js';
import { sendSuccess } from '../../shared/http/apiResponse.js';
import { toPaginationMeta } from '../../shared/http/pagination.js';
import { parseOrThrow } from '../../shared/http/validate.js';
import type { AuthPrincipal } from '../auth/auth.types.js';
import type { CheckInService } from './checkIn.service.js';
import { checkInSchema, listMyTicketsQuerySchema } from './ticket.schemas.js';
import type { TicketService } from './ticket.service.js';

function requireAuth(auth: AuthPrincipal | undefined): AuthPrincipal {
  if (!auth) throw AppError.unauthorized();
  return auth;
}

type IdParams = { id: string };

/** Holder-facing ticket endpoints. */
export class TicketController {
  constructor(private readonly tickets: TicketService) {}

  listMine: RequestHandler = async (req, res) => {
    const query = parseOrThrow(listMyTicketsQuerySchema, req.query);
    const page = await this.tickets.listMine(requireAuth(res.locals.auth), query);
    sendSuccess(res, page.items, { meta: { pagination: toPaginationMeta(page) } });
  };

  /** A ticket with its QR code: personal, so never cached by intermediaries. */
  get: RequestHandler<IdParams> = async (req, res) => {
    const ticket = await this.tickets.getMine(requireAuth(res.locals.auth), req.params.id);
    res.setHeader('Cache-Control', 'private, no-store');
    sendSuccess(res, ticket);
  };

  /** `GET /bookings/:id/tickets` */
  forBooking: RequestHandler<IdParams> = async (req, res) => {
    sendSuccess(res, await this.tickets.forBooking(requireAuth(res.locals.auth), req.params.id));
  };
}

/** Organizer-facing door endpoints under `/events/:id/check-in`. */
export class CheckInController {
  constructor(private readonly checkIns: CheckInService) {}

  checkIn: RequestHandler<IdParams> = async (req, res) => {
    const { code } = parseOrThrow(checkInSchema, req.body);
    const result = await this.checkIns.checkIn(requireAuth(res.locals.auth), req.params.id, code);
    sendSuccess(res, result);
  };

  summary: RequestHandler<IdParams> = async (req, res) => {
    const summary = await this.checkIns.summary(requireAuth(res.locals.auth), req.params.id);
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, summary);
  };
}
