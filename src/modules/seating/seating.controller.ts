import type { RequestHandler } from 'express';
import { sendSuccess } from '../../shared/http/apiResponse.js';
import { parseOrThrow } from '../../shared/http/validate.js';
import type { PricingService } from '../pricing/pricing.service.js';
import type { BestSeatsService } from './bestSeats.service.js';
import { bestSeatsQuerySchema } from './seating.schemas.js';

/**
 * Live, per-moment answers about an event's seats: current prices and
 * best-seat suggestions. Both depend on availability, so neither is cached.
 */
export class SeatingController {
  constructor(
    private readonly bestSeats: BestSeatsService,
    private readonly pricing: PricingService,
  ) {}

  /** `GET /events/:id/pricing` */
  prices: RequestHandler<{ id: string }> = async (req, res) => {
    const quote = await this.pricing.quote(req.params.id, res.locals.auth);
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, { ...quote, quotedAt: quote.quotedAt.toISOString() });
  };

  /** `GET /events/:id/best-seats?quantity=4&category=VIP,PREMIUM&maxPrice=50000&limit=3` */
  suggest: RequestHandler<{ id: string }> = async (req, res) => {
    const query = parseOrThrow(bestSeatsQuerySchema, req.query);
    const result = await this.bestSeats.suggest(req.params.id, query, res.locals.auth);
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, result);
  };
}
