import type { RequestHandler } from 'express';
import { AppError } from '../../shared/errors/index.js';
import { sendSuccess } from '../../shared/http/apiResponse.js';
import { toPaginationMeta } from '../../shared/http/pagination.js';
import { parseOrThrow } from '../../shared/http/validate.js';
import { createVenueSchema, layoutConfigSchema, listVenuesQuerySchema } from './venue.schemas.js';
import type { VenueService } from './venue.service.js';

export class VenueController {
  constructor(private readonly venues: VenueService) {}

  list: RequestHandler = async (req, res) => {
    const query = parseOrThrow(listVenuesQuerySchema, req.query);
    const page = await this.venues.list(query, res.locals.auth);
    sendSuccess(res, page.items, { meta: { pagination: toPaginationMeta(page) } });
  };

  get: RequestHandler<{ id: string }> = async (req, res) => {
    sendSuccess(res, await this.venues.getById(req.params.id));
  };

  create: RequestHandler = async (req, res) => {
    const { auth } = res.locals;
    if (!auth) throw AppError.unauthorized();
    const input = parseOrThrow(createVenueSchema, req.body);
    sendSuccess(res, await this.venues.create(auth, input), { status: 201 });
  };

  preview: RequestHandler = (req, res) => {
    const layout = parseOrThrow(layoutConfigSchema, req.body);
    sendSuccess(res, this.venues.preview(layout));
  };

  remove: RequestHandler<{ id: string }> = async (req, res) => {
    const { auth } = res.locals;
    if (!auth) throw AppError.unauthorized();
    await this.venues.delete(auth, req.params.id);
    res.status(204).end();
  };
}
