import type { RequestHandler } from 'express';
import { AppError } from '../../shared/errors/index.js';
import { sendSuccess } from '../../shared/http/apiResponse.js';
import { toPaginationMeta } from '../../shared/http/pagination.js';
import { parseOrThrow } from '../../shared/http/validate.js';
import type { Clock } from '../../shared/time/clock.js';
import type { AuthPrincipal } from '../auth/auth.types.js';
import { holdSeatsSchema, listMyBookingsQuerySchema } from './booking.schemas.js';
import type { BookingService } from './booking.service.js';

function requireAuth(auth: AuthPrincipal | undefined): AuthPrincipal {
  if (!auth) throw AppError.unauthorized();
  return auth;
}

/**
 * Booking endpoints. Responses that involve a countdown carry
 * `meta.serverTime`, so clients can correct for their own clock skew.
 */
export class BookingController {
  constructor(
    private readonly bookings: BookingService,
    private readonly clock: Clock,
  ) {}

  hold: RequestHandler = async (req, res) => {
    const auth = requireAuth(res.locals.auth);
    const booking = await this.bookings.hold(auth, parseOrThrow(holdSeatsSchema, req.body));
    sendSuccess(res, booking, { status: 201, meta: this.timeMeta() });
  };

  listMine: RequestHandler = async (req, res) => {
    const auth = requireAuth(res.locals.auth);
    const query = parseOrThrow(listMyBookingsQuerySchema, req.query);
    const page = await this.bookings.listMine(auth, query);
    sendSuccess(res, page.items, {
      meta: { pagination: toPaginationMeta(page), ...this.timeMeta() },
    });
  };

  get: RequestHandler<{ id: string }> = async (req, res) => {
    const booking = await this.bookings.get(requireAuth(res.locals.auth), req.params.id);
    sendSuccess(res, booking, { meta: this.timeMeta() });
  };

  confirm: RequestHandler<{ id: string }> = async (req, res) => {
    const booking = await this.bookings.confirm(requireAuth(res.locals.auth), req.params.id);
    sendSuccess(res, booking, { meta: this.timeMeta() });
  };

  cancel: RequestHandler<{ id: string }> = async (req, res) => {
    const booking = await this.bookings.cancel(requireAuth(res.locals.auth), req.params.id);
    sendSuccess(res, booking, { meta: this.timeMeta() });
  };

  /** `GET /events/:id/seats`: live seat status, never cached. */
  availability: RequestHandler<{ id: string }> = async (req, res) => {
    const seats = await this.bookings.availability(req.params.id, res.locals.auth);
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, seats, { meta: this.timeMeta() });
  };

  private timeMeta(): { serverTime: string } {
    return { serverTime: this.clock.now().toISOString() };
  }
}
