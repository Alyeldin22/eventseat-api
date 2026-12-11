import { z } from 'zod';
import { csvOf } from '../../shared/http/schemas.js';
import { MAX_SEATS_PER_REQUEST } from '../bookings/booking.schemas.js';
import { SeatCategory } from '../venues/venue.types.js';

export const bestSeatsQuerySchema = z.object({
  quantity: z.coerce.number().int().min(1).max(MAX_SEATS_PER_REQUEST),
  category: csvOf(z.enum(SeatCategory)).optional(),
  maxPrice: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(10).default(3),
});

export type BestSeatsQuery = z.output<typeof bestSeatsQuerySchema>;
